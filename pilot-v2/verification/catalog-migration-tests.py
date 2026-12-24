"""Replay and adversarial verification; all isolated artifacts are retained."""
from contextlib import closing
import hashlib
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STAGE1_SHA256 = "7325046f06cb797655716793460fb08fe53c43bbf0cd1653b68c96fc6c96bfd8"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def logical_snapshot(path):
    with closing(sqlite3.connect(path)) as db:
        schema = db.execute("SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name").fetchall()
        tables = [row[1] for row in schema if row[0] == "table"]
        content = {}
        for table in tables:
            columns = [row[1] for row in db.execute(f"PRAGMA table_info({table})")]
            order = ",".join(columns)
            content[table] = db.execute(f"SELECT * FROM {table} ORDER BY {order}").fetchall()
        return schema, content


class CatalogMigrationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        artifacts = ROOT / ".local"
        artifacts.mkdir(exist_ok=True)
        cls.retained = Path(tempfile.mkdtemp(prefix="catalog-migration-", dir=artifacts))
        print(f"Retained migration evidence: {cls.retained}", flush=True)

    def command(self, script, *args):
        return subprocess.run([sys.executable, "-B", str(ROOT / "verification" / script), *map(str, args)],
                              cwd=self.retained, capture_output=True, text=True, check=False)

    def replay(self, target, *args):
        return self.command("catalog_expansion_v2.py", "--output", target, *args)

    def test_replay_is_byte_reproducible_and_stage1_is_real_legacy_pin(self):
        stage1 = ROOT / "data/catalog-v2-stage1.sqlite"
        self.assertEqual(STAGE1_SHA256, digest(stage1))
        expected = json.loads((ROOT / "data/verified.json").read_text())["sha256"]
        manifest = json.loads((ROOT / "data/catalog-expansion-v2.json").read_text())
        replays = []
        for name in ("replay-one.sqlite", "replay-two.sqlite"):
            target = self.retained / name
            result = self.replay(target)
            self.assertEqual(0, result.returncode, result.stderr)
            replays.append(digest(target))
            self.assertEqual(logical_snapshot(ROOT / "data/catalog-v2.sqlite"), logical_snapshot(target))
            if sqlite3.sqlite_version == manifest["buildSqliteVersion"]:
                self.assertEqual(expected, digest(target))
        self.assertEqual(replays[0], replays[1])
        self.assertEqual(STAGE1_SHA256, digest(stage1))

    def test_corrupted_legacy_input_fails_before_output_creation(self):
        source = self.retained / "corrupted-stage1.sqlite"
        source.write_bytes((ROOT / "data/catalog-v2-stage1.sqlite").read_bytes() + b"corruption")
        target = self.retained / "rejected-legacy.sqlite"
        result = self.replay(target, "--source", source)
        self.assertNotEqual(0, result.returncode)
        self.assertIn("Stage1 catalog hash mismatch", result.stderr)
        self.assertFalse(target.exists())

    def test_corrupted_review_fails_with_pristine_input_and_no_output(self):
        review = self.retained / "corrupted-review"
        shutil.copytree(ROOT.parent / "docs/srd-review", review)
        path = review / "entities.weapon.jsonl"
        rows = [json.loads(line) for line in path.read_text().splitlines()]
        self.assertEqual("1d8", rows[0]["mechanics"]["damageDice"])
        rows[0]["mechanics"]["damageDice"] = "1d9"
        path.write_text("\n".join(json.dumps(row) for row in rows) + "\n")
        target = self.retained / "rejected-review.sqlite"
        result = self.replay(target, "--review", review)
        self.assertNotEqual(0, result.returncode)
        self.assertIn("Reviewed file hash mismatch: entities.weapon.jsonl", result.stderr)
        self.assertFalse(target.exists())
        self.assertEqual(STAGE1_SHA256, digest(ROOT / "data/catalog-v2-stage1.sqlite"))

    def test_srd_provenance_and_field_types_fail_closed(self):
        from srd521_facts import FILENAME, load_facts
        review = self.retained / "corrupted-supplement"
        shutil.copytree(ROOT.parent / "docs/srd-review", review)
        path = review / FILENAME
        rows = [json.loads(line) for line in path.read_text().splitlines()]
        for key, field, invalid, expected in [
            ("spell:fireball", "value", "0 feet", "Invalid SRD range"),
            ("spell:fireball", "page", 0, "Invalid PDF page"),
            ("monster:ghost", "value", 1, "Invalid hover"),
            ("monster:ghost", "sourceRow", "0" * 64, "SRD provenance mismatch"),
        ]:
            with self.subTest(key=key, field=field):
                path.write_text("".join(json.dumps({**r, field: invalid} if r["entityKey"] == key else r) + "\n"
                                        for r in rows))
                with self.assertRaisesRegex(ValueError, expected):
                    load_facts(review, digest(path))
        path.write_text("".join(json.dumps(r) + "\n" for r in rows[:-1]))
        with self.assertRaisesRegex(ValueError, "Incomplete SRD keys"):
            load_facts(review, digest(path))
        target = self.retained / "missing-row.sqlite"
        result = self.replay(target, "--review", review)
        self.assertNotEqual(0, result.returncode)
        self.assertIn("supplement hash mismatch", result.stderr)
        self.assertFalse(target.exists())

    def test_srd_counts_in_physical_catalog(self):
        with closing(sqlite3.connect((ROOT / "data/catalog-v2.sqlite").as_uri() + "?mode=ro", uri=True)) as db:
            self.assertEqual((339, 339), db.execute(
                "SELECT count(*),count(NULLIF(trim(range_text),'')) FROM mech_spells").fetchone())
            self.assertEqual((331, 108, 16, 0, 1), db.execute(
                "SELECT count(*),count(hover),sum(hover),sum((hover IS NULL) != (fly_ft IS NULL)),"
                "count(movement_choice) FROM mech_monsters").fetchone())
            self.assertEqual(447, db.execute("SELECT count(*) FROM srd521_sources").fetchone()[0])

    def test_existing_output_is_never_overwritten(self):
        target = self.retained / "existing-output.sqlite"
        target.write_bytes(b"retain this artifact")
        result = self.replay(target)
        self.assertNotEqual(0, result.returncode)
        self.assertIn("Output already exists", result.stderr)
        self.assertEqual(b"retain this artifact", target.read_bytes())

    def test_independent_reconciler_detects_projection_drift_even_with_updated_digest(self):
        target = self.retained / "mutated-projection.sqlite"
        shutil.copyfile(ROOT / "data/catalog-v2.sqlite", target)
        with closing(sqlite3.connect(target)) as db, db:
            db.execute("PRAGMA journal_mode=PERSIST")
            db.execute("UPDATE mech_equipment SET versatile_dice='1d12' WHERE entity_id='weapon:battleaxe'")
        verified = json.loads((ROOT / "data/verified.json").read_text())
        verified["sha256"] = digest(target)
        pin = self.retained / "mutated-verified.json"
        pin.write_text(json.dumps(verified))
        result = self.command("reconcile-catalog.py", "--snapshot", target, "--verified", pin)
        self.assertNotEqual(0, result.returncode)
        self.assertIn("Projection mismatch: weapon:battleaxe.versatile_dice", result.stderr)

    def test_strict_types_and_json_shapes_reject_invalid_values(self):
        target = self.retained / "strict-contract.sqlite"
        shutil.copyfile(ROOT / "data/catalog-v2.sqlite", target)
        with closing(sqlite3.connect(target)) as db, db:
            db.execute("PRAGMA journal_mode=PERSIST")
            cases = [
                ("UPDATE mech_monsters SET xp='not-an-integer'", ()),
                ("UPDATE mech_monsters SET hover=2", ()),
                ("UPDATE mech_monsters SET climb_ft=-1", ()),
                ("UPDATE mech_monsters SET abilities_json='[]'", ()),
                ("UPDATE mech_spells SET classes_json='{}'", ()),
                ("UPDATE mech_equipment SET properties_json='{}'", ()),
                ("UPDATE mech_equipment SET adds_dex_mod=2", ()),
                ("UPDATE reviewed_records SET mechanics_json='[]'", ()),
            ]
            for sql, args in cases:
                with self.subTest(sql=sql), self.assertRaises(sqlite3.IntegrityError):
                    db.execute(sql, args)
            self.assertEqual("ok", db.execute("PRAGMA integrity_check").fetchone()[0])


if __name__ == "__main__":
    unittest.main(verbosity=2)
