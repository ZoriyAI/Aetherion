#!/usr/bin/env python3
"""Offline verifier regressions; retains synthetic SQLite fixtures in /dev/shm."""
import contextlib
import io
import json
import runpy
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

CHECK = runpy.run_path(str(Path(__file__).with_name("check-campaign-table-live.py")))


class RecordedReviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.retained = Path(tempfile.mkdtemp(prefix="aetherion-live-verifier-", dir="/dev/shm"))

    @classmethod
    def tearDownClass(cls):
        print("Retained synthetic fixtures:", cls.retained, file=sys.stderr)

    def fixture(self, answer="После перерыва вернулись за стол. В мире время не прошло."):
        root = self.retained / self._testMethodName
        root.mkdir()
        table = root / "table-1"
        table.mkdir()
        proof = dict(scope="PACKAGED_JVM_STREAM", status="PASS",
                     tables=[dict(status="PASS", seats=1, events=4, sessions=2)])
        (root / "proof.json").write_text(json.dumps(proof))
        (table / "review.json").write_text(json.dumps(dict(world={}, answers=["Синтетическое наблюдение.", answer])))
        db = sqlite3.connect(table / "campaign.sqlite")
        with db:
            db.executescript("""
                CREATE TABLE campaign_event_trail(game_id,session_id,revision,verb,input,delta,world_minute);
                CREATE TABLE campaign_saves(payload,state_version);
                CREATE TABLE campaign_sessions(start_revision);
                INSERT INTO campaign_sessions VALUES(1),(3);
            """)
            rows = [
                ("CREATE", {"actors": {"p1": {}}, "base": {"answer": None}, "minute": 0}),
                ("SPEAK", {"base": {"answer": {"kind": "ANSWER", "reply": "Синтетическое наблюдение."}}}),
                ("CONTINUE", {}),
                ("SPEAK", {"base": {"answer": {"kind": "ANSWER", "reply": answer}}}),
            ]
            for revision, (verb, fields) in enumerate(rows, 1):
                edits = [dict(path=[k], value=v) for k, v in fields.items()]
                delta = dict(format=1, worldMinute=0, edits=edits)
                request = {"line": {"kind": "QUESTION"}} if verb == "SPEAK" else {}
                db.execute("INSERT INTO campaign_event_trail VALUES(?,?,?,?,?,?,?)",
                           ("synthetic", "s1" if revision < 3 else "s2", revision, verb,
                            json.dumps(request), json.dumps(delta), 0))
            state = dict(actors={"p1": {}}, base=dict(answer=dict(kind="ANSWER", reply=answer)), minute=0)
            db.execute("INSERT INTO campaign_saves VALUES(?,4)", (json.dumps(state),))
        db.close()
        return root

    def test_russian_denial_against_actual_continue(self):
        report = CHECK["inspect"](self.fixture("Перерыва не было — мы только прибыли."))
        self.assertEqual(1, report["contradictionCount"])
        self.assertEqual("CONTRADICTION_FOUND", report["status"])
        self.assertEqual("UNREVIEWED", report["semanticAcceptance"])

    def test_no_covered_error_is_never_semantic_pass(self):
        report = CHECK["inspect"](self.fixture())
        self.assertEqual(0, report["contradictionCount"])
        self.assertEqual("NO_COVERED_CONTRADICTION_FOUND", report["status"])
        self.assertEqual("UNREVIEWED", report["semanticAcceptance"])

    def test_world_scope_is_not_table_pause(self):
        report = CHECK["inspect"](self.fixture("В игровом мире перерыва не было."))
        self.assertEqual(0, report["contradictionCount"])
        self.assertEqual("WORLD_SCOPED_BREAK_CLAIM_UNREVIEWED",
                         report["tables"][0]["findings"][0]["code"])
        clock = report["tables"][0]["continuations"][0]
        self.assertEqual(clock["worldMinuteBefore"], clock["worldMinuteAfter"])

    def test_denial_needs_actual_continue(self):
        self.assertEqual([], CHECK["break_claim_codes"]("Перерыва не было.", False))

    def test_russian_denial_variants(self):
        for text in ["Перерыва не было.", "Никакого перерыва не было.", "Не было паузы.",
                     "Мы не делали перерыв.", "Вы не прерывались.", "Играли без перерыва."]:
            with self.subTest(text=text):
                self.assertIn("TABLE_BREAK_DENIED_AFTER_CONTINUE", CHECK["break_claim_codes"](text, True))

    def test_question_text_alone_is_not_an_answer(self):
        self.assertEqual([], CHECK["break_claim_codes"]("В мире не прошло ни минуты.", True))

    def test_uncovered_claim_stays_unreviewed(self):
        report = CHECK["inspect"](self.fixture("Непроверенное обещание неизвестному жителю."))
        self.assertEqual("UNREVIEWED", report["semanticAcceptance"])
        self.assertEqual("UNREVIEWED_EXCEPT_LISTED_CONTRADICTIONS",
                         report["tables"][0]["semanticCoverage"])

    def test_review_tamper_rejected(self):
        root = self.fixture()
        (root / "table-1/review.json").write_text(json.dumps(dict(answers=["invented", "invented"])))
        with self.assertRaisesRegex(CHECK["EvidenceError"], "REVIEW_SQLITE_ANSWERS_MISMATCH"):
            CHECK["inspect"](root)

    def test_saved_state_tamper_rejected(self):
        root = self.fixture()
        with contextlib.closing(sqlite3.connect(root / "table-1/campaign.sqlite")) as db, db:
            saved = json.loads(db.execute("SELECT payload FROM campaign_saves").fetchone()[0])
            saved["actors"] = {}
            db.execute("UPDATE campaign_saves SET payload=?", (json.dumps(saved),))
        with self.assertRaisesRegex(CHECK["EvidenceError"], "EVENT_SAVE_STATE_MISMATCH"):
            CHECK["inspect"](root)

    def test_incorrect_report_count_rejected(self):
        root = self.fixture()
        proof = json.loads((root / "proof.json").read_text())
        proof["tables"][0]["events"] = 99
        (root / "proof.json").write_text(json.dumps(proof))
        with self.assertRaisesRegex(CHECK["EvidenceError"], "PROOF_EVENT_COUNT_MISMATCH"):
            CHECK["inspect"](root)

    def test_nonempty_wal_not_silently_ignored(self):
        root = self.fixture()
        (root / "table-1/campaign.sqlite-wal").write_bytes(b"synthetic uncheckpointed WAL")
        with self.assertRaisesRegex(CHECK["EvidenceError"], "UNCHECKPOINTED_WAL"):
            CHECK["inspect"](root)

    def test_database_and_review_unchanged(self):
        root = self.fixture()
        before = {str(p.relative_to(root)): (p.read_bytes(), p.stat().st_mtime_ns)
                  for p in root.rglob("*") if p.is_file()}
        CHECK["inspect"](root)
        after = {str(p.relative_to(root)): (p.read_bytes(), p.stat().st_mtime_ns)
                 for p in root.rglob("*") if p.is_file()}
        self.assertEqual(before, after)

    def test_cli_sanitizes_failure(self):
        # The message could contain private text; it must never reach stdout.
        output = io.StringIO()
        with patch.dict(CHECK["main"].__globals__, inspect=lambda _: (_ for _ in ()).throw(ValueError("PRIVATE"))), \
                patch("sys.argv", ["check", "/nonexistent-synthetic"]), contextlib.redirect_stdout(output):
            self.assertEqual(2, CHECK["main"]())
        self.assertNotIn("PRIVATE", output.getvalue())


if __name__ == "__main__":
    unittest.main()
