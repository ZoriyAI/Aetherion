"""Offline rest-controller checks plus optional isolated packaged-JVM proof.

python3 -B campaign-spoken-rest-tests.py
SPOKEN_REST_DIST=DIST SPOKEN_REST_OUTPUT=NEW_DIRECTORY python3 -B campaign-spoken-rest-tests.py
The optional proof uses scripted speech/player/provider adapters, never home services.
All synthetic saves and reports are retained. No Gradle or physical-phone claim.
"""
import copy
import json
import os
import runpy
import threading
import unittest
from http.server import HTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
resolve_rest = runpy.run_path(str(HERE / "campaign-spoken-rest.py"))["resolve_rest"]


class WindowTable:
    def __init__(self, *windows):
        self.windows = iter(copy.deepcopy(windows))
        self.view = dict(revision=10, rest=next(self.windows), runtime={"currentHp": 4})
        self.commands = []

    def step(self, verb, **fields):
        self.commands.append((verb, fields))
        self.view.update(revision=self.view["revision"] + 1, rest=next(self.windows))
        return self.commands[-1]


class RestControllerTest(unittest.TestCase):
    def run_rest(self, table, *choices):
        decisions = iter(choices)
        replayed, recorded, offered = [], [], []
        def choose(proposal):
            self.assertIn("CONFIRM", proposal["decisionMeaning"])
            self.assertIn("CANCEL", proposal["decisionMeaning"])
            offered.append(proposal)
            return next(decisions)
        command = resolve_rest(table, choose, lambda _, cmd: replayed.append(cmd),
                               lambda _, **entry: recorded.append(entry))
        self.assertEqual(replayed, table.commands)
        self.assertEqual([row["restDecision"] for row in recorded], [row[0] for row in table.commands])
        self.assertTrue(all(row["restNarration"] == dict(status="NOT_REQUESTED", reason="REST_WINDOW_CONTROL_ONLY")
                            for row in recorded))
        self.assertEqual(command, table.commands[-1] if table.commands else None)
        self.assertIsNone(table.view["rest"])
        return offered

    def test_short_rest_explicit_die_spend_then_finish(self):
        table = WindowTable({"canSpend": True}, {"canSpend": False}, None)
        self.run_rest(table, "CONFIRM")
        self.assertEqual(table.commands, [("REST_SPEND", {}), ("REST_FINISH", {})])

    def test_short_rest_decline_preserves_die(self):
        table = WindowTable({"canSpend": True}, None)
        self.run_rest(table, "CANCEL")
        self.assertEqual(table.commands, [("REST_FINISH", {})])

    def test_short_rest_without_dice_finishes_without_an_extra_choice(self):
        table = WindowTable({"canSpend": False}, None)
        self.assertEqual(self.run_rest(table), [])

    def test_long_rest_uses_server_duration_then_finishes(self):
        table = WindowTable({"kind": "LONG", "phase": "RESTING", "canFinish": False},
                            {"kind": "LONG", "phase": "RESTING", "canFinish": True}, None)
        self.run_rest(table, "CONFIRM")
        self.assertEqual(table.commands, [("REST_STEP", {"activity": "SLEEP", "untilComplete": True}),
                                          ("REST_FINISH", {})])

    def test_long_rest_can_be_stopped_without_recovery(self):
        table = WindowTable({"kind": "LONG", "phase": "RESTING", "canFinish": False}, None)
        self.run_rest(table, "CANCEL")
        self.assertEqual(table.commands, [("REST_STOP", {})])

    def test_interrupted_rest_requires_own_resume_decision(self):
        table = WindowTable({"kind": "LONG", "phase": "INTERRUPTED", "canFinish": False},
                            {"kind": "LONG", "phase": "RESTING", "canFinish": False}, None)
        self.run_rest(table, "CONFIRM", "CANCEL")
        self.assertEqual(table.commands, [("REST_RESUME", {}), ("REST_STOP", {})])

    def test_unknown_window_and_choice_fail_before_a_mutation(self):
        for rest, choice in [({"kind": "OTHER"}, "CONFIRM"), ({"canSpend": True}, "SIGN")]:
            table = WindowTable(rest)
            with self.assertRaises(RuntimeError):
                resolve_rest(table, lambda _: choice, lambda *_: None, lambda *_: None)
            self.assertEqual(table.commands, [])


@unittest.skipUnless(os.getenv("SPOKEN_REST_DIST") and os.getenv("SPOKEN_REST_OUTPUT"), "packaged JVM paths not supplied")
class PackagedRestTest(unittest.TestCase):
    def test_two_seats_spoken_turn_rest_completion_stop_and_replay(self):
        spoken = runpy.run_path(str(HERE / "campaign-spoken-table.py"))
        rest = runpy.run_path(str(HERE / "campaign-long-rest.py"))
        home = Path(os.environ["SPOKEN_REST_DIST"]).resolve()
        root = Path(os.environ["SPOKEN_REST_OUTPUT"]).resolve()
        root.mkdir(mode=0o700)
        folder, tmp = root / "table", root / "tmp"
        folder.mkdir(mode=0o700)
        tmp.mkdir(mode=0o700)
        report = dict(status="IN_PROGRESS", provider="SCRIPTED", player="SCRIPTED", speech="STUBBED",
                      distribution=str(home), physicalPhone=False, liveAi=False, humanAcceptance=False, cases=[])
        with HTTPServer(("127.0.0.1", 0), rest["Provider"]) as model:
            model.calls = []
            threading.Thread(target=model.serve_forever, daemon=True).start()
            env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME") if key in os.environ}
            env.update(AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-spoken-rest",
                       AETHERION_RECALL="0", TABLE_BOTS_STREAM="1", HOME=str(root),
                       JAVA_OPTS=f"-Djava.io.tmpdir={tmp} -Duser.home={root}")
            table = spoken["bots"]["Table"](home, folder, env, model)
            table.handoffs = 0
            try:
                table.step("CREATE", starter="p1", heroes=[dict(seat=seat, character=seat, basis="FIGHTER", skin=None)
                           for seat in ("p1", "p2")], premise=spoken["bots"]["PREMISE"])
                table.step("ACCEPT")
                for seat in ("p1", "p2"):
                    table.seat(seat)
                    table.step("SHEET", **spoken["bots"]["SHEET"])
                cases = [("p1", "SHORT", "CANCEL", 60), ("p2", "LONG", "CANCEL", 0),
                         ("p2", "LONG", "CONFIRM", 480), ("p1", "SHORT", "CONFIRM", 60)]
                for seat, kind, rest_choice, minutes in cases:
                    table.seat(seat)
                    before = copy.deepcopy(spoken["stored"](folder)[1])
                    words = rest["SHORT_WORDS" if kind == "SHORT" else "LONG_WORDS"]
                    def decide(_env, _seat, task, state):
                        if task == "turn":
                            return dict(kind="FREE", words=words)
                        self.assertEqual(task, "proposal")
                        proposal = state["proposal"]
                        if "decisionMeaning" in proposal:
                            return dict(choice=rest_choice)
                        self.assertEqual(proposal["kind"], kind)
                        return dict(choice="CONFIRM")
                    def bridge(_table, operation, **fields):
                        if operation == "player":
                            return {"text": fields["words"]}
                        self.assertIsNotNone(table.view["rest"], "Narrate the accepted start before driving the rest window")
                        if kind == "LONG":
                            self.assertEqual(table.view["rest"]["kind"], "LONG")
                            self.assertFalse(table.view["rest"]["canFinish"])
                        return {"parts": 1}
                    with patch.dict(spoken["spoken_turn"].__globals__, decide=decide, bridge=bridge):
                        command, _, _ = spoken["spoken_turn"](table, seat, {})
                    after = spoken["stored"](folder)[1]
                    self.assertIsNone(table.view["rest"])
                    self.assertIsNone(table.view["activity"])
                    self.assertEqual(after["minute"], before["minute"] + minutes)
                    self.assertEqual(after["actors"]["p2" if seat == "p1" else "p1"],
                                     before["actors"]["p2" if seat == "p1" else "p1"])
                    if kind == "SHORT":
                        expected = [] if rest_choice == "CONFIRM" else before["actors"][seat]["availableHitDice"]
                        self.assertEqual(after["actors"][seat]["availableHitDice"], expected)
                    elif rest_choice == "CANCEL":
                        self.assertEqual(after["actors"][seat], before["actors"][seat])
                    else:
                        self.assertEqual(after["actors"][seat]["lastLongRest"], after["minute"])
                    table.restart()
                    table.resume(command)
                    self.assertEqual(spoken["stored"](folder)[1], after)
                    report["cases"].append(dict(seat=seat, kind=kind, choice=rest_choice, minutes=minutes,
                                                revision=table.view["revision"], replayAndRestart=True))
                rows, _ = spoken["stored"](folder)
                self.assertEqual([row[2:6] for row in rows], table.events)
                records = [json.loads(line) for line in (folder / "review.jsonl").read_text().splitlines()]
                controls = [row for row in records if "restDecision" in row]
                self.assertEqual(len(controls), 6)
                self.assertTrue(all(row["restNarration"]["status"] == "NOT_REQUESTED" for row in controls))
                report["voiceBoundary"] = "Accepted start narrated before rest control; later rest commands NOT_REQUESTED"
                report["status"] = "PASS"
            finally:
                (root / "views.json").write_text(json.dumps(table.views, ensure_ascii=False, indent=2) + "\n")
                table.restart()
                model.shutdown()
                report["modelCalls"] = model.calls
                if report["status"] != "PASS":
                    report["status"] = "FAIL"
                (root / "proof.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    unittest.main()
