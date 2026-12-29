#!/usr/bin/env python3
"""python3 -B campaign-fifth-level.py DIST NEW_OUTPUT.

Twelve classes across 1-4 seats earn four distinct public milestones to reach L5.
Real packaged JVM, independent HP/slot/resource oracles, strict inputs, handoff,
receipt retries after process restart, exact SQLite event replay and two evenings.
Provider and controllers are SCRIPTED; not live AI, browser, phone or human acceptance.
NEW_OUTPUT must not exist. Every save, log and evidence file is retained.
"""
import copy
import hashlib
import os
import runpy
import sys
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

four = runpy.run_path(str(Path(__file__).with_name("campaign-fourth-level.py")))
boundary, growth = four["boundary"], four["growth"]
write, stored = four["write"], four["stored"]
FIELDS = {"mode", "evidence", "face", "gain", "fixedGain", "rollGains", "proficiency"}


def fifth(p, mode):
    g = p.view["growth"]
    assert g["level"] in (4, 5) and g["mode"] == "EARNED", g
    assert g["fourth"]["mode"] == "EARNED", g
    value = g.get("fifth")
    assert type(value) is dict and set(value) == FIELDS, value
    assert value["mode"] == mode and type(value["proficiency"]) is int and value["proficiency"] == 3, value
    assert (type(value["evidence"]) is str and bool(value["evidence"])) if mode in ("CHOOSE", "EARNED") else value["evidence"] is None
    basis = p.classes[p.view["seat"]]
    die = growth["DICE"][basis]
    modifier = (p.view["sheet"]["constitution"] - 10) // 2
    resilience = 1 if basis == "SORCERER" else 0
    assert type(value["fixedGain"]) is int and value["fixedGain"] == max(1, die // 2 + 1 + modifier) + resilience, value
    assert type(value["rollGains"]) is list and all(type(n) is int for n in value["rollGains"]), value
    assert value["rollGains"] == [max(1, face + modifier) + resilience for face in range(1, die + 1)], value
    if mode == "EARNED":
        assert g["level"] == 5, g
        face = value["face"]
        assert face is None or type(face) is int and 1 <= face <= die, value
        assert type(value["gain"]) is int and value["gain"] == (
            value["fixedGain"] if face is None else value["rollGains"][face - 1]), value
    else:
        assert g["level"] == 4 and value["face"] is None and value["gain"] is None, value
    return copy.deepcopy(value)


def slots_at_five(basis, previous):
    """Independent SRD table; existing used slots stay spent, including moved pact slots."""
    if basis in ("BARD", "CLERIC", "DRUID", "SORCERER", "WIZARD"):
        levels = ((1, 4, 0), (2, 3, 0), (3, 2, 0))
    elif basis in ("PALADIN", "RANGER"):
        levels = ((1, 4, 0), (2, 2, 0))
    elif basis == "WARLOCK":
        levels = ((3, 2, 2),)
    else:
        levels = ()
    return [dict(circle=circle, maximum=maximum, shortRestRecovery=recovery,
                 used=previous[0]["used"] if basis == "WARLOCK" and previous else
                 next((slot["used"] for slot in previous if slot["circle"] == circle), 0))
            for circle, maximum, recovery in levels]


def resources_at_five(basis, previous):
    """Only actual L4->5 capacity growth is granted; this is not a recovery."""
    following = {"MONK": ("FOCUS", 5), "PALADIN": ("LAY_ON_HANDS", 25)}
    result = copy.deepcopy(previous)
    if basis in following:
        pool, maximum = following[basis]
        stock = next((s for s in result if s["pool"] == pool), None)
        if stock is None:
            result.append(dict(pool=pool, maximum=maximum, left=maximum))
        else:
            old_maximum = 4 if basis == "MONK" else 20
            assert stock["maximum"] == old_maximum, stock
            stock.update(maximum=maximum, left=stock["left"] + maximum - old_maximum)
    return result


def unchanged_prior(p, first, third, fourth):
    assert boundary["first_award"](p) == first
    assert p.view["growth"]["third"] == third and p.view["growth"]["fourth"] == fourth


def level_five(p, index, first, third, fourth):
    seat, basis = p.view["seat"], p.classes[p.view["seat"]]
    choice = fifth(p, "CHOOSE")
    unchanged_prior(p, first, third, fourth)
    assert choice["evidence"] not in {first["evidence"], third["evidence"], fourth["evidence"]}
    before = copy.deepcopy(stored(p.folder)[1])
    calls = list(p.model.calls)
    for payload in (dict(decision="REVIEW"), dict(decision="FIXED", gain=999),
                    dict(decision="ROLL", face=1), dict(decision="FIXED", evidence=choice["evidence"]),
                    dict(decision="FIXED", fixedGain=choice["fixedGain"]),
                    dict(decision="ROLL", rollGains=choice["rollGains"]),
                    dict(decision="FIXED", proficiency=3), dict(decision="FIXED", level=5),
                    dict(decision="ROLL", abilities=["CON", "CON"]),
                    dict(decision="FIXED", subclass=third["subclass"]),
                    dict(decision="FIXED", fightingStyle="DEFENSE"),
                    dict(decision="FIXED", die=growth["DICE"][basis]),
                    dict(decision="FIXED", modifier=3), dict(decision=None),
                    dict(decision="fixed"), dict(decision="EXPERTISE", skills=[])):
        p.reject("GROWTH", **payload)
    if len(p.classes) > 1:
        p.reject("GROWTH", seat=next(s for s in p.classes if s != seat), decision="ROLL")
    stale = dict(p.command("GROWTH", decision="ROLL"), expected=p.view["revision"] - 1)
    p.call(stale, 409)
    assert stored(p.folder)[1] == before and p.model.calls == calls
    decision = "ROLL" if index % 2 else "FIXED"
    command = p.step("GROWTH", decision=decision)
    p.checkpoint(command)
    earned = fifth(p, "EARNED")
    assert earned["evidence"] == choice["evidence"]
    assert (earned["face"] is None) == (decision == "FIXED")
    unchanged_prior(p, first, third, fourth)
    after = stored(p.folder)[1]
    actors = copy.deepcopy(before["actors"])
    actor = actors[seat]
    actor.update(currentHp=actor["currentHp"] + earned["gain"], maxHp=actor["maxHp"] + earned["gain"],
                 availableHitDice=actor["availableHitDice"] + [growth["DICE"][basis]],
                 slots=slots_at_five(basis, actor["slots"]), resources=resources_at_five(basis, actor["resources"]))
    assert after["actors"] == actors, (basis, after["actors"], actors)
    gains = copy.deepcopy(after["growth"]["gains"])
    assert gains[seat].pop("fifth") == {key: earned[key] for key in ("face", "gain")}
    assert gains == before["growth"]["gains"], "L5 rewrote an earlier award"
    assert after["base"]["sheets"] == before["base"]["sheets"], "Original sheet input is immutable"
    assert after["minute"] == before["minute"] and p.model.calls == calls
    assert p.view["stats"]["hp"] == actors[seat]["maxHp"]
    assert p.view["stats"]["proficiency"] == 3
    p.checkpoint()
    assert stored(p.folder)[1] == after
    for attempt in ("REVIEW", "FIXED", "ROLL"):
        p.reject("GROWTH", decision=attempt)
    p.call(dict(command, operation="f" + command["operation"][1:]), 409)
    p.resume()
    return dict(seat=seat, basis=basis, decision=decision, face=earned["face"], gain=earned["gain"],
                evidence=earned["evidence"], proficiency=earned["proficiency"], revision=command["expected"] + 1)


def advance(p, first, third, fourth_awards):
    fourth = {}
    for seat in p.classes:
        boundary["handoff"](p, seat)
        fifth(p, "WAIT")
        fourth[seat] = copy.deepcopy(p.view["growth"]["fourth"])
        receipt = next(award for award in fourth_awards if award["seat"] == seat)
        assert fourth[seat]["evidence"] == receipt["evidence"]
        unchanged_prior(p, first[seat], third[seat], fourth[seat])
    # Deliberately late shared milestone: every hero is already L4 and has paused.
    # No earlier award can justify this review a second time.
    growth["scene"](p, "После четвёртого уровня помогаю жителям устроить новый независимый ночной дозор.")
    fifth(p, "REVIEW")
    for payload in (dict(decision="REVIEW", gain=999), dict(decision="REVIEW", level=5),
                    dict(decision="REVIEW", abilities=["CON", "CON"]),
                    dict(decision="REVIEW", subclass=third[p.view["seat"]]["subclass"])):
        p.reject("GROWTH", **payload)
    before = growth["state"](p)
    calls = len(p.model.calls)
    command = p.step("GROWTH", decision="REVIEW")
    p.checkpoint(command)
    assert growth["state"](p) == before
    assert p.model.calls[calls:] == ["ADVANCEMENT"] and p.model.reviews == 4
    awards = []
    for index, seat in enumerate(p.classes):
        boundary["handoff"](p, seat)
        awards.append(level_five(p, index, first[seat], third[seat], fourth[seat]))
    assert p.model.reviews == 4 and len(p.model.reviewed) == 4
    for seat in p.classes:
        boundary["handoff"](p, seat)
        fifth(p, "EARNED")
        unchanged_prior(p, first[seat], third[seat], fourth[seat])
    return awards


def measure(home, folder, env, model, classes, *, post_level=None, selected_spells=None):
    """Reuse the full L1->5 proof, then optionally exercise real L5 actions before the next evening."""
    def advance_then_play(p, first, third, fourth_awards):
        awards = advance(p, first, third, fourth_awards)
        if post_level is not None:
            post_level(p)
        return awards
    return four["measure"](home, folder, env, model, classes, advance=advance_then_play, selected_spells=selected_spells)


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__ + "Assertions must be enabled.")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", target=5, provider="SCRIPTED", controller="SCRIPTED", tables=[],
                  humanAcceptance=False, distribution=str(home), jars={
                      p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), boundary["Provider"]) as model:
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-fifth-level", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            for number, classes in enumerate(growth["TABLES"], 1):
                report["tables"].append(measure(home, root / f"table-{number}", env, model, classes))
                write(root / "proof.json", report)
            assert len({c for row in report["tables"] for c in row["classes"]}) == 12
            assert {row["seats"] for row in report["tables"]} == {1, 2, 3, 4}
            assert sum(len(row["fifthAwards"]) for row in report["tables"]) == 12
            assert sum(len(row["unearnedAttempts"]) for row in report["tables"]) == 36
            report.update(status="PASS", reached=5)
            print("12 classes reached L5 across 1-4 seats after four distinct milestones; strict inputs, exact receipts, replay and two evenings verified.")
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
