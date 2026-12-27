import json
import unittest
from dataclasses import asdict, replace
from witness_history import Report, belief, record


class TwoWitnesses(unittest.TestCase):
    def setUp(self):
        self.opened = Report("a", "old", "crossing", 10, "open", "carrier", 10)
        self.closed = Report("a", "new", "crossing", 20, "closed", "keeper", 20)
        self.told = replace(self.closed, witness="carrier", via="keeper", learned=42)
        self.base = record(record((), self.opened), self.closed)

    def test_knowledge_lags_the_change_and_survives_reload(self):
        history = record(self.base, self.told)
        data = json.dumps([asdict(r) for r in history])
        rebuilt = ()
        for row in json.loads(data):
            rebuilt = record(rebuilt, Report(**row))
        self.assertEqual(history, rebuilt)
        self.assertEqual("closed", belief(rebuilt, "a", "crossing", "keeper", 21, 21))
        self.assertEqual("open", belief(rebuilt, "a", "crossing", "carrier", 41, 41))
        self.assertEqual("closed", belief(rebuilt, "a", "crossing", "carrier", 42, 42))
        self.assertEqual("open", belief(rebuilt, "a", "crossing", "carrier", 19, 42))
        self.assertIsNone(belief(rebuilt, "b", "crossing", "carrier", 42, 42))
        self.assertIsNone(belief(rebuilt, "a", "crossing", "stranger", 42, 42))
        self.assertIs(record(history, self.told), history)

    def test_conflict_is_not_arbitrarily_resolved_and_late_old_news_does_not_reopen(self):
        h = record(self.base, self.told)
        delayed = replace(self.opened, event="old2", at=15, learned=51)
        self.assertEqual("closed", belief(record(h, delayed), "a", "crossing", "carrier", 55, 55))
        conflict = replace(self.told, event="other", statement="open", via=None)
        self.assertIsNone(belief(record(h, conflict), "a", "crossing", "carrier", 55, 55))

    def test_relay_requires_a_recorded_source_in_the_same_world(self):
        for change in [dict(game="b"), dict(via="stranger"), dict(learned=19),
                       dict(statement="open"), dict(at=11), dict(via="carrier")]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                record(self.base, replace(self.told, **change))
        delayed = record((), replace(self.closed, learned=44))
        with self.assertRaises(ValueError):
            record(delayed, self.told)


if __name__ == "__main__":
    unittest.main()
