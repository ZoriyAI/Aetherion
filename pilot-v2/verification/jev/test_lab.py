"""Offline regression and policy checks. No HTTP or real game files."""
import copy
import hashlib
import json
import unittest
from pathlib import Path
from unittest.mock import patch

import evaluate
import lab
from followthrough import advance, candidates, world
from journey import POOL, offered
from npc import projection, tactics

ROOT = Path(__file__).resolve().parent


class Experiments(unittest.TestCase):
    def test_no_expected_outcome_in_request(self):
        for mode, case in evaluate.schedule():
            data = evaluate.payload(mode, case)
            self.assertEqual(set(data), {"model", "state", "questions"})
            self.assertEqual(set(data["questions"]["pick"]), {"type", "instructions", "criteria"})
            self.assertEqual(data["state"], case.state)
            self.assertEqual(data["questions"]["pick"]["criteria"], case.options)
            self.assertGreaterEqual(len(case.options), 2)

    def test_projection_does_not_leak_oracle(self):
        self.assertEqual(projection((2, 2), (1, 2), (5, 2))["east"], (True, 10, 5))
        for a, b in zip(list(tactics())[::2], list(tactics())[1::2]):
            self.assertEqual((a.state, a.question, a.expected), (b.state, b.question, b.expected))
            self.assertEqual(set(a.options), set(b.options))

    def test_bad_provider_output(self):
        data = evaluate.payload("base", evaluate.TRIALS[0])
        bad = dict(model="typesafe/jev-1.16-20261216", answers={"pick": {"type": "choice",
                   "probabilities": {"illegal": 1}, "confidence": 1, "choice": "illegal"}})
        with self.assertRaises(ValueError):
            lab.parse(data, bad)
        for x in (None, True, float("nan"), -1, 1.01):
            with self.assertRaises(ValueError):
                evaluate.scalar(x)

    def test_new_world_no_source(self):
        w = world(1, "gone")
        w["known"] = [21, 23]
        self.assertEqual(list(candidates(w)), ["idle"])
        saved = copy.deepcopy(w)
        with self.assertRaises(ValueError):
            advance(w, "k23", 0)
        self.assertEqual(w, saved)

    def test_no_double_spend_or_replay(self):
        w = world(1, "open")
        for t in range(3):
            advance(w, "k21", t)
        self.assertEqual((w["owned"], w["coins"]), ([21], 0))
        saved = copy.deepcopy(w)
        for rev in (2, 3):
            with self.assertRaises(ValueError):
                advance(w, "k21", rev)
        self.assertEqual(w, saved)

    def test_no_recent_duplicates_in_rotation(self):
        pool = list(POOL)
        self.assertEqual(set(offered(pool, "rotating")), set(pool[:-2]))

    def test_same_dice_schedule(self):
        data = ROOT / "round2"
        if not data.is_dir():
            self.skipTest("requires bundled observation pack")
        paths = [p for file in ("journey", "rotation") for p in json.loads((data / (file+".json")).read_text())]
        for w in range(6):
            gates = {tuple(r["tick"] for r in p["rows"] if r["event"]) for p in paths if p["world"] == w}
            self.assertEqual(len(gates), 1)

    def test_strict_replay(self):
        folder = ROOT / "round2"
        if not folder.is_dir():
            self.skipTest("requires bundled observation pack")
        with patch("evaluate.request", side_effect=AssertionError("network use")):
            replay = lab.Replay(folder)
            with self.assertRaises(ValueError):
                replay.query(next(iter(replay.rows)), {"model": "tampered"})
            for phase in lab.STAGES:
                lab.run_phase(replay, phase)
            self.assertEqual(set(replay.rows), replay.used)

    def test_manifest(self):
        path = ROOT / "SHA256SUMS.txt"
        if not path.exists():
            self.skipTest("run from the unpacked release")
        wanted = {}
        for row in path.read_text().splitlines():
            digest, name = row.split("  ", 1)
            self.assertNotIn(name, wanted)
            wanted[name] = digest
        files = [p for p in ROOT.rglob("*") if p.is_file() and p != path and "__pycache__" not in p.parts]
        self.assertEqual({p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                          for p in files}, wanted)


if __name__ == "__main__":
    unittest.main()
