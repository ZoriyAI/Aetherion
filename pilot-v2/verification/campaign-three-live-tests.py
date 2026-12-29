"""Lexical observations are review aids. Neither narration quality nor player consent is inferred."""
import json
import runpy
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

kit = runpy.run_path(str(Path(__file__).with_name("campaign-three-live.py")))


class DeliveryTests(unittest.TestCase):
    def measure(self, *pairs):
        records = [{"opening": {}}, {"kind": "FREE", "answer": None}]
        records.extend(dict(kind="DECLINE", answer=dict(kind="SCENE", reply=r, development=d))
                       for r, d in pairs)
        review = Mock()
        review.read_text.return_value = "\n".join(map(json.dumps, records))
        return kit["refusal_observations"](review)

    def test_repeated_phrase_in_different_observations_counts_once(self):
        first = "Здесь четыре важных слова."
        result = self.measure((first, first), ("«ЗДЕСЬ» четыре важных слова!", "Пауза."))
        self.assertEqual(dict(observations=2, mostCommonOpenerCount=2, repeatedFourWordPhrases=1, maxWords=8), result)

    def test_no_cross_sentence_or_within_turn_false_positive(self):
        result = self.measure(("One two", "three four"), ("ONE TWO THREE FOUR", "One two three four"))
        self.assertEqual(0, result["repeatedFourWordPhrases"])

    def test_no_observation_is_not_a_sample(self):
        self.assertEqual(set(self.measure().values()), {0})
        with self.assertRaises(AssertionError):
            self.measure(("...", "No reply"))

    def test_custom_premise_cannot_enable_cloud_or_silently_use_default(self):
        for args in (["--own-goal", "--jev"], ["--jev", "--own-goal"], ["--own-goal", "empty.txt"]):
            with self.subTest(args=args), patch("sys.argv", ["probe", "dist", "out", *args]), \
                    patch.object(Path, "read_text", return_value="  \n"), self.assertRaises(SystemExit):
                kit["main"]()


if __name__ == "__main__":
    unittest.main()
