"""Request and verify server-owned growth for one active WARLOCK/FIGHTER bot.

review_growth(table, choose, record, replay) returns the last command or None.
choose(proposal) returns one exact string from proposal['options']: REVIEW/PAUSE
at REVIEW, FIXED/ROLL/PAUSE at CHOOSE. PAUSE defers only this personal choice.
Calling the helper is not consent: REVIEW also requires the active bot's choice.
WAIT/LOCKED/EARNED and hidden or missing sheets never issue a command or ask.
One invocation reviews at most one server window; another REVIEW is not a loop.

table is the existing campaign-table-bots Table, including folder/view/step.
record(**fields) and replay(command) are caller-bound closures. replay must use
the identical operation and check model-call counts; this helper additionally
checks exact saved rows/state and projection equality. Call only for the bot
currently holding the revealed phone. No handoff, resource writes, model stub,
style replacement, forced success, session pause, or session ending is supplied.
Only the bot's growth projection reaches choose/record, never the save/history.
Unit tests prove the controller; a live GM/JVM run remains a separate proof.
"""
import copy
import runpy
from pathlib import Path

stored = runpy.run_path(str(Path(__file__).with_name("campaign-group.py")))["stored"]
third_projection = runpy.run_path(str(Path(__file__).with_name("campaign-growth.py")))["third_projection"]
_DICE = {"WARLOCK": 8, "FIGHTER": 10}
_FIELDS = {"level", "mode", "die", "modifier", "fixedGain", "evidence", "face", "gain"}


def _require(condition, code):
    if not condition:
        raise RuntimeError(code)


def _own(view):
    _require(view.get("phase") == "PLAY", "GROWTH_REQUIRES_REVEALED_PLAY")
    seat = view.get("seat")
    heroes = (view.get("company") or {}).get("heroes", [])
    own = [hero for hero in heroes if hero.get("seat") == seat]
    _require(len(own) == 1, "GROWTH_ACTIVE_HERO_REQUIRED")
    hero = own[0]
    _require(hero.get("basis") in _DICE, "GROWTH_UNSUPPORTED_CLASS")
    _require(isinstance(view.get("sheet"), dict) and isinstance(view.get("runtime"), dict),
             "GROWTH_ACTIVE_SHEET_REQUIRED")
    _require("actors" not in view and "sheets" not in view, "GROWTH_PRIVATE_PROJECTION_LEAK")
    return seat, hero


def _growth(view, hero):
    growth = view.get("growth")
    _require(isinstance(growth, dict), "GROWTH_INVALID_PROJECTION")
    fields = _FIELDS | ({"rollGains"} if "rollGains" in growth else set())
    if growth.get("mode") == "EARNED" and "third" in growth:
        fields |= {"third"}
    _require(set(growth) == fields, "GROWTH_INVALID_PROJECTION")
    mode = growth["mode"]
    _require(mode in ("WAIT", "LOCKED", "REVIEW", "CHOOSE", "EARNED"), "GROWTH_UNKNOWN_MODE")
    _require(type(growth["level"]) is int and growth["level"] == (2 if mode == "EARNED" else 1),
             "GROWTH_UNSUPPORTED_LEVEL")
    _require(type(growth["die"]) is int and growth["die"] == _DICE[hero["basis"]], "GROWTH_WRONG_DIE")
    modifier = growth["modifier"]
    _require(type(modifier) is int and -5 <= modifier <= 5, "GROWTH_INVALID_MODIFIER")
    constitution = view["sheet"].get("constitution")
    _require(type(constitution) is int and modifier == (constitution - 10) // 2, "GROWTH_WRONG_MODIFIER")
    bonus = int(hero.get("species") == "DWARF")
    fixed = max(1, growth["die"] // 2 + 1 + modifier) + bonus
    _require(type(growth["fixedGain"]) is int and growth["fixedGain"] == fixed, "GROWTH_WRONG_FIXED_GAIN")
    if "rollGains" in growth:
        expected = [max(1, face + modifier) + bonus for face in range(1, growth["die"] + 1)]
        values = growth["rollGains"]
        _require(type(values) is list and all(type(gain) is int for gain in values) and values == expected,
                 "GROWTH_WRONG_ROLL_GAINS")
    if "third" in growth:
        # The shared verifier uses assert: an optimized interpreter must fail
        # explicitly rather than silently accept a malformed third projection.
        _require(__debug__, "GROWTH_THIRD_VALIDATOR_REQUIRES_ASSERTIONS")
        try:
            third_projection(growth["third"], hero["basis"], modifier=modifier, bonus=bonus)
        except (AssertionError, KeyError, TypeError, IndexError) as error:
            raise RuntimeError("GROWTH_INVALID_THIRD_PROJECTION") from error
        _require(growth["third"]["mode"] != "EARNED", "GROWTH_UNSUPPORTED_LEVEL")
    evidence = growth["evidence"]
    _require(evidence is None or type(evidence) is str and bool(evidence.strip()), "GROWTH_INVALID_EVIDENCE")
    if mode in ("CHOOSE", "EARNED"):
        _require(evidence is not None, "GROWTH_EVIDENCE_REQUIRED")
    if mode in ("REVIEW", "WAIT"):
        _require(evidence is None, "GROWTH_UNEXPECTED_EVIDENCE")
    if mode != "EARNED":
        _require(growth["face"] is None and growth["gain"] is None, "GROWTH_UNEARNED_GAIN")
    else:
        _earned(growth, bonus)
    return copy.deepcopy(growth)


def _earned(growth, bonus):
    face, gain = growth["face"], growth["gain"]
    _require(face is None or type(face) is int and 1 <= face <= growth["die"], "GROWTH_INVALID_FACE")
    expected = growth["fixedGain"] if face is None else max(1, face + growth["modifier"]) + bonus
    _require(type(gain) is int and gain == expected, "GROWTH_INVALID_GAIN")


def _choice(table, choose, hero, growth):
    options = ["REVIEW", "PAUSE"] if growth["mode"] == "REVIEW" else ["FIXED", "ROLL", "PAUSE"]
    meaning = ("REVIEW — попросить живого ГМ оценить уже случившиеся публичные достижения. "
               "Уровень не гарантирован. PAUSE — отложить только вопрос роста.")
    if growth["mode"] == "CHOOSE":
        meaning = ("FIXED — принять показанный сервером фиксированный прирост своего героя. "
                   "ROLL — принять серверный бросок своей кости с показанным модификатором. "
                   "Раны и потраченные ресурсы сохраняются; боевой стиль остаётся прежним. "
                   "PAUSE — сохранить предложение до следующего личного решения, продолжая игру.")
    before = copy.deepcopy(table.view)
    selected = choose(dict(seat=before["seat"], basis=hero["basis"], growth=copy.deepcopy(growth),
                           options=options[:], decisionMeaning=meaning))
    _require(table.view == before, "GROWTH_CHANGED_DURING_CHOICE")
    _require(type(selected) is str and selected in options, "GROWTH_INVALID_CHOICE")
    return selected


def _unchanged(before, after):
    _require(after["minute"] == before["minute"], "GROWTH_CHANGED_TIME")
    for field in ("sheets", "story", "active"):
        _require(after["base"][field] == before["base"][field], "GROWTH_CHANGED_" + field.upper())


def _award(before, after, seat, hero, previous, earned, choice, runtime):
    _require(earned["mode"] == "EARNED" and earned["level"] == previous["level"] + 1,
             "GROWTH_AWARD_NOT_COMMITTED")
    _require(earned["evidence"] == previous["evidence"], "GROWTH_CHANGED_EVIDENCE")
    _require((earned["face"] is None) == (choice == "FIXED"), "GROWTH_WRONG_AWARD_METHOD")
    expected = copy.deepcopy(before["actors"])
    actor = expected[seat]
    for field in ("currentHp", "maxHp"):
        actor[field] += earned["gain"]
    actor["availableHitDice"].append(previous["die"])
    if hero["basis"] == "FIGHTER":
        # ClassResourceProgression grants exactly one new pool. No existing use is refreshed.
        actor["resources"].append(dict(pool="ACTION_SURGE", left=1, maximum=1))
    if hero["basis"] == "WARLOCK":
        _require(len(actor["slots"]) == 1 and actor["slots"][0]["circle"] == 1,
                 "GROWTH_INVALID_WARLOCK_SLOTS")
        actor["slots"][0].update(maximum=2, shortRestRecovery=2)
    _require(after["actors"] == expected, "GROWTH_CHANGED_OTHER_HERO_OR_RESOURCES")
    _runtime(after["actors"][seat], runtime)
    old = (before.get("growth") or {}).get("gains", {})
    gains = (after.get("growth") or {}).get("gains", {})
    _require(seat not in old and set(gains) == set(old) | {seat}, "GROWTH_WRONG_GAIN_OWNER")
    _require(all(gains[s] == gain for s, gain in old.items()), "GROWTH_CHANGED_OTHER_GAIN")
    _require(gains[seat] == dict(face=earned["face"], gain=earned["gain"]), "GROWTH_UNREQUESTED_GAIN_FIELDS")


def _runtime(actor, runtime):
    for field in ("currentHp", "maxHp", "availableHitDice", "slots", "tempHp", "concentration"):
        _require(runtime[field] == actor[field], "GROWTH_WRONG_PROJECTED_RUNTIME")
    # Fighter counters can be projected lazily. Every persisted spent pool must
    # nevertheless retain its exact remaining uses and maximum in the projection.
    for pool in actor["resources"]:
        matches = [p for p in runtime["resources"] if p["pool"] == pool["pool"]]
        _require(matches == [pool], "GROWTH_REFRESHED_PROJECTED_RESOURCES")


def _execute(table, decision, hero, growth, replay):
    seat, revision = table.view["seat"], table.view["revision"]
    original = copy.deepcopy(table.view)
    before = stored(table.folder)[1]
    _require(before["base"]["active"] == seat and seat in before["actors"], "GROWTH_WRONG_SAVED_OWNER")
    _require(before["actors"][seat]["currentHp"] > 0 and not before["actors"][seat]["death"]["dead"],
             "GROWTH_ACTOR_UNAVAILABLE")
    command = table.step("GROWTH", decision=decision)
    _require(command["verb"] == "GROWTH" and command["seat"] == seat and command["expected"] == revision
             and command["input"] == dict(decision=decision), "GROWTH_WRONG_COMMAND")
    _require(table.view["revision"] == revision + 1, "GROWTH_NO_REVISION_PROGRESS")
    new_seat, new_hero = _own(table.view)
    _require(new_seat == seat and new_hero == hero, "GROWTH_CHANGED_ACTOR")
    current = _growth(table.view, hero)
    after = stored(table.folder)
    _unchanged(before, after[1])
    _require(table.view["sheet"] == original["sheet"], "GROWTH_CHANGED_PROJECTED_SHEET")
    if decision == "REVIEW":
        _require(current["mode"] in ("WAIT", "REVIEW", "CHOOSE"), "GROWTH_INVALID_REVIEW_RESULT")
        _require(after[1]["actors"] == before["actors"], "GROWTH_REVIEW_CHANGED_RESOURCES")
        _require((after[1].get("growth") or {}).get("gains", {}) ==
                 (before.get("growth") or {}).get("gains", {}), "GROWTH_REVIEW_AWARDED_LEVEL")
        _require(table.view["runtime"] == original["runtime"] and table.view["stats"] == original["stats"],
                 "GROWTH_REVIEW_CHANGED_PROJECTION")
    else:
        _award(before, after[1], seat, hero, growth, current, decision, table.view["runtime"])
        stats = dict(original["stats"], hp=original["stats"]["hp"] + current["gain"])
        _require(table.view["stats"] == stats, "GROWTH_WRONG_LEVEL_STATS")
    projection = copy.deepcopy(table.view)
    replay(copy.deepcopy(command))
    _require(table.view == projection and stored(table.folder) == after, "GROWTH_REPLAY_CHANGED_STATE")
    return command, current


def _record(record, seat, growth, decision=None):
    record(seat=seat, growthDecision=decision, growthStatus=growth["mode"], growth=copy.deepcopy(growth),
           growthNarration=dict(status="NOT_REQUESTED", reason="GROWTH_CONTROL_ONLY"))


def review_growth(table, choose, record, replay):
    """Ask once per legal decision; never choose for a neighbour or retry a new operation."""
    if table.view.get("phase") != "PLAY" or table.view.get("growth") is None:
        record(seat=table.view.get("seat"), growthStatus="UNAVAILABLE")
        return None
    seat, hero = _own(table.view)
    growth = _growth(table.view, hero)
    if growth["mode"] in ("WAIT", "LOCKED", "EARNED"):
        _record(record, seat, growth)
        return None
    command = None
    decision = _choice(table, choose, hero, growth)
    if decision == "PAUSE":
        _record(record, seat, growth, decision)
        return None
    command, growth = _execute(table, decision, hero, growth, replay)
    _record(record, seat, growth, decision)
    if decision != "REVIEW" or growth["mode"] != "CHOOSE":
        return command
    decision = _choice(table, choose, hero, growth)
    if decision == "PAUSE":
        _record(record, seat, growth, decision)
        return command
    command, growth = _execute(table, decision, hero, growth, replay)
    _record(record, seat, growth, decision)
    return command
