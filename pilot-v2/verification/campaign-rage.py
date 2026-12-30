#!/usr/bin/env python3
"""SCRIPTED proof: campaign-rage.py DIST NEW_OUTPUT [--en].

Actual packaged --campaign JVM commands, real initiative, Barbarian L1/L2 and a
two-seat party. Retains every synthetic save, request and response. SQLite reads
are read-only; no SQL edits, forced RNG, deletion, Gradle or engine replacements.
JAVA_HOME selects JDK21. No live AI, browser, phone or human acceptance.
"""
import argparse
import copy
import hashlib
import io
import json
import runpy
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

s = runpy.run_path(str(Path(__file__).with_name("surge-support.py")))
growth, stored, write = (s[k] for k in ("growth", "stored", "write"))
long_rest = runpy.run_path(str(Path(__file__).with_name("campaign-long-rest.py")))


class Provider(s["Provider"]):
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(raw)
        schema = request["response_format"]["json_schema"]
        if schema["name"] != "ACTIVITY":
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        self.server.calls.append("ACTIVITY")
        try:
            context = json.loads(request["messages"][1]["content"])
            kind = {self.server.duel_words: "DUEL",
                    self.server.text["rest"]: "SHORT", self.server.long_words: "LONG"}.get(context["current"], "NONE")
            if kind == "DUEL":
                offered = [key for key in ("DUEL", "DUEL_OPENING") if key in context["activities"]]
                assert len(offered) == 1, "Expected one offered duel activity for the named fixture resident"
                kind = offered[0]
            assert kind == "NONE" or kind in context["activities"], (kind, context["activities"])
            answer = dict(kind=kind, reply="")
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            self.send_response(500)
            body = b"Scripted Rage activity failed; see proof.json"
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def state(p):
    return stored(p.folder)[1]


def rage(p, left, active):
    value = p.view.get("rage")
    assert value is not None, "Missing personal view.rage for a prepared Barbarian"
    assert value["left"] == left and value["maximum"] == 2 and value["active"] is active, value
    assert value["damageBonus"] == 2 and "throughNextTurn" in value, value
    return copy.deepcopy(value)


def pool(actor, name):
    return next(row["left"] for row in actor["resources"] if row["pool"] == name)


def own_turn(p, advance=False):
    if advance:
        p.step("BATTLE", order="END_TURN")
    for _ in range(16):
        p.reveal()
        battle = p.view["battle"]
        assert not battle["ended"] and not battle["reaction"]
        if battle["next"] == "p1":
            return
        if battle["next"] == "npc":
            p.step("NPC_STEP")
        else:
            assert p.view["seat"] == "p2" and p.view.get("rage") is None, "Fighter received another hero's Rage"
            p.step("BATTLE", order="END_TURN")
    raise AssertionError("Barbarian turn did not return after sixteen legal decisions")


def prepare(home, folder, env, model, level, group):
    model.group, model.public, model.review_windows, model.reviews = group, [], [], 0
    model.outcome = None
    classes = ("BARBARIAN", "FIGHTER") if group else ("BARBARIAN",)
    names = model.text["names"][:1] + (("Орен" if model.locale == "RU" else "Oren"),)
    p = growth["setup"](home, folder, env, model, classes, names=names, premise=model.text["premise"])
    if level == 2:
        for i, (words, reply, development) in enumerate(model.text["scenes"]):
            model.outcome = reply, development
            growth["scene"](p, words)
            if i == 0:
                p.step("GROWTH", decision="REVIEW")
        p.step("GROWTH", decision="REVIEW")
        growth["choose"](p, 0)
    p.say(model.duel_words)
    inputs = dict(speed=30, opponents=["resident:opening"]) if group else dict(speed=30)
    p.step("CONFIRM", **inputs)
    if group:
        p.reveal()
        assert p.view["seat"] == "p2" and p.view["battle"] is None
        p.step("CONFIRM", join=True, speed=30)
    own_turn(p)
    p.checkpoint()
    write(folder / "ready.json", dict(level=level, group=group, response=p.response,
                                      provider="SCRIPTED", playerController="SCRIPTED"))
    return p


def order(p, name, left):
    before, calls = copy.deepcopy(state(p)), list(p.model.calls)
    rage(p, left, name != "RAGE")
    assert name in p.view["battle"]["legal"], "Missing explicit order " + name
    for extra in (dict(target="p2"), dict(dice=[]), dict(use=True)):
        p.reject("BATTLE", order=name, **extra)
    p.reject("BATTLE", seat="p2", order=name)
    p.call(dict(p.command("BATTLE", order=name), expected=p.view["revision"] - 1), 409)
    command = p.step("BATTLE", order=name)
    after = state(p)
    projected = rage(p, left - (name == "RAGE"), True)
    for seat, actor in before["actors"].items():
        new = after["actors"][seat]
        if seat != "p1":
            assert new == actor, "Rage changed another hero"
            continue
        assert pool(actor, "BONUS_ACTION") == 1 and pool(new, "BONUS_ACTION") == 0
        assert pool(actor, "ACTION") == pool(new, "ACTION") and pool(actor, "REACTION") == pool(new, "REACTION")
        for key in ("currentHp", "maxHp", "tempHp", "death", "slots", "availableHitDice", "concentration"):
            assert actor[key] == new[key], (name, key)
    encounter = "party" if p.model.group else "battle"
    decisions = after[encounter]["decisions"][len(before[encounter]["decisions"]):]
    assert len(decisions) == 1 and decisions[0].get("key", decisions[0].get("order")) == name
    assert decisions[0]["rolls"] == [] and after["minute"] == before["minute"]
    assert after["residents"] == before["residents"] and p.model.calls == calls
    p.checkpoint(command)
    assert rage(p, left - (name == "RAGE"), True) == projected
    p.call(dict(command, input=dict(order="END_TURN")), 409)
    p.resume(command)
    p.reject("BATTLE", order="RAGE")
    p.reject("BATTLE", order="EXTEND_RAGE")
    assert p.model.calls == calls
    return projected


def finish_and_rest(p):
    p.model.finish = True
    try:
        for _ in range(16):
            p.reveal()
            if p.view["battle"]["ended"]:
                break
            p.step("NPC_STEP") if p.view["battle"]["next"] == "npc" else p.step("BATTLE", order="END_TURN")
        assert p.view["battle"]["ended"] and p.view["battle"]["outcome"] == "TRUCE"
    finally:
        p.model.finish = False
    p.seat("p1")
    rage(p, 0, False)
    minute = p.view["minute"]
    p.say(p.model.text["rest"])
    p.step("CONFIRM")
    assert p.view["minute"] == minute + 60
    rage(p, 1, False)
    p.checkpoint(p.step("REST_FINISH"))
    p.say(p.model.long_words)
    p.step("CONFIRM")
    rage(p, 1, False)
    long_rest["complete_long"](p)
    rage(p, 2, False)


def verify(p):
    rage(p, 2, False)
    p.reject("BATTLE", order="EXTEND_RAGE")
    initial = order(p, "RAGE", 2)
    assert initial["throughNextTurn"] is True
    own_turn(p, True)
    assert rage(p, 1, True)["throughNextTurn"] is False
    clock = state(p)["actors"]["p1"]["rageClock"]
    extended = order(p, "EXTEND_RAGE", 1)
    assert extended["throughNextTurn"] is True and extended["lastOrder"] == "EXTEND_RAGE"
    assert state(p)["actors"]["p1"]["rageClock"] == dict(clock, expires=clock["expires"] + 1)
    own_turn(p, True)
    rage(p, 1, True)
    p.step("BATTLE", order="DODGE")
    own_turn(p, True)
    rage(p, 1, False)
    order(p, "RAGE", 1)
    own_turn(p, True)
    rage(p, 0, True)
    own_turn(p, True)
    rage(p, 0, False)
    p.reject("BATTLE", order="RAGE")
    finish_and_rest(p)
    rows, snapshot = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events
    assert len({r[3] for r in rows}) == len(rows), "Receipt duplicated an accepted operation"
    return dict(events=len(rows), restRecoversOneThenAll=True, realInitiative=True,
                freshJvmExactReplay=True, bonusActionCost=True, extensionAndExpiry=True,
                handoffPrivacy=p.model.group, initial=initial, extended=extended)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda v: Path(v).resolve())
    parser.add_argument("new_output", type=lambda v: Path(v).resolve())
    parser.add_argument("--en", action="store_true")
    parser.add_argument("--case", choices=("solo-l1", "solo-l2", "party-l1"), help="Run one retained case")
    args = parser.parse_args()
    assert __debug__, "Assertions must be enabled"
    root, home, locale = args.new_output, args.dist, "EN" if args.en else "RU"
    assert all((home / path).is_file() for path in ("bin/server-app", "data/catalog-v2.sqlite"))
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", locale=locale, provider="SCRIPTED", playerController="SCRIPTED", distribution=str(home),
                  scope="PACKAGED_JVM_CLI_SQLITE", limitation="No live AI, browser, physical phone or human acceptance; no RNG instrumentation",
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))}, cases={})
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.locale, model.calls, model.failures = locale, [], []
        model.text, model.duel_words = s["campaign_text"](locale)
        model.long_words = "Сплю восемь часов в безопасном дворе." if locale == "RU" else "I sleep eight hours in the safe yard."
        model.resting, model.checking, model.dueling, model.finish = False, False, False, False
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = s["support"]["environment"](model.server_port)
        env.pop("TABLE_BOTS_STREAM", None)
        env["AETHERION_AI_MODEL"] = "scripted-rage"
        for label, level, group in (("solo-l1", 1, False), ("solo-l2", 2, False), ("party-l1", 1, True)):
            if args.case and args.case != label:
                continue
            try:
                p = prepare(home, root / label, env, model, level, group)
                report["cases"][label] = dict(status="PASS", **verify(p))
            except Exception as error:
                report["cases"][label] = dict(status="FAIL", error=type(error).__name__ + ": " + str(error))
                (root / (label + "-failure.txt")).write_text(traceback.format_exc(), encoding="utf-8")
            finally:
                if hasattr(model, "active"):
                    write(model.active.folder / "views.json", model.active.views)
                    model.active.restart()
                report.update(modelCalls=model.calls, providerFailures=model.failures)
                write(root / "proof.json", report)
        model.shutdown()
    report["status"] = "PASS" if not model.failures and all(c["status"] == "PASS" for c in report["cases"].values()) else "FAIL"
    write(root / "proof.json", report)
    print(json.dumps(report, ensure_ascii=False), flush=True)
    raise SystemExit(0 if report["status"] == "PASS" else 1)


if __name__ == "__main__":
    main()
