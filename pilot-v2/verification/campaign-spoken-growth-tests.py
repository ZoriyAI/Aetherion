"""Offline controller evidence only: python3 -B campaign-spoken-growth-tests.py.

No JVM/model/Gradle, services, retained player saves or automatic fixture cleanup.
The stateful fake tests command ownership, refusal, pause and verification failure;
it does not establish the correctness of the real GM's advancement judgement.
"""
import copy
import json
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch

review_growth = runpy.run_path(str(Path(__file__).with_name("campaign-spoken-growth.py")))["review_growth"]


class GrowthTable:
    def __init__(self, basis="WARLOCK", mode="REVIEW", review="CHOOSE", seat="p1", species=None):
        self.folder, self.commands, self.rows, self.replayed = Path("unused-unit-fixture"), [], [], []
        self.review, self.calls, self.rolls, self.tamper = review, 0, 0, None
        self.hero = dict(seat=seat, basis=basis, species=species)
        sheet = dict(constitution=14, armor="CHAIN_MAIL" if basis == "FIGHTER" else None)
        if basis == "FIGHTER":
            sheet["fightingStyle"] = "DEFENSE"
        actor = dict(currentHp=7, maxHp=12, availableHitDice=[], death=dict(dead=False),
                     armorClass=19, resources=[dict(pool="ACTION", left=0, maximum=1)],
                     slots=[dict(circle=1, used=1, maximum=1, shortRestRecovery=1)] if basis == "WARLOCK" else [],
                     tempHp=3, concentration="spell:hex", conditions=["POISONED"])
        self.state = dict(minute=90, actors={seat: actor, "neighbour": dict(currentHp=3, secret="PRIVATE_CANARY")},
                          base=dict(active=seat, sheets={seat: sheet}, story=dict(private="PRIVATE_CANARY")),
                          growth=dict(gains={}))
        die = 8 if basis == "WARLOCK" else 10
        self.view = dict(phase="PLAY", seat=seat, revision=10, sheet=copy.deepcopy(sheet),
                         company=dict(heroes=[self.hero, dict(seat="neighbour", basis="ROGUE")]),
                         stats=dict(hp=12, ac=19, proficiency=2))
        self.view["growth"] = dict(level=1, mode=mode, die=die, modifier=2,
                                   fixedGain=die // 2 + 3 + int(species == "DWARF"),
                                   evidence="Общий проход сохранён." if mode == "CHOOSE" else None,
                                   face=None, gain=None)
        self.refresh()

    def refresh(self):
        self.view["runtime"] = copy.deepcopy(self.state["actors"][self.view["seat"]])

    def read(self, _folder):
        return copy.deepcopy((self.rows, self.state))

    def step(self, verb, **fields):
        command = dict(verb=verb, input=fields, seat=self.view["seat"], expected=self.view["revision"],
                       operation=str(self.view["revision"] + 1))
        self.commands.append(command)
        growth, seat = self.view["growth"], self.view["seat"]
        if fields["decision"] == "REVIEW":
            self.calls += 1
            growth.update(mode=self.review, evidence="Общий проход сохранён." if self.review == "CHOOSE" else None)
        else:
            face = 1 if fields["decision"] == "ROLL" else None
            self.rolls += int(face is not None)
            gain = growth["fixedGain"] if face is None else max(1, face + growth["modifier"]) + int(self.hero["species"] == "DWARF")
            growth.update(mode="EARNED", level=2, face=face, gain=gain)
            actor = self.state["actors"][seat]
            actor.update(currentHp=actor["currentHp"] + gain, maxHp=actor["maxHp"] + gain)
            actor["availableHitDice"].append(growth["die"])
            for slot in actor["slots"]:
                slot.update(maximum=2, shortRestRecovery=2)
            self.view["stats"]["hp"] += gain
            self.state["growth"]["gains"][seat] = dict(face=face, gain=gain)
        self.rows.append(copy.deepcopy(command))
        self.view["revision"] += 1
        self.refresh()
        if self.tamper:
            self.tamper(self)
        return copy.deepcopy(command)

    def replay(self, command):
        if command != self.commands[-1]:
            raise RuntimeError("Different operation replayed")
        before = self.calls, self.rolls
        self.replayed.append(command)
        if before != (self.calls, self.rolls):
            raise RuntimeError("Replay invoked a model or die")


class GrowthFlowTest(unittest.TestCase):
    def run_growth(self, table, *choices):
        initial = len(table.commands)
        pending, offered, recorded = iter(choices), [], []
        def choose(proposal):
            offered.append(copy.deepcopy(proposal))
            return next(pending)
        with patch.dict(review_growth.__globals__, stored=table.read):
            command = review_growth(table, choose, lambda **fields: recorded.append(fields), table.replay)
        self.assertEqual(table.replayed, table.commands)
        self.assertEqual(command, table.commands[-1] if len(table.commands) > initial else None)
        self.assertNotIn("PRIVATE_CANARY", json.dumps([offered, recorded], ensure_ascii=False))
        self.assertTrue(all(row.get("seat") == table.view["seat"] for row in recorded))
        return offered, recorded

    def test_review_then_wait_never_chooses_or_awards(self):
        table = GrowthTable(review="WAIT")
        before = copy.deepcopy(table.state)
        offers, rows = self.run_growth(table, "REVIEW")
        self.assertEqual(table.state, before)
        self.assertEqual([o["options"] for o in offers], [["REVIEW", "PAUSE"]])
        self.assertEqual(rows[-1]["growthStatus"], "WAIT")
        self.assertEqual((table.calls, table.rolls), (1, 0))

    def test_review_remaining_window_needs_another_explicit_request(self):
        table = GrowthTable(review="REVIEW")
        offers, rows = self.run_growth(table, "REVIEW")
        self.assertEqual((len(offers), len(table.commands), rows[-1]["growthStatus"]), (1, 1, "REVIEW"))

    def test_fixed_and_roll_for_each_class_and_nondefault_seat(self):
        for basis in ("WARLOCK", "FIGHTER"):
            for choice in ("FIXED", "ROLL"):
                with self.subTest(basis=basis, choice=choice):
                    table = GrowthTable(basis=basis, seat="p2")
                    old = copy.deepcopy(table.state)
                    offers, rows = self.run_growth(table, "REVIEW", choice)
                    self.assertEqual(offers[-1]["options"], ["FIXED", "ROLL", "PAUSE"])
                    self.assertEqual(table.state["actors"]["neighbour"], old["actors"]["neighbour"])
                    self.assertEqual(table.state["base"]["sheets"], old["base"]["sheets"])
                    self.assertEqual(rows[-1]["growthStatus"], "EARNED")
                    self.assertEqual(table.view["growth"]["gain"], (7 if basis == "WARLOCK" else 8) if choice == "FIXED" else 3)
                    self.assertEqual(table.state["actors"]["p2"]["resources"], old["actors"]["p2"]["resources"])
                    if basis == "WARLOCK":
                        self.assertEqual(table.state["actors"]["p2"]["slots"][0]["used"], 1)
                    self.assertEqual((table.calls, table.rolls), (1, int(choice == "ROLL")))
                    self.run_growth(table)  # Repeat invocation cannot earn another level.
                    self.assertEqual(len(table.commands), 2)

    def test_pause_before_review_and_after_grant_preserves_offer(self):
        for mode in ("REVIEW", "CHOOSE"):
            table = GrowthTable(mode=mode)
            before = table.read(table.folder), copy.deepcopy(table.view)
            _, rows = self.run_growth(table, "PAUSE")
            self.assertEqual(before, (table.read(table.folder), table.view))
            self.assertEqual(rows[-1]["growthDecision"], "PAUSE")
        table = GrowthTable()
        self.run_growth(table, "REVIEW", "PAUSE")
        self.assertEqual((len(table.commands), table.view["growth"]["mode"]), (1, "CHOOSE"))
        self.run_growth(table, "ROLL")
        self.assertEqual((len(table.commands), table.rolls), (2, 1))

    def test_dwarf_bonus_and_low_roll_are_not_fabricated(self):
        table = GrowthTable(mode="CHOOSE", species="DWARF")
        self.run_growth(table, "ROLL")
        self.assertEqual((table.view["growth"]["face"], table.view["growth"]["gain"]), (1, 4))

    def test_wait_locked_and_missing_projection_never_ask(self):
        for mode in ("WAIT", "LOCKED", "MISSING", "HIDDEN"):
            table = GrowthTable(mode="WAIT" if mode in ("MISSING", "HIDDEN") else mode)
            if mode == "MISSING":
                table.view.pop("growth")
            if mode == "HIDDEN":
                table.view = dict(phase="HANDOFF", seat="p1", revision=10)
            self.run_growth(table)
            self.assertEqual(table.commands, [])


class GrowthRefusalTest(unittest.TestCase):
    def invoke(self, table, choice="FIXED", replay=None):
        with patch.dict(review_growth.__globals__, stored=table.read):
            return review_growth(table, lambda _: choice, lambda **_: None, replay or table.replay)

    def test_invalid_choices_and_extra_payloads_cannot_become_commands(self):
        for choice in ("CONFIRM", "ROLL:p2", "", None, dict(choice="FIXED", gain=999), "REVIEW"):
            table = GrowthTable(mode="CHOOSE")
            with self.subTest(choice=choice), self.assertRaisesRegex(RuntimeError, "INVALID_CHOICE"):
                self.invoke(table, choice)
            self.assertEqual(table.commands, [])

    def test_bad_level_class_projection_and_privacy_refused(self):
        changes = [lambda t: t.hero.update(basis="WIZARD"), lambda t: t.view["growth"].update(level=3),
                   lambda t: t.view["growth"].update(die=12), lambda t: t.view["growth"].update(evidence=None),
                   lambda t: t.view["growth"].update(face=4), lambda t: t.view["growth"].update(modifier=True),
                   lambda t: t.view.update(actors={}), lambda t: t.view["growth"].update(scholarOptions=[]),
                   lambda t: t.state["base"].update(active="neighbour"),
                   lambda t: t.state["actors"]["p1"].update(currentHp=0)]
        for change in changes:
            table = GrowthTable(mode="CHOOSE")
            change(table)
            with self.subTest(change=change), self.assertRaises(RuntimeError):
                self.invoke(table)
            self.assertEqual(table.commands, [])

    def test_stale_decision_cannot_send_command_for_new_holder(self):
        table = GrowthTable(mode="CHOOSE")
        def choose(_proposal):
            table.view["seat"] = "neighbour"
            return "ROLL"
        with self.assertRaisesRegex(RuntimeError, "CHANGED_DURING_CHOICE"):
            review_growth(table, choose, lambda **_: None, table.replay)
        self.assertEqual(table.commands, [])

    def test_resource_neighbour_style_time_face_and_level_tampering_detected(self):
        changes = [lambda t: t.state["actors"]["neighbour"].update(currentHp=10),
                   lambda t: t.state["actors"]["p1"]["resources"][0].update(left=1),
                   lambda t: t.state["actors"]["p1"]["slots"][0].update(used=0),
                   lambda t: t.state["base"]["sheets"]["p1"].update(fightingStyle="ARCHERY"),
                   lambda t: t.state.update(minute=91), lambda t: t.view["growth"].update(face=99),
                   lambda t: t.view["runtime"].update(currentHp=999),
                   lambda t: t.view["runtime"]["resources"][0].update(left=1),
                   lambda t: t.view["growth"].update(level=1), lambda t: t.view["stats"].update(hp=999)]
        for change in changes:
            table = GrowthTable(mode="CHOOSE")
            table.tamper = change
            with self.subTest(change=change), self.assertRaises(RuntimeError):
                self.invoke(table)

    def test_repeat_that_changes_save_is_detected(self):
        table = GrowthTable(mode="CHOOSE")
        def bad_replay(command):
            table.rows.append(command)
        with self.assertRaisesRegex(RuntimeError, "REPLAY_CHANGED_STATE"):
            self.invoke(table, replay=bad_replay)

    def test_review_cannot_award_or_refresh_resources(self):
        table = GrowthTable()
        table.tamper = lambda t: t.state["actors"]["p1"].update(currentHp=12)
        with self.assertRaisesRegex(RuntimeError, "REVIEW_CHANGED_RESOURCES"):
            self.invoke(table, "REVIEW")

    def test_options_and_projection_passed_to_choose_are_isolated(self):
        table = GrowthTable(mode="CHOOSE")
        def choose(proposal):
            self.assertEqual(set(proposal), {"seat", "basis", "growth", "options", "decisionMeaning"})
            proposal["options"].append("SIGN")
            proposal["growth"]["gain"] = 999
            return "SIGN"
        with self.assertRaisesRegex(RuntimeError, "INVALID_CHOICE"):
            review_growth(table, choose, lambda **_: None, table.replay)
        self.assertEqual(table.commands, [])

    def test_rejected_live_review_is_propagated_without_choice_or_repair(self):
        table = GrowthTable()
        before = table.read(table.folder), copy.deepcopy(table.view)
        with patch.object(table, "step", side_effect=RuntimeError("ADVANCEMENT_UNAVAILABLE")):
            with self.assertRaisesRegex(RuntimeError, "ADVANCEMENT_UNAVAILABLE"):
                self.invoke(table, "REVIEW")
        self.assertEqual(before, (table.read(table.folder), table.view))


if __name__ == "__main__":
    unittest.main()
