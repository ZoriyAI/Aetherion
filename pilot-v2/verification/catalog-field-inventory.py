"""Build a reproducible per-entity field inventory for independent review."""
import argparse
import csv
import io
import json
import sqlite3
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / "docs/catalog-fields.csv"
FIELDS = {
    "weapon": ("damage_dice", "fixed_damage", "mastery", "base_cost_cp", "weight_lb",
               "damage_type", "properties_json", "range_normal_ft", "range_long_ft", "versatile_dice"),
    "armor": ("base_ac", "base_cost_cp", "weight_lb", "adds_dex_mod", "dex_mod_cap",
              "is_bonus_ac", "stealth_disadvantage", "str_minimum", "don_time", "doff_time"),
    "gear": ("base_cost_cp", "weight_lb"),
    "magic_item": ("base_cost_cp", "weight_lb"),
    "monster": ("ac", "hp", "cr", "walk_ft", "fly_ft", "swim_ft", "climb_ft", "burrow_ft",
                "hover", "movement_choice", "xp", "size", "creature_type", "abilities_json", "actions_json",
                "senses_json", "resistances_json", "immunities_json"),
    "spell": ("level", "casting_time", "ritual", "concentration", "school", "range_text",
              "components_json", "duration_text", "classes_json"),
}


def load_source():
    groups = defaultdict(list)
    for path in sorted((ROOT.parent / "docs/srd-review").glob("entities.*.jsonl")):
        for line in path.read_text(encoding="utf8").splitlines():
            record = json.loads(line)
            groups[record["domain"]].append(record)
    return groups


def snapshot(db):
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\n")
    writer.writerow(["entity_id", "source_key", "admission", "sql_null", "missing_in_mechanics",
                     "null_in_mechanics", "empty_arrays_in_mechanics", "empty_environments", "aliases"])
    aliases = defaultdict(list)
    for key, target in db.execute("SELECT legacy_key, entity_id FROM canonical_key_aliases ORDER BY legacy_key"):
        aliases[target].append(key)
    entities = {r["legacy_key"]: r for r in db.execute("SELECT * FROM catalog_entities")}
    sql = {}
    for table in ("mech_monsters", "mech_spells", "mech_equipment"):
        sql.update({row["entity_id"]: row for row in db.execute(f"SELECT * FROM {table}")})
    for _, group in sorted(load_source().items()):
        keys = sorted(set().union(*(r["mechanics"].keys() for r in group)))
        for record in sorted(group, key=lambda r: r["entityKey"]):
            source = record["entityKey"]
            row = entities.pop(source)
            key = row["entity_id"]
            data = record["mechanics"]
            missing = [k for k in keys if k not in data]
            null = [k for k in keys if k in data and data[k] is None]
            empty = [k for k in keys if data.get(k) == []]
            absent = [k for k in FIELDS.get(row["domain"], ()) if sql[key][k] is None]
            env = str(record.get("environments") == []).lower() if row["domain"] == "monster" else ""
            writer.writerow([key, source, row["admission"], " ".join(absent), " ".join(missing),
                             " ".join(null), " ".join(empty), env, " ".join(aliases[key])])
    if entities:
        raise ValueError("Database contains unreviewed entities")
    return output.getvalue().encode("utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    db = sqlite3.connect((ROOT / "data/catalog-v2.sqlite").as_uri() + "?mode=ro&immutable=1", uri=True)
    db.row_factory = sqlite3.Row
    try:
        inventory = snapshot(db)
    finally:
        db.close()
    if args.write:
        REPORT.write_bytes(inventory)
    if REPORT.read_bytes() != inventory:
        raise ValueError("Review the changed inventory and regenerate with --write")
    print(f"Catalog field inventory verified for {len(inventory.splitlines()) - 1} entities")
