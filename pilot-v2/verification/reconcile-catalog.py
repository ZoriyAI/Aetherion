"""Independent source reconciliation and exact bounded stage1 preservation proof."""
import argparse
import hashlib
import json
import sqlite3
from collections import Counter
from pathlib import Path
from srd521_facts import load_facts

ROOT = Path(__file__).resolve().parents[1]
REVIEW = ROOT.parent / "docs/srd-review"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def expectations(record, domain):
    facts = record["mechanics"]
    if domain in {"armor", "gear", "magic_item", "weapon"}:
        return "mech_equipment", {
            "base_cost_cp": record.get("costCp"), "weight_lb": record.get("weightLb"),
            "base_ac": facts.get("baseAc"), "damage_type": facts.get("damageType"),
            "properties_json": facts.get("properties"), "versatile_dice": facts.get("versatileDice"),
            "range_normal_ft": facts.get("rangeNormalFt"), "range_long_ft": facts.get("rangeLongFt"),
            "adds_dex_mod": facts.get("addsDexMod"), "dex_mod_cap": facts.get("dexModCap"),
            "is_bonus_ac": facts.get("isBonusAc"), "stealth_disadvantage": facts.get("stealthDisadvantage"),
            "str_minimum": facts.get("strMinimum"), "don_time": facts.get("donTime"), "doff_time": facts.get("doffTime"),
        }
    if domain == "spell":
        return "mech_spells", {
            "level": facts["level"], "ritual": facts["ritual"], "concentration": facts["concentration"],
            "casting_time": facts["castingTime"], "school": facts.get("school"),
            "range_text": facts.get("range"), "duration_text": facts.get("duration"),
            "components_json": facts.get("components"), "classes_json": facts.get("classes"),
        }
    if domain == "monster":
        return "mech_monsters", {
            "ac": facts["ac"], "hp": facts["hp"], "cr": record["cr"],
            **{speed + "_ft": facts["speeds"].get(speed) for speed in ("walk", "swim", "fly", "climb", "burrow")},
            "hover": facts["speeds"].get("hover"), "movement_choice": facts["speeds"].get("movementChoice"), "xp": facts.get("xp"),
            "size": facts.get("size"), "creature_type": facts.get("creatureType"),
            "abilities_json": facts.get("abilities"), "actions_json": facts.get("actions"),
            "senses_json": facts.get("senses"), "resistances_json": facts.get("damageResistances"),
            "immunities_json": facts.get("damageImmunities"),
        }
    require(domain == "rule_taxonomy", f"Unexpected domain {domain}")
    return None, {}


def load(db, table, key):
    records = list(db.execute(f"SELECT * FROM {table}"))
    index = {row[key]: row for row in records}
    require(len(records) == len(index), f"Duplicate {key} in {table}")
    return index


def compare(db, review=REVIEW, supplement_hash=None):
    expected = load_facts(review, supplement_hash)
    pages = load(db, "srd521_sources", "entity_id")
    check_hash = db.execute("SELECT value FROM catalog_meta WHERE key='srd521FieldsSha256'").fetchone()
    require(check_hash and check_hash[0] == supplement_hash, "SRD supplement digest mismatch")
    catalog = load(db, "catalog_entities", "legacy_key")
    typed = {t: load(db, t, "entity_id") for t in ("mech_monsters", "mech_spells", "mech_equipment")}
    raw = load(db, "reviewed_records", "entity_id")
    domains, admissions, missing = Counter(), Counter(), Counter()
    for path in sorted(review.glob("entities.*.jsonl")):
        for line in path.read_text(encoding="utf-8").splitlines():
            record = json.loads(line)
            key = record["entityKey"]
            row = catalog.pop(key)
            require(record["content_sha256"] == row["source_hash"], f"Source drift: {key}")
            preserved = raw.pop(row["entity_id"])
            require(json.loads(preserved["record_json"]) == record, f"Full reviewed record mismatch: {key}")
            fact = expected.pop(key, None)
            if fact:
                provenance = pages.pop(row["entity_id"])
                require((provenance["field"], provenance["page"], provenance["pdf_sha256"]) ==
                        (fact["field"], fact["page"], fact["pdfSha256"]), f"Provenance mismatch: {key}")
                if fact["field"] == "range":
                    record["mechanics"]["range"] = fact["value"]
                else:
                    speeds = record["mechanics"]["speeds"]
                    speeds["hover"] = fact["value"]
                    if "movementChoice" in fact:
                        speeds["movementChoice"] = fact["movementChoice"]
            require(json.loads(preserved["mechanics_json"]) == record["mechanics"], f"Full mechanics mismatch: {key}")
            domain = row["domain"]
            domains[domain] += 1
            admissions[row["admission"]] += 1
            table, fields = expectations(record, domain)
            if table:
                actual = typed[table].pop(row["entity_id"])
                for field, value in fields.items():
                    present = actual[field]
                    if field.endswith("_json") and present is not None:
                        present = json.loads(present)
                    require(value == present, f"Projection mismatch: {key}.{field}")
                    if value is None:
                        missing[domain + "." + field] += 1
    require(not pages and not expected, "Unmatched SRD facts")
    require(not catalog and not raw and not any(typed.values()), "SQLite has unmatched records")
    return dict(domains=domains, admissions=admissions, nulls=missing)


def preserve_legacy(db, legacy):
    for table, ddl in legacy.execute("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name"):
        columns = [r[1] for r in legacy.execute(f"PRAGMA table_info({table})")]
        projection = ",".join(columns)
        old = [tuple(row) for row in legacy.execute(f"SELECT {projection} FROM {table} ORDER BY {projection}")]
        new = [tuple(row) for row in db.execute(f"SELECT {projection} FROM {table} ORDER BY {projection}")]
        if table == "catalog_meta":
            new = [row for row in new if row[0] not in {"catalogSchemaVersion", "stage1Sha256", "expansionMigration", "srd521FieldsSha256"}]
        if table == "catalog_entities":
            key, nature = columns.index("legacy_key"), columns.index("magic_nature")
            adjusted = []
            for row in old:
                values = list(row)
                if row[key] == "gear:potion-of-healing":
                    require(row[nature] == "unknown", "Potion legacy transition mismatch")
                    values[nature] = "confirmed_yes"
                adjusted.append(tuple(values))
            old = adjusted
        require(old == new, f"Legacy data loss or unreviewed mutation: {table}")
        require(ddl.endswith("STRICT"), f"Non-strict legacy table: {table}")
        actual_ddl = db.execute("SELECT sql FROM sqlite_master WHERE name=?", (table,)).fetchone()[0]
        require(actual_ddl.endswith("STRICT"), f"Non-strict expanded table: {table}")


def connect(path):
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)
    db.row_factory = sqlite3.Row
    return db


def verify(snapshot, review, stage1, verified, manifest_path):
    meta = json.loads(verified.read_text())
    manifest = json.loads(manifest_path.read_text())
    require(digest(snapshot) == meta["sha256"], "Snapshot hash mismatch")
    require(digest(stage1) == manifest["stage1Sha256"] == meta["stage1Sha256"], "Legacy hash mismatch")
    files = sorted(review.glob("entities.*.jsonl"))
    require([p.name for p in files] == sorted(manifest["reviewedFilesSha256"]), "Reviewed file set mismatch")
    for path in files:
        require(digest(path) == manifest["reviewedFilesSha256"][path.name], f"Reviewed file hash mismatch: {path.name}")
    db, legacy = connect(snapshot), connect(stage1)
    try:
        require(not db.execute("PRAGMA foreign_key_check").fetchall(), "Foreign key failure")
        require(db.execute("PRAGMA integrity_check").fetchone()[0] == "ok", "Integrity failure")
        require(db.execute("PRAGMA user_version").fetchone()[0] == meta["catalogSchemaVersion"] == 2, "Schema version mismatch")
        preserve_legacy(db, legacy)
        return compare(db, review, manifest["srd521FieldsSha256"])
    finally:
        db.close()
        legacy.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, default=ROOT / "data/catalog-v2.sqlite")
    parser.add_argument("--review", type=Path, default=REVIEW)
    parser.add_argument("--stage1", type=Path, default=ROOT / "data/catalog-v2-stage1.sqlite")
    parser.add_argument("--verified", type=Path, default=ROOT / "data/verified.json")
    parser.add_argument("--manifest", type=Path, default=ROOT / "data/catalog-expansion-v2.json")
    args = parser.parse_args()
    print(json.dumps(verify(args.snapshot, args.review, args.stage1, args.verified, args.manifest), indent=2, sort_keys=True))
