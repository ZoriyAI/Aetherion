#!/usr/bin/env python3
"""ADR-0133: python3 -B campaign-fourth-level.py DIST NEW_OUTPUT.

Twelve classes, 1-4 seats, distinct public milestones, personal ASI choices,
real packaged CLI restarts/retries, exact event replay and read-only SQLite.
All actors/provider are SCRIPTED. No live AI, browser, phone or human acceptance.
NEW_OUTPUT must not exist. All synthetic saves and evidence are retained.
"""
import copy
import hashlib
import json
import os
import runpy
import sys
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

boundary = runpy.run_path(str(Path(__file__).with_name("campaign-level-boundary.py")))
growth = boundary["growth"]
write, stored = growth["write"], growth["stored"]
ABILITIES = ("STR", "DEX", "CON", "INT", "WIS", "CHA")
SCORES = dict(zip(ABILITIES, (10, 14, 14, 10, 12, 8)))


def fourth(p, mode):
    g = p.view["growth"]
    assert g["level"] in (3, 4, 5) and g["mode"] == "EARNED", g
    value = g.get("fourth")
    assert type(value) is dict and set(value) == {"mode", "evidence", "options", "gain", "face"}, value
    assert value["mode"] == mode, value
    assert (type(value["evidence"]) is str and bool(value["evidence"])) if mode in ("CHOOSE", "EARNED") else value["evidence"] is None
    assert type(value["options"]) is list, value
    pairs = []
    basis = p.classes[p.view["seat"]]
    die = growth["DICE"][basis]
    for option in value["options"]:
        assert set(option) == {"abilities", "scoresBefore", "scoresAfter", "fixedGain", "rollGains", "armorClass"}, option
        pair = option["abilities"]
        assert type(pair) is list and len(pair) == 2 and all(a in ABILITIES for a in pair), option
        assert ABILITIES.index(pair[0]) <= ABILITIES.index(pair[1]), option
        assert option["scoresBefore"] == [SCORES[a] for a in pair], option
        after = [SCORES[a] + pair.count(a) for a in pair]
        assert option["scoresAfter"] == after and max(after) <= 20, option
        modifier = (SCORES["CON"] + pair.count("CON")) // 2 - 5
        adjustment = (modifier - 2) * 4 + (1 if basis == "SORCERER" else 0)
        # Ordinary gain uses the old CON modifier, then all four levels are corrected.
        assert option["fixedGain"] == die // 2 + 3 + adjustment, option
        assert option["rollGains"] == [max(1, face + 2) + adjustment for face in range(1, die + 1)], option
        assert type(option["armorClass"]) is int and option["armorClass"] > 0, option
        pairs.append(pair)
    if mode == "EARNED":
        assert len(pairs) == 1 and g["level"] >= 4, value
        option = value["options"][0]
        face = value["face"]
        assert face is None or type(face) is int and 1 <= face <= die, value
        assert value["gain"] == (option["fixedGain"] if face is None else option["rollGains"][face - 1]), value
    else:
        assert pairs == [[a, b] for i, a in enumerate(ABILITIES) for b in ABILITIES[i:]], pairs
        assert value["face"] is None and value["gain"] is None, value
    return copy.deepcopy(value)


def level_four(p, index, first, third):
    seat, basis = p.view["seat"], p.classes[p.view["seat"]]
    choice = fourth(p, "CHOOSE")
    assert boundary["first_award"](p) == first and p.view["growth"]["third"] == third
    assert choice["evidence"] not in (first["evidence"], third["evidence"])
    before = copy.deepcopy(stored(p.folder)[1])
    calls = list(p.model.calls)
    pair = (["CON", "CON"], ["DEX", "CON"], ["DEX", "DEX"])[index % 3]
    option = next(o for o in choice["options"] if o["abilities"] == pair)
    for payload in (dict(decision="FIXED"), dict(decision="ROLL", abilities=["CON"]),
                    dict(decision="ROLL", abilities=["CON", "DEX"]),
                    dict(decision="ROLL", abilities=["CON", "CON", "CON"]),
                    dict(decision="ROLL", abilities=["LUCK", "CON"]),
                    dict(decision="FIXED", abilities=pair, gain=999),
                    dict(decision="FIXED", abilities=pair, subclass=third["subclass"]),
                    dict(decision="FIXED", abilities=pair, level=5)):
        p.reject("GROWTH", **payload)
    if len(p.classes) > 1:
        p.reject("GROWTH", seat=next(s for s in p.classes if s != seat), decision="ROLL", abilities=pair)
    stale = dict(p.command("GROWTH", decision="ROLL", abilities=pair), expected=p.view["revision"] - 1)
    p.call(stale, 409)
    assert stored(p.folder)[1] == before and p.model.calls == calls
    decision = "ROLL" if index % 2 else "FIXED"
    command = p.step("GROWTH", decision=decision, abilities=pair)
    p.checkpoint(command)
    earned = fourth(p, "EARNED")
    assert earned["options"] == [option] and earned["evidence"] == choice["evidence"]
    assert (earned["face"] is None) == (decision == "FIXED")
    assert boundary["first_award"](p) == first and p.view["growth"]["third"] == third
    after = stored(p.folder)[1]
    expected = copy.deepcopy(before["actors"])
    old = expected[seat]
    old.update(armorClass=option["armorClass"], currentHp=old["currentHp"] + earned["gain"], maxHp=old["maxHp"] + earned["gain"],
               availableHitDice=old["availableHitDice"] + [growth["DICE"][basis]])
    # Check the increases independently of the server and retain the amount already spent.
    if basis in ("BARD", "CLERIC", "DRUID", "SORCERER", "WIZARD"):
        for slot in old["slots"]:
            if slot["circle"] == 2:
                slot["maximum"] = 3
    scales = {"MONK": ("FOCUS", 4, 1), "FIGHTER": ("SECOND_WIND", 3, 1), "PALADIN": ("LAY_ON_HANDS", 20, 5)}
    if basis in scales:
        pool, limit, increase = scales[basis]
        for stock in old["resources"]:
            if stock["pool"] == pool:
                stock.update(maximum=limit, left=stock["left"] + increase)
        if not any(s["pool"] == pool for s in old["resources"]):
            old["resources"].append(dict(pool=pool, left=limit, maximum=limit))
    assert after["actors"] == expected, (basis, after["actors"], expected)
    gains = copy.deepcopy(after["growth"]["gains"])
    assert gains[seat].pop("fourth") == dict(abilities=pair, face=earned["face"], gain=earned["gain"])
    assert gains == before["growth"]["gains"]
    assert after["minute"] == before["minute"] and p.model.calls == calls
    assert p.view["stats"]["hp"] == expected[seat]["maxHp"]
    assert p.view["stats"]["ac"] == option["armorClass"]
    for ability, key in zip(ABILITIES, ("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")):
        assert p.view["sheet"][key] == SCORES[ability] + pair.count(ability), (basis, key)
    # Sheet changes survive a fresh process and all other heroes remain identical.
    saved = copy.deepcopy(after["base"]["sheets"])
    assert saved[seat] == before["base"]["sheets"][seat], "Original sheet input must stay immutable"
    assert all(saved[s] == before["base"]["sheets"][s] for s in saved if s != seat)
    p.checkpoint()
    assert stored(p.folder)[1]["base"]["sheets"] == saved
    fourth(p, "EARNED")
    p.reject("GROWTH", decision=decision, abilities=pair)
    p.call(dict(command, operation="f" + command["operation"][1:]), 409)
    p.resume()
    return dict(seat=seat, basis=basis, abilities=pair, face=earned["face"], gain=earned["gain"],
                evidence=earned["evidence"], revision=command["expected"] + 1)


def measure(home, folder, env, model, classes, *, advance=None, selected_spells=None):
    model.calls, model.public, model.review_windows = [], [], []
    model.reviews, model.resting, model.failures, model.reviewed = 0, False, [], set()
    p = growth["setup"](home, folder, env, model, classes, selected_spells=selected_spells)
    awards, thirds, fourths, first, third_saved, attempts = [], [], [], {}, {}, []
    try:
        growth["scene"](p)
        p.checkpoint(p.step("GROWTH", decision="REVIEW"))
        awards.append(boundary["level_two"](p, 0))
        first["p1"] = boundary["first_award"](p)
        growth["scene"](p, "После первого роста открываю другой проход с согласия жителей.")
        p.checkpoint(p.step("GROWTH", decision="REVIEW"))
        thirds.append(boundary["level_three"](p, 1, first["p1"]))
        third_saved["p1"] = copy.deepcopy(p.view["growth"]["third"])
        fourth(p, "WAIT")
        # Consume a real hit die before L4; advancement must append only its new die.
        model.resting = True
        p.say("Отдыхаю час и трачу одну кость восстановления перед следующим путём.")
        model.resting = False
        p.step("CONFIRM")
        spent_before = copy.deepcopy(p.view["runtime"])
        p.checkpoint(p.step("REST_SPEND"))
        assert p.view["runtime"]["availableHitDice"] == spent_before["availableHitDice"][1:]
        p.resume(p.step("REST_FINISH"))
        fourth(p, "WAIT")
        p.reject("GROWTH", decision="REVIEW")
        growth["scene"](p, "После третьего уровня договариваюсь с жителями об отдельном безопасном укрытии.")
        fourth(p, "REVIEW")
        before = growth["state"](p)
        p.checkpoint(p.step("GROWTH", decision="REVIEW"))
        assert growth["state"](p) == before and model.reviews == 3
        fourths.append(level_four(p, 0, first["p1"], third_saved["p1"]))
        for index, seat in enumerate(list(p.classes)[1:], 1):
            boundary["handoff"](p, seat)
            awards.append(boundary["level_two"](p, index))
            first[seat] = boundary["first_award"](p)
            thirds.append(boundary["level_three"](p, index + 1, first[seat]))
            third_saved[seat] = copy.deepcopy(p.view["growth"]["third"])
            fourths.append(level_four(p, index, first[seat], third_saved[seat]))
        assert model.reviews == 3 and len(model.reviewed) == 3
        # A legal pause on L4 is not a claim that the fifth level is unavailable.
        # No new public consequence exists after the shared L4 milestone yet.
        for seat, basis in p.classes.items():
            boundary["handoff"](p, seat)
            fourth(p, "EARNED")
            waiting = p.view["growth"].get("fifth")
            assert waiting is not None and waiting["mode"] == "WAIT", waiting
            for decision in ("REVIEW", "FIXED", "ROLL"):
                inputs = dict(decision=decision)
                p.reject("GROWTH", **inputs)
                attempts.append(dict(seat=seat, basis=basis, decision=decision, status=400))
        fifths = advance(p, first, third_saved, fourths) if advance else []
        before = copy.deepcopy(stored(folder)[1])
        p.resume(p.step("CONTINUE"))
        p.checkpoint()
        assert growth["state"](p) == (before["actors"], before["minute"], before["base"]["story"])
        assert stored(folder)[1]["base"]["sheets"] == before["base"]["sheets"]
        for seat in p.classes:
            boundary["handoff"](p, seat)
            fourth(p, "EARNED")
            assert boundary["first_award"](p) == first[seat] and p.view["growth"]["third"] == third_saved[seat]
            if fifths:
                receipt = next(award for award in fifths if award["seat"] == seat)
                final = p.view["growth"].get("fifth")
                assert p.view["growth"]["level"] == 5 and final is not None and final["mode"] == "EARNED"
                assert all(final[key] == receipt[key] for key in ("evidence", "face", "gain", "proficiency"))
        revisions = growth["history"](p, awards, thirds, fourths, fifths)
        with growth["database"](folder) as db:
            assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
            assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert not model.failures, model.failures
        result = dict(status="PASS", classes=classes, seats=len(classes), reached=5 if fifths else 4, pausedBeforeNewMilestone=not fifths,
                      firstAwards=awards, thirdAwards=thirds, fourthAwards=fourths, fifthAwards=fifths, unearnedAttempts=attempts, attempts=attempts,
                      events=revisions, reviews=model.review_windows, restarts=p.restarts, handoffs=p.handoffs,
                      independentlyCaughtUp=True, priorAwardsPreserved=True, exactReceiptRetries=True,
                      scoresRetainedAcrossEvenings=True, provider="SCRIPTED", controller="SCRIPTED",
                      scope="PACKAGED_JVM_STREAM_SQLITE", humanAcceptance=False,
                      spentHitDiceRetained=True, slotsAndResourcesChecked=True,
                      limitation="No browser, physical phone, live AI or human acceptance; this progression scenario does not spend spell slots or class resources")
        write(folder / "proof.json", result)
        return result
    finally:
        write(folder / "views.json", p.views)
        p.restart()


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__ + "Assertions must be enabled.")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", target=4, provider="SCRIPTED", controller="SCRIPTED", tables=[],
                  humanAcceptance=False, distribution=str(home), jars={
                      p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), boundary["Provider"]) as model:
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-fourth-level", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            for number, classes in enumerate(growth["TABLES"], 1):
                report["tables"].append(measure(home, root / f"table-{number}", env, model, classes))
                write(root / "proof.json", report)
            assert len({c for row in report["tables"] for c in row["classes"]}) == 12
            assert {row["seats"] for row in report["tables"]} == {1, 2, 3, 4}
            assert sum(len(row["attempts"]) for row in report["tables"]) == 36
            report.update(status="PASS", reached=4, pausedBeforeNewMilestone=True)
            print("12 classes reached L4 across 1-4 seats; 36 unearned fifth-level attempts rejected before a new milestone; legal L4 pause, replay and two evenings verified.")
        except Exception as error:
            report.update(status="FAIL", error=type(error).__name__ + ": " + str(error))
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            report["providerFailures"] = getattr(model, "failures", [])
            write(root / "proof.json", report)
            model.shutdown()


if __name__ == "__main__":
    main()
