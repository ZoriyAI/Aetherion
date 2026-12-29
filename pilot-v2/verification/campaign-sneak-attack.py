#!/usr/bin/env python3
"""ADR-0093 SCRIPTED proof: campaign-sneak-attack.py DIST NEW_OUTPUT [--en].

Creates a Rogue with a held DEX dagger and a consenting Fighter, against two
commoners. Real initiative and attacks run through the packaged campaign stream.
Retains campaign/campaign.sqlite at the confirmed hit BEFORE any damage, then
uses SQLite backup copies for apply/decline, restart, exact replay and rejection.
No SQL edits, forced dice, deleted files, live AI, browser or human acceptance.
Python assertions must be enabled. JAVA_HOME selects the packaged JVM.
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
wind, growth, stored, write = (s[key] for key in ("wind", "growth", "stored", "write"))


def text_for(locale):
    if locale == "RU":
        return dict(names=("Тая", "Орен"), premise="В соляном дворе мы хотим разобраться с треснувшими воротами.",
                    words="Вызываю Раду на дружеский поединок у ворот.",
                    architect=dict(personRole='Смотрительница двора', secondRole='Плотник', thirdRole="",
                                   place="Соляной двор", person="Рада", need="Осмотреть ворота",
                                   opening="Рада и Ян осматривают треснувшие ворота.", central="Осмотреть петли", side="Найти другой проход",
                                   secondPerson="Ян", secondNeed="Починить ограду", thirdPerson="", thirdNeed="",
                                   pastWitness="OPENING", pastHours="12", pastAccount="Ветер расшатал петли ворот."))
    return dict(names=("Taya", "Oren"), premise="In a salt yard, we want to investigate the cracked gates.",
                words="I challenge Rada to a friendly duel beside the gates.",
                architect=dict(personRole='Yard keeper', secondRole='Carpenter', thirdRole="",
                               place="Salt yard", person="Rada", need="Inspect the gates",
                               opening="Rada and Jan inspect the cracked gates.", central="Inspect the hinges", side="Find another passage",
                               secondPerson="Jan", secondNeed="Repair the fence", thirdPerson="", thirdNeed="",
                               pastWitness="OPENING", pastHours="12", pastAccount="The wind loosened the gate hinges."))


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
            if role == "ARCHITECT":
                answer = self.server.text["architect"]
            elif role == "ACTIVITY":
                assert context["current"] == self.server.text["words"]
                assert "DUEL_OPENING" in context["activities"]
                answer = dict(kind="DUEL_OPENING", reply="")
            else:
                assert role == "TACTIC" and context["battle"]["next"] == "npc"
                assert context["battle"]["acting"] in ("resident:opening", "resident:second")
                assert "END_TURN" in context["battle"]["legal"]
                answer = dict(order="END_TURN")
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema["schema"]["required"])
            assert all("enum" not in prop or answer[key] in prop["enum"] for key, prop in props.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted Sneak Attack provider failed; see proof.json"
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def state(p):
    return stored(p.folder)[1]


def decisions(snapshot):
    return snapshot["party"]["decisions"]


def history(p):
    rows, snapshot = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events
    return wind["verify_deltas"](p.folder, rows, snapshot)


def retain(p):
    write(p.folder / "views.json", p.views)
    p.restart()


def reveal(p):
    if p.view["phase"] == "HANDOFF":
        assert p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat=p.view["seat"])
        p.reject("BATTLE", order="SNEAK_ATTACK")
        p.step("REVEAL")


def setup(home, folder, env, model):
    folder.mkdir(mode=0o700)
    p = model.active = growth["endings"]["Ending"](home, folder, env, model)
    p.handoffs, p.restarts = 0, 0
    p.step("CREATE", starter="p1", heroes=[dict(seat=seat, character=model.text["names"][i], basis=basis, skin=None)
           for i, (seat, basis) in enumerate((("p1", "ROGUE"), ("p2", "FIGHTER")))], premise=model.text["premise"])
    p.step("ACCEPT")
    for seat, basis in (("p1", "ROGUE"), ("p2", "FIGHTER")):
        p.seat(seat)
        sheet = dict(growth["bots"]["SHEET"], classSkills=growth["CLASS_SKILLS"][basis], armor=None, shield=False,
                     expertise=["PERCEPTION", "INVESTIGATION"] if basis == "ROGUE" else [])
        if basis == "ROGUE":
            sheet.update(weapon="weapon:dagger", weaponAbility="DEX")
        p.step("SHEET", **sheet)
    p.seat("p1")
    p.say(model.text["words"])
    assert p.view.get("activity") and p.view["activity"]["group"]["primary"] == "resident:opening"
    p.step("CONFIRM", speed=30, opponents=["resident:opening", "resident:second"])
    reveal(p)
    assert p.view["seat"] == "p2" and p.view.get("battle") is None
    p.step("CONFIRM", join=True, speed=30)
    reveal(p)
    members = {row["id"]: row for row in p.view["battle"]["members"]}
    assert set(members) == {"p1", "p2", "resident:opening", "resident:second"}
    target = members["resident:opening"]
    assert all(max(abs(members[seat][axis] - target[axis]) for axis in ("x", "y")) == 5 for seat in ("p1", "p2"))
    return p


def pending(p):
    # Each miss advances normally. NPCs and the ally simply end their own turns.
    for _ in range(40):
        reveal(p)
        battle = p.view["battle"]
        assert not battle["reaction"] and not battle["ended"]
        if battle["next"] == "npc":
            p.step("NPC_STEP")
        elif battle["next"] == "p2":
            p.step("BATTLE", order="END_TURN")
        elif battle["canAct"]:
            before, calls = copy.deepcopy(state(p)), list(p.model.calls)
            command = p.step("BATTLE", order="WEAPON:resident:opening")
            after = state(p)
            added = decisions(after)[len(decisions(before)):]
            assert len(added) == 1 and added[0]["key"] == "WEAPON:resident:opening"
            faces = added[0]["rolls"]
            assert p.model.calls == calls
            expected_actors = copy.deepcopy(before["actors"])
            action = next(row for row in expected_actors["p1"]["resources"] if row["pool"] == "ACTION")
            assert action["left"] == 1
            action["left"] = 0
            assert after["actors"] == expected_actors, "Dagger attack spent more than its normal action"
            if p.view["battle"]["hit"]:
                assert len(faces) == 1 and all(row["sides"] == 20 and type(row["result"]) is int and 1 <= row["result"] <= 20 for row in faces), "Confirmed hit sampled damage before the Sneak Attack choice"
                assert added[0].get("sneakOffer") is True, "Confirmed eligible dagger hit missing persisted sneakOffer"
                assert after["residents"] == before["residents"], "Confirmed hit changed resident HP before the choice"
                assert after["base"]["story"] == before["base"]["story"]
                battle = p.view["battle"]
                name = p.model.text["architect"]["person"]
                sneak = dict(target=name, dice=1, critical=20 in [r["result"] for r in faces], opportunity=False)
                assert battle.get("sneak") == sneak, "Pending Sneak Attack public context differs"
                assert set(battle["legal"]) == {"SNEAK_ATTACK", "SKIP_SNEAK"} and len(battle["legal"]) == 2
                assert battle["hit"] is True and battle["damage"] is None and battle["reaction"] is False
                p.checkpoint(command)
                p.checkpoint(p.step("CONTINUE"))
                assert p.view["battle"] == battle and p.model.calls == calls
                return sneak, dict(attack=added[0], revision=p.view["revision"], realAttackFaces=faces)
        else:
            p.step("BATTLE", order="END_TURN")
    raise AssertionError("No natural hit within forty battle decisions; no random faces were replaced")


def reject_pending(p):
    before, calls = stored(p.folder), list(p.model.calls)
    for fields in (dict(order="SNEAK_ATTACK", target="resident:opening"), dict(order="SNEAK_ATTACK", dice=[6]),
                   dict(order="SNEAK_ATTACK", use=True), dict(order="SKIP_SNEAK", critical=True),
                   dict(order="END_TURN"), dict(order="WEAPON:resident:opening")):
        p.reject("BATTLE", **fields)
    p.reject("BATTLE", seat="p2", order="SNEAK_ATTACK")
    p.reject("REACT", accept=True)
    p.reject("PASS", next="p2")
    p.call(dict(p.command("BATTLE", order="SNEAK_ATTACK"), expected=p.view["revision"] - 1), 409)
    assert stored(p.folder) == before and p.model.calls == calls, "Rejected input changed the pending hit"


def resolve(source, root, use, sneak):
    p = wind["clone"](source, root / ("apply" if use else "decline"))
    try:
        reject_pending(p)
        before, calls = copy.deepcopy(state(p)), list(p.model.calls)
        order = "SNEAK_ATTACK" if use else "SKIP_SNEAK"
        command = p.step("BATTLE", order=order)
        after = state(p)
        added = decisions(after)[len(decisions(before)):]
        assert len(added) == 1 and added[0]["key"] == order and added[0]["owner"] == "p1"
        rolls = added[0]["rolls"]
        multiplier = 2 if sneak["critical"] else 1
        assert [row["sides"] for row in rolls] == [4] * multiplier + ([6] * multiplier if use else []), "Wrong dagger/Sneak Attack dice or attack rerolled"
        assert all(type(row["result"]) is int and 1 <= row["result"] <= row["sides"] for row in rolls)
        assert after["actors"] == before["actors"], "Sneak choice spent normal/bonus/reaction or healed a hero"
        assert after["minute"] == before["minute"] and p.model.calls == calls
        battle = copy.deepcopy(p.view["battle"])
        assert battle.get("sneak") is None and battle["hit"] is True
        assert battle["damage"] == sum(row["result"] for row in rolls) + 2
        expected_residents = copy.deepcopy(before["residents"])
        health = expected_residents["memories"]["OPENING"]["health"]
        health["hp"] = max(0, health["hp"] - battle["damage"])
        if health["hp"] == 0:
            expected_residents["memories"]["OPENING"]["lastEncounter"] = "NPC_DOWN"
        assert after["residents"] == expected_residents, "Damage affected an unrelated resident or the wrong HP amount"
        assert after["base"]["story"] == before["base"]["story"], "Single-target damage changed the unfinished battle narration"
        p.checkpoint(command)
        p.call(dict(command, input=dict(order="SKIP_SNEAK" if use else "SNEAK_ATTACK")), 409)
        p.resume(command)
        p.checkpoint(p.step("CONTINUE"))
        assert p.view["battle"] == battle and p.model.calls == calls
        p.reject("BATTLE", order="SNEAK_ATTACK")
        p.reject("BATTLE", order="SKIP_SNEAK")
        return dict(use=use, decision=added[0], damage=battle["damage"], exactReplayAfterNewJvm=True,
                    conflictingOperationRejected=True, invalidAndOtherSeatRejected=True, continuePreservedDecision=True,
                    reconstructedRevisions=history(p), streamProcesses=p.process_count)
    finally:
        retain(p)


def scenario(home, root, env, model):
    p = setup(home, root / "preparation", env, model)
    try:
        sneak, outcome = pending(p)
        source = wind["clone"](p, root / "campaign")
    finally:
        retain(p)
    model.active = source
    write(source.folder / "pending-response.json", source.response)
    write(source.folder / "pending-proof.json", dict(provider="SCRIPTED", playerController="SCRIPTED", locale=model.locale,
          stage="CONFIRMED_HIT_BEFORE_DAMAGE", sneak=sneak, reconstructedRevisions=history(source), **outcome))
    original = stored(source.folder)
    branches = [resolve(source, root, use, sneak) for use in (True, False)]
    assert stored(source.folder) == original, "Branches changed the retained pending hit"
    model.active = source
    return dict(pendingCampaign=str(source.folder / "campaign.sqlite"), pendingSourcePreserved=True, branches=branches)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda value: Path(value).resolve())
    parser.add_argument("new_output", type=lambda value: Path(value).resolve())
    parser.add_argument("--en", action="store_true")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Assertions must be enabled; run python3 -B without -O")
    home, root = args.dist, args.new_output
    for path in (home / "bin/server-app", home / "data/catalog-v2.sqlite"):
        if not path.is_file():
            parser.error("Missing distribution file: " + str(path))
    root.mkdir(mode=0o700, exist_ok=False)
    locale = "EN" if args.en else "RU"
    report = dict(status="IN_PROGRESS", locale=locale, provider="SCRIPTED", playerController="SCRIPTED", scope="PACKAGED_JVM_STREAM_SQLITE",
                  distribution=str(home), jars={path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted((home / "lib").glob("*.jar"))},
                  limitation="No live AI, browser, physical phone or human acceptance; no RNG instrumentation; critical hit coverage depends on real random faces")
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.locale, model.text = locale, text_for(locale)
        model.calls, model.failures = [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = s["support"]["environment"](model.server_port)
        env["AETHERION_AI_MODEL"] = "scripted-sneak-attack"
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
