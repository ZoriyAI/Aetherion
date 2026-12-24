"""Independently reconcile the pinned SQL projection with the reviewed public records."""
import hashlib
import json
import sqlite3
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "data/catalog-v2.sqlite"
REVIEW = ROOT.parent / "docs/srd-review"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def expectations(record, domain):
    facts = record["mechanics"]
    if domain in {"armor", "gear", "magic_item", "weapon"}:
        return "mech_equipment", {
            "base_cost_cp": record.get("costCp"),
            "weight_lb": record.get("weightLb"),
            "base_ac": facts.get("baseAc"),
        }
    if domain == "spell":
        return "mech_spells", {
            "level": facts["level"],
            "ritual": facts["ritual"],
            "concentration": facts["concentration"],
            "casting_time": facts["castingTime"],
        }
    if domain == "monster":
        return "mech_monsters", {
            "ac": facts["ac"], "hp": facts["hp"], "cr": record["cr"],
            **{speed + "_ft": facts["speeds"].get(speed) for speed in ("walk", "swim", "fly")},
        }
    require(domain == "rule_taxonomy", f"Unexpected domain {domain}")
    return None, {}


def load(db, table, key):
    records = list(db.execute(f"SELECT * FROM {table}"))
    index = {row[key]: row for row in records}
    require(len(records) == len(index), f"Duplicate {key} in {table}")
    return index


def compare(db):
    catalog = load(db, "catalog_entities", "legacy_key")
    typed = {t: load(db, t, "entity_id") for t in ("mech_monsters", "mech_spells", "mech_equipment")}
    domains, admissions, missing = Counter(), Counter(), Counter()
    for path in sorted(REVIEW.glob("entities.*.jsonl")):
        for line in path.read_text(encoding="utf-8").splitlines():
            record = json.loads(line)
            key = record["entityKey"]
            row = catalog.pop(key)
            require(record["content_sha256"] == row["source_hash"], f"Source drift: {key}")
            domain = row["domain"]
            domains[domain] += 1
            admissions[row["admission"]] += 1
            table, fields = expectations(record, domain)
            if table:
                actual = typed[table].pop(row["entity_id"])
                for field, value in fields.items():
                    require(value == actual[field], f"Projection mismatch: {key}.{field}")
                    if value is None:
                        missing[domain + "." + field] += 1
    require(not catalog and not any(typed.values()), "SQLite has unmatched records")
    print(json.dumps(dict(domains=domains, admissions=admissions, nulls=missing), indent=2, sort_keys=True))


def main():
    expected = json.loads((ROOT / "data/verified.json").read_text())["sha256"]
    require(hashlib.sha256(SNAPSHOT.read_bytes()).hexdigest() == expected, "Snapshot hash mismatch")
    db = sqlite3.connect(SNAPSHOT.as_uri() + "?mode=ro&immutable=1", uri=True)
    try:
        db.row_factory = sqlite3.Row
        require(not db.execute("PRAGMA foreign_key_check").fetchall(), "Foreign key failure")
        require(db.execute("PRAGMA integrity_check").fetchone()[0] == "ok", "Integrity failure")
        compare(db)
    finally:
        db.close()


if __name__ == "__main__":
    main()
