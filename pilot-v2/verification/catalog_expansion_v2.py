"""Frozen additive catalog migration v2; inputs and output are always retained."""
import argparse
from contextlib import closing
import hashlib
import json
import shutil
import sqlite3
from pathlib import Path
from srd521_facts import load_facts, effective_mechanics

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "data/catalog-expansion-v2.json"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(ok, message):
    if not ok:
        raise ValueError(message)


def encoded(value):
    return None if value is None else json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


# Source-key mappings belong to this frozen projection migration only.
MAPPINGS = {
    "mech_monsters": {
        "climb_ft": ("speeds.climb", "INTEGER CHECK(climb_ft>=0)"),
        "burrow_ft": ("speeds.burrow", "INTEGER CHECK(burrow_ft>=0)"),
        "hover": ("speeds.hover", "INTEGER CHECK(hover IN (0,1))"),
        "movement_choice": ("speeds.movementChoice", "TEXT CHECK(movement_choice IS NULL OR movement_choice='climb_or_fly')"),
        "xp": ("xp", "INTEGER CHECK(xp>=0)"),
        "size": ("size", "TEXT"), "creature_type": ("creatureType", "TEXT"),
        "abilities_json": ("abilities", "TEXT CHECK(abilities_json IS NULL OR (json_valid(abilities_json) AND json_type(abilities_json)='object'))"),
        **{col: (key, f"TEXT CHECK({col} IS NULL OR (json_valid({col}) AND json_type({col})='array'))")
           for col, key in (("actions_json", "actions"), ("senses_json", "senses"),
                            ("resistances_json", "damageResistances"), ("immunities_json", "damageImmunities"))},
    },
    "mech_spells": {
        "school": ("school", "TEXT"), "range_text": ("range", "TEXT"),
        "duration_text": ("duration", "TEXT"),
        **{col: (key, f"TEXT CHECK({col} IS NULL OR (json_valid({col}) AND json_type({col})='array'))")
           for col, key in (("components_json", "components"), ("classes_json", "classes"))},
    },
    "mech_equipment": {
        "damage_type": ("damageType", "TEXT"),
        "properties_json": ("properties", "TEXT CHECK(properties_json IS NULL OR (json_valid(properties_json) AND json_type(properties_json)='array'))"),
        "versatile_dice": ("versatileDice", "TEXT"),
        **{col: (key, f"INTEGER CHECK({col}>=0)") for col, key in (
            ("range_normal_ft", "rangeNormalFt"), ("range_long_ft", "rangeLongFt"),
            ("dex_mod_cap", "dexModCap"), ("str_minimum", "strMinimum"))},
        **{col: (key, f"INTEGER CHECK({col} IN (0,1))") for col, key in (
            ("adds_dex_mod", "addsDexMod"), ("is_bonus_ac", "isBonusAc"),
            ("stealth_disadvantage", "stealthDisadvantage"))},
        "don_time": ("donTime", "TEXT"), "doff_time": ("doffTime", "TEXT"),
    },
}


def source_value(mechanics, key):
    value = mechanics
    for part in key.split("."):
        if value is None:
            return None
        require(isinstance(value, dict), f"Invalid source object for {key}")
        value = value.get(part)
    return value


def reviewed_records(review, manifest):
    paths = sorted(review.glob("entities.*.jsonl"))
    require([p.name for p in paths] == sorted(manifest["reviewedFilesSha256"]), "Reviewed file set mismatch")
    records = []
    for path in paths:
        require(digest(path) == manifest["reviewedFilesSha256"][path.name], f"Reviewed file hash mismatch: {path.name}")
        records.extend(json.loads(line) for line in path.read_text(encoding="utf-8").splitlines())
    require(len(records) == manifest["entities"], "Reviewed entity count mismatch")
    require(len({r["entityKey"] for r in records}) == len(records), "Duplicate reviewed identity")
    return records


def preflight(source, review, manifest):
    require(digest(source) == manifest["stage1Sha256"], "Stage1 catalog hash mismatch")
    records = reviewed_records(review, manifest)
    with closing(sqlite3.connect(source.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        db.row_factory = sqlite3.Row
        require(db.execute("PRAGMA integrity_check").fetchone()[0] == "ok", "Stage1 integrity failure")
        require(not db.execute("PRAGMA foreign_key_check").fetchall(), "Stage1 foreign key failure")
        rows = {r["legacy_key"]: r for r in db.execute("SELECT * FROM catalog_entities")}
        require(set(rows) == {r["entityKey"] for r in records}, "Stage1 source identity mismatch")
        for r in records:
            row = rows[r["entityKey"]]
            require(row["source_hash"] == r["content_sha256"], f"Source hash mismatch: {r['entityKey']}")
            expected_domain = manifest["legacyDomainOverrides"].get(r["entityKey"], r["domain"])
            require(row["domain"] == expected_domain, f"Source domain mismatch: {r['entityKey']}")
    return records, rows


def migrate(source, review, output, manifest_path=MANIFEST):
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    records, catalog = preflight(source.resolve(), review, manifest)
    facts = load_facts(review, manifest["srd521FieldsSha256"])
    require(not output.exists(), f"Output already exists; retain it and select another path: {output}")
    with output.open("xb") as stream, source.open("rb") as original:
        shutil.copyfileobj(original, stream)
    with closing(sqlite3.connect(output)) as db, db:
        db.execute("PRAGMA journal_mode=PERSIST")
        db.execute("PRAGMA temp_store=MEMORY")
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN IMMEDIATE")
        for table, fields in MAPPINGS.items():
            for column, (_, declaration) in fields.items():
                db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {declaration}")
        db.execute("CREATE TABLE reviewed_records(entity_id TEXT PRIMARY KEY REFERENCES catalog_entities, mechanics_json TEXT NOT NULL CHECK(json_valid(mechanics_json) AND json_type(mechanics_json)='object'), record_json TEXT NOT NULL CHECK(json_valid(record_json) AND json_type(record_json)='object')) STRICT")
        db.execute("""CREATE TABLE srd521_sources(
            entity_id TEXT PRIMARY KEY REFERENCES catalog_entities,
            field TEXT NOT NULL CHECK(field IN ('range','speeds.hover')),
            page INTEGER NOT NULL CHECK(page BETWEEN 1 AND 364),
            pdf_sha256 TEXT NOT NULL CHECK(length(pdf_sha256)=64)
        ) STRICT""")
        for r in records:
            identity = catalog[r["entityKey"]]["entity_id"]
            fact = facts.get(r["entityKey"])
            mechanics = effective_mechanics(r, fact)
            if fact:
                db.execute("INSERT INTO srd521_sources VALUES(?,?,?,?)",
                           (identity, fact["field"], fact["page"], fact["pdfSha256"]))
            db.execute("INSERT INTO reviewed_records VALUES(?,?,?)", (identity, encoded(mechanics), encoded(r)))
            table = {"monster": "mech_monsters", "spell": "mech_spells", "rule_taxonomy": None}.get(r["domain"], "mech_equipment")
            if table:
                fields = MAPPINGS[table]
                values = [source_value(mechanics, key) for key, _ in fields.values()]
                values = [encoded(value) if col.endswith("_json") else value for col, value in zip(fields, values)]
                assignments = ",".join(f"{column}=?" for column in fields)
                changed = db.execute(f"UPDATE {table} SET {assignments} WHERE entity_id=?", (*values, identity)).rowcount
                require(changed == 1, f"Projection identity mismatch: {r['entityKey']}")
        changed = db.execute("UPDATE catalog_entities SET magic_nature='confirmed_yes' WHERE legacy_key='gear:potion-of-healing' AND magic_nature='unknown'").rowcount
        require(changed == 1, "Potion transition precondition mismatch")
        db.executemany("INSERT INTO catalog_meta(key,value) VALUES(?,?)", [
            ("catalogSchemaVersion", "2"), ("stage1Sha256", manifest["stage1Sha256"]),
            ("expansionMigration", manifest["migration"]), ("srd521FieldsSha256", manifest["srd521FieldsSha256"]),
        ])
        db.execute("PRAGMA user_version=2")
        require(not db.execute("PRAGMA foreign_key_check").fetchall(), "Expanded foreign key failure")
        require(db.execute("PRAGMA integrity_check").fetchone()[0] == "ok", "Expanded integrity failure")
    require(digest(source) == manifest["stage1Sha256"], "Stage1 was modified")
    return digest(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT / "data/catalog-v2-stage1.sqlite")
    parser.add_argument("--review", type=Path, default=ROOT.parent / "docs/srd-review")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, default=MANIFEST)
    args = parser.parse_args()
    print(json.dumps({"migration": "catalog-expansion-v2", "sha256": migrate(args.source, args.review, args.output, args.manifest)}, sort_keys=True))
