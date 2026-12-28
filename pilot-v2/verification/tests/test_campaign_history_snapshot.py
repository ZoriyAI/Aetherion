import runpy
import unittest
from pathlib import Path


history_snapshot = runpy.run_path(str(Path(__file__).resolve().parents[1] / "campaign-growth.py"))["history_snapshot"]


class CampaignHistorySnapshotTest(unittest.TestCase):
    def test_omits_new_optional_defaults_but_preserves_real_feature_names(self):
        snapshot = {
            "bardicDice": {},
            "bardicOffer": None,
            "bardicResult": None,
            "bardicGrant": None,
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


if __name__ == "__main__":
    unittest.main()
