"""Build an immutable text projection from the same reviewed snapshot as the rules."""
import argparse
import hashlib
import json
import sqlite3
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
BASE = DATA / "catalog-v2.sqlite"
# Only this importer knows how the old snapshot spells the two language columns.
LANGUAGES = (("RU", "ru-RU", "name_ru", "descriptionRu"), ("EN", "en-US", "name_en", "descriptionEn"))
SCHEMA = """
PRAGMA foreign_keys = ON;
PRAGMA temp_store = MEMORY;
PRAGMA user_version = 1;
CREATE TABLE source_revision (
    id INTEGER PRIMARY KEY,
    file_sha256 TEXT NOT NULL UNIQUE CHECK(length(file_sha256)=64),
    projected_at_utc TEXT NOT NULL
) STRICT;
CREATE TABLE language (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE CHECK(length(trim(code))>0),
    language_tag TEXT NOT NULL UNIQUE
) STRICT;
CREATE TABLE object_kind (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE
) STRICT;
CREATE TABLE prototype (
    id INTEGER PRIMARY KEY,
    revision_id INTEGER NOT NULL REFERENCES source_revision(id),
    kind_id INTEGER NOT NULL REFERENCES object_kind(id),
    catalog_key TEXT NOT NULL,
    UNIQUE(revision_id, catalog_key)
) STRICT;
CREATE TABLE prototype_text (
    prototype_id INTEGER NOT NULL REFERENCES prototype(id),
    language_id INTEGER NOT NULL REFERENCES language(id),
    display_name TEXT NOT NULL CHECK(length(trim(display_name))>0),
    description TEXT NOT NULL,
    PRIMARY KEY(prototype_id, language_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX text_by_language ON prototype_text(language_id, prototype_id);
CREATE INDEX prototypes_by_kind ON prototype(kind_id, revision_id);
"""


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build(path, projected_at):
    pin = json.loads((DATA / "verified.json").read_text())
    if sha(BASE) != pin["sha256"]:
        raise ValueError("Unexpected base catalog")
    if path.exists():
        raise FileExistsError(path)
    source = sqlite3.connect(BASE.as_uri() + "?mode=ro&immutable=1", uri=True)
    db = sqlite3.connect(":memory:")
    try:
        db.executescript(SCHEMA)
        revision = db.execute("INSERT INTO source_revision(file_sha256,projected_at_utc) VALUES(?,?)",
                              (pin["sha256"], projected_at)).lastrowid
        languages = [(db.execute("INSERT INTO language(code,language_tag) VALUES(?,?)", (code, tag)).lastrowid,
                      name, description) for code, tag, name, description in LANGUAGES]
        kinds = {kind: db.execute("INSERT INTO object_kind(code) VALUES(?)", (kind,)).lastrowid
                 for (kind,) in source.execute("SELECT DISTINCT domain FROM catalog_entities ORDER BY domain")}
        source.row_factory = sqlite3.Row
        rows = source.execute("""SELECT c.*,r.record_json FROM catalog_entities c
                                 JOIN reviewed_records r USING(entity_id) ORDER BY c.entity_id""")
        for row in rows:
            record = json.loads(row["record_json"])
            key = row["entity_id"]
            # Reviewed JSON retains its original key. The FK above selects the current canonical key.
            if record["entityKey"] != row["legacy_key"] or record["domain"] != row["legacy_key"].split(":", 1)[0]:
                raise ValueError(key)
            if record["nameRu"] != row["name_ru"] or record["nameEn"] != row["name_en"]:
                raise ValueError(key)
            prototype = db.execute("INSERT INTO prototype(revision_id,kind_id,catalog_key) VALUES(?,?,?)",
                                   (revision, kinds[row["domain"]], key)).lastrowid
            db.executemany("INSERT INTO prototype_text VALUES(?,?,?,?)",
                           [(prototype, lang, row[name], record[description]) for lang, name, description in languages])
        if db.execute("SELECT count(*) FROM prototype").fetchone()[0] != pin["entities"]:
            raise ValueError("Incomplete projection")
        if db.execute("PRAGMA foreign_key_check").fetchall() or db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("Failed integrity check")
        db.commit()
        with path.open("xb") as output:
            output.write(db.serialize())
        print(json.dumps({"base": pin["sha256"], "projection": sha(path), "projectedAt": projected_at}, indent=2))
    finally:
        db.close()
        source.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("--projected-at", required=True, help="UTC build timestamp of this derived snapshot")
    args = parser.parse_args()
    build(args.output, args.projected_at)
