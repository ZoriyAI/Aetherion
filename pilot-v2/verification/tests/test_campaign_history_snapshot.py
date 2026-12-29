import hashlib
import runpy
import sqlite3
import unittest
from contextlib import closing
from pathlib import Path


growth = runpy.run_path(str(Path(__file__).resolve().parents[1] / "campaign-growth.py"))
history_snapshot = growth["history_snapshot"]


class CampaignHistorySnapshotTest(unittest.TestCase):
    def test_omits_new_optional_defaults_but_preserves_real_feature_names(self):
        snapshot = {
            "bardicDice": {},
            "bardicOffer": None,
            "bardicResult": None,
            "bardicGrant": None,
            "actionTerm": None,
            "base": {
                "sheets": {
                    "p1": {"featureNames": None},
                    "p2": {"featureNames": {"SECOND_WIND": "Second Wind"}},
                },
            },
        }

        self.assertEqual(
            history_snapshot(snapshot),
            {"base": {"sheets": {"p1": {}, "p2": {"featureNames": {"SECOND_WIND": "Second Wind"}}}}},
        )
        self.assertIn("actionTerm", snapshot)

    def test_actual_action_and_bardic_sections_survive_and_hash_in_server_order(self):
        canonical = (
            b'{"base":{},"party":{},"bardicDice":{"p2":6},"bardicOffer":{"actor":"p2"},'
            b'"bardicResult":{"face":4},"bardicGrant":{"target":"p2"},"actionTerm":"SECOND_WIND"}'
        )
        snapshot = {
            "actionTerm": "SECOND_WIND",
            "bardicGrant": {"target": "p2"},
            "bardicResult": {"face": 4},
            "bardicOffer": {"actor": "p2"},
            "bardicDice": {"p2": 6},
            "party": {},
            "base": {},
        }
        self.assertEqual(history_snapshot(snapshot), snapshot)
        self.assertEqual(growth["history_hash"](snapshot), hashlib.sha256(canonical).hexdigest())
        changed = dict(snapshot, actionTerm="ACTION_SURGE")
        self.assertNotEqual(growth["history_hash"](snapshot), growth["history_hash"](changed))

    def test_migration_history_rejects_missing_renamed_failed_and_reordered_scripts(self):
        migrations = Path(__file__).resolve().parents[2] / "catalog-store/src/main/resources/db/migration"
        rows = []
        for path in migrations.glob("V*__*.sql"):
            version = path.name.split("__", 1)[0][1:]
            rows.append((int(version), version, path.name, 1))
        rows.sort()

        def verify(records):
            with closing(sqlite3.connect(":memory:")) as db:
                db.execute("CREATE TABLE flyway_schema_history(installed_rank, version, script, success)")
                db.executemany("INSERT INTO flyway_schema_history VALUES (?,?,?,?)", records)
                growth["verify_current_schema"](db)

        verify(rows)
        invalid = {
            "missing": rows[:1] + rows[2:],
            "stale": rows[:-1],
            "renamed": [(1, "1", "V1__wrong.sql", 1)] + rows[1:],
            "failed": [(*rows[0][:3], 0)] + rows[1:],
            "reordered": [(2, *rows[0][1:]), (1, *rows[1][1:])] + rows[2:],
        }
        for reason, records in invalid.items():
            with self.subTest(reason=reason), self.assertRaisesRegex(AssertionError, "MIGRATION_HISTORY_DIFFERS"):
                verify(records)

    def test_finale_digest_matches_jackson_utf8_and_preserves_ordered_arrays(self):
        final = {"words": ["Рада", "😀"], "stage": "CLOSED"}
        expected = '{"base":{},"finale":{"stage":"CLOSED","words":["Рада","\\uD83D\\uDE00"]}}'
        digest = hashlib.sha256(expected.encode()).hexdigest()
        self.assertEqual(growth["history_hash"]({"finale": final, "base": {}}), digest)
        for words in (["😀", "Рада"], ["Рада", r"\uD83D\uDE00"]):
            with self.subTest(words=words):
                changed = {"base": {}, "finale": dict(final, words=words)}
                self.assertNotEqual(growth["history_hash"](changed), digest)


if __name__ == "__main__":
    unittest.main()
