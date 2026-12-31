"""Verify a clean distribution against this release's service data, independent of player saves."""
import argparse
import hashlib
import json
import sqlite3
from contextlib import closing
from pathlib import Path
from zipfile import ZipFile

SOURCE = Path(__file__).resolve().parents[1] / "data"


def check(condition, message):
    if not condition:
        raise ValueError(message)


def pin(name, payload):
    check(payload == (SOURCE / name).read_bytes(), f"packaged file differs: {name}")
    return json.loads(payload)


def database(name, payload, digest):
    check(hashlib.sha256(payload).hexdigest() == digest, f"invalid digest: {name}")
    source = SOURCE / name
    check(payload == source.read_bytes(), f"source mismatch: {name}")
    # The bytes are now identical. Opening the reviewed file also works for embedded JAR
    # resources on Python versions without Connection.deserialize, with no extraction.
    with closing(sqlite3.connect(source.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        check(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)], f"integrity: {name}")
        check(db.execute("PRAGMA foreign_key_check").fetchone() is None, f"foreign keys: {name}")
        tables = db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        return {table: db.execute('SELECT COUNT(*) FROM "' + table.replace('"', '""') + '"').fetchone()[0]
                for table, in tables}


def verify(home):
    data = home / "data"
    jars = list((home / "lib").glob("catalog-store-*.jar"))
    check(len(jars) == 1, "expected exactly one catalog-store JAR")
    with ZipFile(jars[0]) as jar:
        for name in ("prototypes-v1.json", "prototypes-v1.sqlite"):
            check(jar.namelist().count(name) == 1, f"missing or duplicate JAR resource: {name}")
        proto = pin("prototypes-v1.json", jar.read("prototypes-v1.json"))
        counts = database("prototypes-v1.sqlite", jar.read("prototypes-v1.sqlite"), proto["sha256"])
    check(counts == proto["counts"] and counts["spell"] > 0, "incomplete prototype library")
    base, text, graph = [pin(name, (data / name).read_bytes())
                         for name in ("verified.json", "catalog-text-v1.json", "stage2-graph.json")]
    check(base["sha256"] == text["base"] == graph["base"] == proto["source"]["sha256"],
          "service resources do not share the same source catalog")
    entities = database("catalog-v2.sqlite", (data / "catalog-v2.sqlite").read_bytes(), base["sha256"])
    labels = database("catalog-text-v1.sqlite", (data / "catalog-text-v1.sqlite").read_bytes(), text["projection"])
    links = database("stage2-graph.sqlite", (data / "stage2-graph.sqlite").read_bytes(), graph["graph"])
    check(entities["catalog_entities"] == base["entities"] == labels["prototype"] > 0, "catalog count")
    check(labels["language"] >= 2 and labels["prototype_text"] == labels["language"] * labels["prototype"],
          "incomplete translations")
    check(all(links[k] > 0 for k in ("entity_parts", "entity_relations", "spell_areas")), "empty rule graph")
    return dict(databases=4, entities=base["entities"], labels=labels["prototype_text"],
                spellPrototypes=counts["spell"], graphRelations=links["entity_relations"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("distribution", type=Path)
    print("SERVICE_DATA", json.dumps(verify(parser.parse_args().distribution), sort_keys=True))
