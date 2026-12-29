#!/usr/bin/env python3
"""ADR-0094 SCRIPTED proof: campaign-lay-on-hands.py DIST NEW_OUTPUT [--en].

Fresh Paladin/Fighter campaign, actual random initiative and NPC attacks. Retains
campaign/campaign.sqlite before explicit healing for independent browser proof.
SQLite backups exercise payment/rejection/retry/restart and peaceful/rest use.
No SQL edits, forced dice, deletion, live AI, browser or human acceptance.
Python assertions must be enabled; JAVA_HOME selects the packaged JVM.
"""
import argparse
import copy
import hashlib
import json
import runpy
import threading
import traceback
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

s = runpy.run_path(str(Path(__file__).with_name("surge-support.py")))
long_rest = runpy.run_path(str(Path(__file__).with_name("campaign-long-rest.py")))
wind, growth, stored, write, database = (s[key] for key in ("wind", "growth", "stored", "write", "database"))
sneak = runpy.run_path(str(Path(__file__).with_name("campaign-sneak-attack.py")))


def text_for(locale):
    text = sneak["text_for"](locale)
    # One opponent permits an honest, independently recorded NPC truce later.
    text["architect"].update(secondPerson="", secondNeed="", secondRole="")
    if locale == "RU":
        text.update(discuss="Я не хочу сейчас использовать Возложение рук.",
                    reply="Рада слушает обсуждение.", development="Рада отложила осмотр ворот.",
                    short="Отдыхаю один час в безопасном дворе.", long="Сплю восемь часов в безопасном дворе.")
    else:
        text.update(discuss="I do not want to use Lay On Hands right now.",
                    reply="Rada listens to the discussion.", development="Rada postponed inspecting the gates.",
                    short="I rest for one hour in the safe yard.", long="I sleep for eight hours in the safe yard.")
    return text


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            schema = request["response_format"]["json_schema"]
            role = schema["name"]
            context = json.loads(request["messages"][1]["content"])
            self.server.calls.append(role)
            text = self.server.text
            if role == "ARCHITECT":
                answer = text["architect"]
            elif role == "ACTIVITY":
                words = context["current"]
                kind = {text["words"]: "DUEL", text["short"]: "SHORT", text["long"]: "LONG"}.get(words, "NONE")
                assert kind == "NONE" or kind in context["activities"], (kind, context["activities"])
                answer = dict(kind=kind, reply="")
            elif role == "GM":
                assert context["current"]["words"] == text["discuss"]
                answer = dict(kind="SCENE", reply=text["reply"], development=text["development"])
            else:
                assert role == "TACTIC" and context["battle"]["next"] == "npc"
                legal = context["battle"]["legal"]
                order = "TRUCE" if self.server.finish else ("STRIKE:p2" if "STRIKE:p2" in legal else "END_TURN")
                assert order in legal, (order, legal)
                answer = dict(order=order)
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema["schema"]["required"])
            assert all("enum" not in prop or answer[key] in prop["enum"] for key, prop in props.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted Lay On Hands provider failed; see proof.json"
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def state(p):
    return stored(p.folder)[1]


def resource(p, left):
    pools = [row for row in p.view["runtime"]["resources"] if row["pool"] == "LAY_ON_HANDS"]
    assert pools == [dict(pool="LAY_ON_HANDS", left=left, maximum=5)], pools


def offer(p, left, in_combat):
    resource(p, left)
    value = p.view.get("layOnHands")
    assert value is not None, "ADR-0094 missing explicit Lay On Hands choice"
    assert set(value) == {"left", "maximum", "inCombat", "targets"}, value
    assert (value["left"], value["maximum"], value["inCombat"]) == (left, 5, in_combat), value
    assert all(set(row) == {"id", "name"} and isinstance(row["name"], str) and row["name"] for row in value["targets"])
    names = dict(zip(("p1", "p2"), p.model.text["names"]))
    assert {row["id"]: row["name"] for row in value["targets"] if row["id"] in names} == names
    return value


def retain(p):
    write(p.folder / "views.json", p.views)
    p.restart()


def history(p):
    rows, snapshot = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events
    return wind["verify_deltas"](p.folder, rows, snapshot)


def discussion(p):
    before = copy.deepcopy(state(p))
    p.say(p.model.text["discuss"])
    assert state(p)["actors"] == before["actors"], "Free discussion spent resources or changed HP"
    assert p.view.get("handsResult") is None
    return dict(freeTextNoPayment=True)


def setup(home, folder, env, model):
    p = growth["setup"](home, folder, env, model, ("PALADIN", "FIGHTER"), names=model.text["names"], premise=model.text["premise"])
    discussion(p)
    p.say(model.text["words"])
    assert p.view["activity"]["group"]["primary"] == "resident:opening"
    p.step("CONFIRM", speed=30, opponents=["resident:opening"])
    p.reveal()
    assert p.view["seat"] == "p2" and p.view.get("battle") is None
    p.step("CONFIRM", join=True, speed=30)
    p.reveal()
    # Every miss advances normally. No dice port or saved state is changed.
    for _ in range(100):
        p.reveal()
        battle = p.view["battle"]
        assert not battle["reaction"] and not battle["ended"]
        ally = state(p)["actors"]["p2"]
        assert ally["currentHp"] > 0, "Ally fell before the Paladin's turn"
        if battle["next"] == "p1" and ally["currentHp"] < ally["maxHp"]:
            decisions = state(p)["party"]["decisions"]
            attacks = [row for row in decisions if row["key"] == "STRIKE:p2"]
            assert attacks and all(row["rolls"] for row in attacks)
            assert all(face["sides"] == 20 and type(face["result"]) is int and 1 <= face["result"] <= 20 for row in attacks for face in row["rolls"])
            return p, dict(actualNpcAttacks=attacks, allyMissingHp=ally["maxHp"] - ally["currentHp"])
        if battle["next"] == "npc":
            p.step("NPC_STEP")
        else:
            p.step("BATTLE", order="END_TURN")
    raise AssertionError("No genuine hit within 100 battle decisions; random faces were never replaced")


def reject_inputs(p):
    before, calls = stored(p.folder), list(p.model.calls)
    valid = dict(target="p2", points=1, cleanse=False)
    invalid = ({}, {"target": "p2", "points": 1}, {"target": "p2", "cleanse": False},
               dict(valid, points=0), dict(valid, points=-1), dict(valid, points=6), dict(valid, points=True),
               dict(valid, points=1.5), dict(valid, points="1"), dict(valid, cleanse="false"),
               dict(valid, cleanse=1), dict(valid, cleanse=True), dict(valid, target="unknown"),
               dict(valid, target=p.model.text["names"][1]), dict(valid, hp=999), dict(valid, resource="SECOND_WIND"))
    for fields in invalid:
        p.reject("LAY_ON_HANDS", **fields)
    p.reject("LAY_ON_HANDS", seat="p2", **valid)
    p.call(dict(p.command("LAY_ON_HANDS", **valid), expected=p.view["revision"] - 1), 409)
    assert stored(p.folder) == before and p.model.calls == calls


def normalized(actors):
    result = copy.deepcopy(actors)
    for actor in result.values():
        actor["resources"] = sorted(actor["resources"], key=lambda row: row["pool"])
    return result


def heal(p, target, left, combat):
    choice = offer(p, left, combat)
    name = next(row["name"] for row in choice["targets"] if row["id"] == target)
    before, calls = copy.deepcopy(state(p)), list(p.model.calls)
    command = p.step("LAY_ON_HANDS", target=target, points=1, cleanse=False)
    after = state(p)
    healed = min(1, before["actors"][target]["maxHp"] - before["actors"][target]["currentHp"])
    result = dict(target=name, healed=healed, spent=1, cleansed=False)
    assert p.view.get("handsResult") == result, p.view.get("handsResult")
    resource(p, left - 1)
    expected = normalized(before["actors"])
    expected[target]["currentHp"] += healed
    pools = expected["p1"]["resources"]
    counter = next((row for row in pools if row["pool"] == "LAY_ON_HANDS"), None)
    if counter is None:
        pools.append(dict(pool="LAY_ON_HANDS", left=left - 1, maximum=5))
    else:
        counter["left"] -= 1
    if combat:
        bonus = next(row for row in pools if row["pool"] == "BONUS_ACTION")
        assert bonus["left"] == 1
        bonus["left"] = 0
        added = after["party"]["decisions"][len(before["party"]["decisions"]):]
        assert len(added) == 1 and added[0]["key"] == "LAY_ON_HANDS" and added[0]["owner"] == "p1"
        assert added[0]["rolls"] == [] and added[0]["hands"] == dict(target=target, points=1, cleanse=False)
        assert p.view.get("layOnHands") is None, "Spent bonus action still offers Lay On Hands"
    assert normalized(after["actors"]) == normalized(expected), "Healing changed an unrelated actor field or spent the wrong pool"
    assert after["minute"] == before["minute"] and after["residents"] == before["residents"] and p.model.calls == calls
    assert after["base"]["story"] == before["base"]["story"]
    p.checkpoint(command)
    p.call(dict(command, input=dict(target="p1" if target == "p2" else "p2", points=1, cleanse=False)), 409)
    p.resume(command)
    p.checkpoint(p.step("CONTINUE"))
    assert p.view.get("handsResult") == result and p.model.calls == calls
    if combat:
        p.reject("LAY_ON_HANDS", target=target, points=1, cleanse=False)
    return result


def finish(p):
    p.model.finish = True
    try:
        for _ in range(12):
            p.reveal()
            if p.view["battle"]["ended"]:
                assert p.view["battle"]["outcome"] == "TRUCE"
                p.seat("p1")
                return
            p.step("NPC_STEP") if p.view["battle"]["next"] == "npc" else p.step("BATTLE", order="END_TURN")
    finally:
        p.model.finish = False
    raise AssertionError("NPC truce did not end battle")


def rest(p, kind, left):
    minute = p.view["minute"]
    p.say(p.model.text["short" if kind == "SHORT" else "long"])
    p.checkpoint(p.step("CONFIRM"))
    if kind == "SHORT":
        assert p.view["minute"] == minute + 60
        resource(p, left)
        p.checkpoint(p.step("REST_FINISH"))
        resource(p, left)
    else:
        assert p.view["minute"] == minute
        long_rest["complete_long"](p)
        assert p.view["minute"] == minute + 480
        resource(p, left)


def branch(source, root, target):
    p = wind["clone"](source, root / ("heal-ally" if target == "p2" else "heal-self"))
    try:
        reject_inputs(p)
        result = heal(p, target, 5, True)
        if target == "p1":
            assert result["healed"] == 0, "Self at full HP should waste the allocated point"
            return dict(target=target, result=result, reconstructedRevisions=history(p))
        assert result["healed"] == 1
        finish(p)
        offer(p, 4, False)
        discussion(p)
        offer(p, 4, False)
        peaceful = heal(p, "p2", 4, False)
        # No carried bonus-action gate outside initiative; another explicit use works.
        heal(p, "p1", 3, False)
        rest(p, "SHORT", 2)
        rest(p, "LONG", 5)
        p.step("PASS", next="p2")
        assert p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat="p2")
        p.checkpoint()
        p.reject("LAY_ON_HANDS", target="p1", points=1, cleanse=False)
        p.step("REVEAL")
        assert p.view.get("layOnHands") is None and p.view.get("handsResult") is None
        p.reject("LAY_ON_HANDS", target="p1", points=1, cleanse=False)
        p.seat("p1")
        resource(p, 5)
        return dict(target=target, result=result, peaceful=peaceful, noCarriedBonusGate=True,
                    shortRestPreserves=True, longRestRecovers=True, handoffPrivacy=True,
                    reconstructedRevisions=history(p), streamProcesses=p.process_count)
    finally:
        retain(p)


def scenario(home, root, env, model):
    p, attacks = setup(home, root / "preparation", env, model)
    try:
        source = wind["clone"](p, root / "campaign")
    finally:
        retain(p)
    model.active = source
    write(source.folder / "pending-response.json", source.response)
    write(source.folder / "pending-proof.json", dict(provider="SCRIPTED", playerController="SCRIPTED", locale=model.locale,
          stage="WOUNDED_ALLY_BEFORE_EXPLICIT_LAY_ON_HANDS", reconstructedRevisions=history(source), **attacks))
    original = stored(source.folder)
    # Retain the honest seed even if a pre-ADR distribution fails this RED check.
    offer(source, 5, True)
    results = [branch(source, root, target) for target in ("p2", "p1")]
    assert stored(source.folder) == original, "Branches changed the retained browser source"
    model.active = source
    return dict(pendingCampaign=str(source.folder / "campaign.sqlite"), pendingSourcePreserved=True,
                genuineRandomAttacks=True, freeTextNoPayment=True, branches=results)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda value: Path(value).resolve())
    parser.add_argument("new_output", type=lambda value: Path(value).resolve())
    parser.add_argument("--en", action="store_true")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Assertions must be enabled; use python3 -B without -O")
    home, root = args.dist, args.new_output
    for path in (home / "bin/server-app", home / "data/catalog-v2.sqlite"):
        assert path.is_file(), str(path)
    root.mkdir(mode=0o700, exist_ok=False)
    locale = "EN" if args.en else "RU"
    report = dict(status="IN_PROGRESS", locale=locale, provider="SCRIPTED", playerController="SCRIPTED", scope="PACKAGED_JVM_STREAM_SQLITE",
                  distribution=str(home), jars={path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted((home / "lib").glob("*.jar"))},
                  limitation="No live AI, browser, physical phone, poisoned-target cleansing, level-up or human acceptance; no RNG instrumentation")
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.locale, model.text, model.finish = locale, text_for(locale), False
        model.calls, model.failures = [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = s["support"]["environment"](model.server_port)
        env["AETHERION_AI_MODEL"] = "scripted-lay-on-hands"
        try:
            report["campaign"] = scenario(home, root, env, model)
            assert not model.failures, model.failures
            report["status"] = "PASS"
        except Exception as error:
            report["status"], report["error"] = "FAIL", type(error).__name__ + ": " + str(error)
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            if hasattr(model, "active"):
                retain(model.active)
            report["modelCalls"], report["providerFailures"] = model.calls, model.failures
            write(root / "proof.json", report)
            model.shutdown()
    print(json.dumps(report, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
