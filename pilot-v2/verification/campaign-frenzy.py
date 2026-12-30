#!/usr/bin/env python3
"""SCRIPTED packaged proof: campaign-frenzy.py DIST NEW_OUTPUT [--en].

Earn Berserker L3 through two distinct public milestones, then join a two-hero,
two-resident encounter. Every command uses a fresh --campaign JVM. Observe real
STR Unarmed Strike/Reckless/Rage dice, exact operation retry and saved replay.
Retain every request, view and natural miss; never edit HP, saves or RNG.
No live AI, browser, physical phone or human acceptance. JAVA_HOME selects JDK21.
"""
import argparse
import copy
import hashlib
import io
import json
import logging
import runpy
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

rage = runpy.run_path(str(Path(__file__).with_name("campaign-rage.py")))
boundary = runpy.run_path(str(Path(__file__).with_name("campaign-level-boundary.py")))
s, growth, stored, write = (rage[key] for key in ("s", "growth", "stored", "write"))
LOG = logging.getLogger("campaign.frenzy")


class Provider(rage["Provider"]):
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        role = json.loads(raw)["response_format"]["json_schema"]["name"]
        self.rfile = io.BytesIO(raw)
        if role == "ADVANCEMENT":
            return boundary["Provider"].do_POST(self)
        return super().do_POST()


def state(p):
    return stored(p.folder)[1]


def no_bonus(p):
    assert "frenzyDice" not in p.view["battle"], "Stale Frenzy dice in a later public battle result"


def checked_order(p, key):
    assert key in p.view["battle"]["legal"], "Required explicit battle order unavailable: " + key
    before, calls = copy.deepcopy(state(p)), list(p.model.calls)
    command = p.step("BATTLE", order=key)
    after = copy.deepcopy(state(p))
    previous, current = before["party"]["decisions"], after["party"]["decisions"]
    assert current[:-1] == previous and len(current) == len(previous) + 1
    receipt = current[-1]
    assert receipt["key"] == key and receipt["owner"] == "p1"
    assert p.model.calls == calls, "Explicit combat order unexpectedly called AI"
    assert after["minute"] == before["minute"]
    ally = copy.deepcopy(before["actors"]["p2"])
    if key == "END_TURN" and p.view["seat"] == "p2":
        ally["movementLeft"] = 30.0
        for counter in ally["resources"]:
            if counter["pool"] in ("ACTION", "BONUS_ACTION", "REACTION"):
                counter["left"] = counter["maximum"]
    assert after["actors"]["p2"] == ally, "Unexpected ally change beyond its own turn refresh"
    for face in receipt["rolls"]:
        assert type(face["result"]) is int and 1 <= face["result"] <= face["sides"]
    public = copy.deepcopy(p.view)
    p.checkpoint(command)
    assert p.view == public and state(p) == after, "Fresh JVM retry changed dice or state"
    p.call(dict(command, input=dict(order="DODGE")), 409)
    p.call(dict(p.command("BATTLE", order=key), expected=command["expected"]), 409)
    p.resume(command)
    assert state(p) == after and p.model.calls == calls
    p.reveal()
    return dict(command=command, receipt=receipt, battle=copy.deepcopy(p.view["battle"]))


def prepare(home, folder, env, model):
    model.public, model.review_windows, model.reviewed = [], [], set()
    model.reviews, model.outcome = 0, None
    p = growth["setup"](home, folder, env, model, ("BARBARIAN", "FIGHTER"),
                        names=model.text["names"], premise=model.text["premise"])
    awards = []
    for index, (words, reply, development) in enumerate(model.text["scenes"]):
        model.outcome = reply, development
        growth["scene"](p, words)
        p.checkpoint(p.step("GROWTH", decision="REVIEW"))
        if index == 0:
            awards.append(boundary["level_two"](p, 0))
            first = boundary["first_award"](p)
        else:
            awards.append(boundary["level_three"](p, 0, first))
    earned = p.view["growth"]
    assert earned["level"] == 3 and earned["third"]["mode"] == "EARNED"
    assert earned["third"]["subclass"] == "BERSERKER" and model.reviews == 2
    assert len(model.reviewed) == 2 and state(p)["base"]["sheets"]["p1"]["strength"] == 10
    p.say(model.duel_words)
    p.step("CONFIRM", speed=30, opponents=["resident:opening", "resident:second"])
    p.reveal()
    assert p.view["seat"] == "p2" and p.view.get("battle") is None
    p.step("CONFIRM", join=True, speed=30)
    rage["own_turn"](p)
    assert {row["id"] for row in p.view["battle"]["members"]} == {
        "p1", "p2", "resident:opening", "resident:second"}
    assert p.view["rage"]["active"] is False and p.view["rage"]["maximum"] == 3
    checked_order(p, "RAGE")
    assert p.view["rage"]["active"] is True and p.view["rage"]["damageBonus"] == 2
    no_bonus(p)
    return p, awards


def strike(p, key, eligible):
    assert p.view["rage"]["active"] is True
    result = checked_order(p, key)
    battle, faces = result["battle"], result["receipt"]["rolls"]
    d20 = [face["result"] for face in faces if face["sides"] == 20]
    dice = [face["result"] for face in faces if face["sides"] == 6]
    assert len(d20) == (2 if eligible else 1) and len(faces) == len(d20) + len(dice)
    assert battle["dice"] == [face["result"] for face in faces]
    assert type(battle["hit"]) is bool
    expected = (4 if max(d20) == 20 else 2) if eligible and battle["hit"] else 0
    assert len(dice) == expected, "Frenzy must roll exactly 2d6, or 4d6 on a critical hit"
    if expected:
        assert type(battle.get("frenzyDice")) is int and battle["frenzyDice"] == expected
    else:
        no_bonus(p)
    # The fixture's STR 10 Unarmed Strike is fixed 1; active Rage adds fixed 2.
    assert battle["damage"] == (3 + sum(dice) if battle["hit"] else 0)
    result.update(hit=battle["hit"], frenzyDice=expected, critical=max(d20) == 20)
    LOG.info("operation=strike revision=%d hit=%s frenzy_dice=%d", p.view["revision"], battle["hit"], expected)
    return result


def verify(p, attempts):
    natural = []
    for number in range(1, attempts + 1):
        result = strike(p, "RECKLESS_STRIKE:resident:opening", True)
        natural.append(result)
        write(p.folder / "attempts.json", natural)
        if result["hit"]:
            break
        LOG.info("operation=trigger attempt=%d outcome=NATURAL_MISS", number)
        checked_order(p, "END_TURN")
        no_bonus(p)
        rage["own_turn"](p)
    else:
        LOG.warning("operation=trigger attempts=%d outcome=TRIGGER_ABSENT", attempts)
        return dict(status="TRIGGER_ABSENT", attempts=natural, observedHit=False)
    # The other original resident remains; no HP or damage is changed to retain combat.
    assert not p.view["battle"]["ended"]
    checked_order(p, "END_TURN")
    no_bonus(p)
    rage["own_turn"](p)
    no_bonus(p)
    plain = strike(p, "STRIKE:resident:second", False)
    checked_order(p, "END_TURN")
    no_bonus(p)
    rows, final = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events
    assert [row[2] for row in rows] == list(range(1, len(rows) + 1))
    assert len({row[3] for row in rows}) == len(rows), "Duplicate accepted operation"
    assert final["growth"]["gains"]["p1"]["third"]["subclass"] == "BERSERKER"
    return dict(status="PASS", attempts=natural, ordinaryNextTurn=plain, observedHit=True,
                criticalObserved=result["critical"], events=len(rows), nextCommandClearsBonus=True,
                newTurnRequiresNewDeclaration=True, exactReceiptRetry=True, freshJvmReload=True,
                staleAndConflictingRejected=True, hpAndRngUnmodified=True)


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda value: Path(value).resolve())
    parser.add_argument("new_output", type=lambda value: Path(value).resolve())
    parser.add_argument("--en", action="store_true")
    parser.add_argument("--attempts", type=int, default=8, help="Maximum natural Reckless strikes (1..32)")
    args = parser.parse_args()
    assert __debug__, "Run without -O"
    assert 1 <= args.attempts <= 32
    return args


def configure(model, locale):
    model.locale, model.calls, model.failures = locale, [], []
    model.text, model.duel_words = s["campaign_text"](locale)
    model.text["names"] = ("Тая", "Орен") if locale == "RU" else ("Taya", "Oren")
    model.text["architect"].update(secondRole="Плотник" if locale == "RU" else "Carpenter",
                                   secondPerson="Ян" if locale == "RU" else "Jan",
                                   secondNeed="Осмотреть ограду" if locale == "RU" else "Inspect the fence")
    model.long_words = "SCRIPTED_UNUSED_LONG_REST"
    model.group, model.resting, model.checking, model.dueling, model.finish = True, False, False, False, False


def initial_report(home, locale, attempts):
    return dict(status="IN_PROGRESS", locale=locale, scope="PACKAGED_JVM_CLI_SQLITE",
                  provider="SCRIPTED", playerController="SCRIPTED", distribution=str(home),
                  maximumNaturalAttempts=attempts, attackAbility="STR", level=3, subclass="BERSERKER",
                  limitation="No live AI, browser, phone, human acceptance or guaranteed critical branch",
                  jars={path.name: hashlib.sha256(path.read_bytes()).hexdigest()
                        for path in sorted((home / "lib").glob("*.jar"))})


def main():
    args = arguments()
    home, root, locale = args.dist, args.new_output, "EN" if args.en else "RU"
    assert all((home / path).is_file() for path in ("bin/server-app", "data/catalog-v2.sqlite"))
    root.mkdir(mode=0o700, exist_ok=False)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    report = initial_report(home, locale, args.attempts)
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        configure(model, locale)
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = s["support"]["environment"](model.server_port)
        env.pop("TABLE_BOTS_STREAM", None)
        env["AETHERION_AI_MODEL"] = "scripted-frenzy"
        try:
            p, report["awards"] = prepare(home, root / "campaign", env, model)
            LOG.info("operation=growth outcome=EARNED_BERSERKER level=3")
            report.update(verify(p, args.attempts))
        except Exception as error:
            report.update(status="FAIL", errorType=type(error).__name__)
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            LOG.error("operation=verification outcome=FAIL error_type=%s", type(error).__name__)
        finally:
            if hasattr(model, "active"):
                write(model.active.folder / "views.json", model.active.views)
                model.active.restart()
            report.update(modelCalls=model.calls, providerFailures=model.failures)
            if model.failures:
                report["status"] = "FAIL"
            write(root / "proof.json", report)
            model.shutdown()
    LOG.info("operation=verification outcome=%s", report["status"])
    print(json.dumps(report, ensure_ascii=False), flush=True)
    raise SystemExit(0 if report["status"] == "PASS" else 2 if report["status"] == "TRIGGER_ABSENT" else 1)


if __name__ == "__main__":
    main()
