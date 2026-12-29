#!/usr/bin/env python3
"""ADR-0117 SCRIPTED packaged CLI proof: campaign-hellish-rebuke.py DIST NEW_OUTPUT.

Two synthetic heroes, genuine NPC hits/save/damage dice, retained fresh SQLite.
The pending save is backed up into independent accept/decline branches. No SQL
state edits, RNG replacement, Gradle, deletion, existing saves, live AI or phone.
A bounded search that never obtains a real trigger reports HOLD, never PASS.
JAVA_HOME selects Java 21; Python assertions must remain enabled.
"""
import argparse
import copy
import hashlib
import json
import os
import runpy
import threading
import traceback
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

kit = runpy.run_path(str(Path(__file__).with_name("campaign-second-wind.py")))
growth, stored, clone = kit["growth"], kit["stored"], kit["clone"]
write = growth["write"]
SPELL = "spell:hellish-rebuke"
WORDS = "Вызываю Раду на дружеский поединок у ворот."
REST = "После окончания поединка отдыхаю один час, не расходуя кости хитов."
ARCHITECT = dict(personRole='Смотрительница двора', secondRole='Плотник', thirdRole="",
                 place="Соляной двор", person="Рада", need="Осмотреть ворота",
                 opening="Рада и Ян осматривают треснувшие ворота.", central="Осмотреть петли", side="Найти другой проход",
                 secondPerson="Ян", secondNeed="Починить ограду", thirdPerson="", thirdNeed="",
                 pastWitness="OPENING", pastHours="12", pastAccount="Ветер расшатал петли ворот.")
WARLOCK = dict(strength=8, dexterity=14, constitution=13, intelligence=13, wisdom=10, charisma=17,
               classSkills=["ARCANA", "HISTORY"], background="ACOLYTE", expertise=[],
               armor=None, shield=False, defense="STANDARD", order="NONE")


class NoTrigger(RuntimeError):
    """The bounded genuine-dice run did not reach its prerequisite."""


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            schema = request["response_format"]["json_schema"]
            role, context = schema["name"], json.loads(request["messages"][1]["content"])
            self.server.calls.append(role)
            if role == "ARCHITECT":
                answer = ARCHITECT
            elif role == "ACTIVITY":
                words = context["current"]
                assert words in (WORDS, REST), words
                answer = dict(kind="SHORT" if words == REST else "DUEL_OPENING", reply="")
                assert answer["kind"] in context["activities"]
            else:
                assert role == "TACTIC", role
                battle = context["battle"]
                assert battle["next"] == "npc"
                # Only the first resident attacks, using the ordinary legal strike.
                # After branching NPCs stop attacking; truce is chosen if legal.
                order = "END_TURN"
                if self.server.finishing:
                    if "TRUCE" in battle["legal"]:
                        order = "TRUCE"
                elif battle["acting"] == "resident:opening" and "STRIKE:p1" in battle["legal"]:
                    order = "STRIKE:p1"
                answer = dict(order=order)
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema["schema"]["required"])
            assert all("enum" not in prop or answer[key] in prop["enum"] for key, prop in props.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted Hellish Rebuke provider failed; see proof.json"
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def state(p):
    return stored(p.folder)[1]


def retain(p):
    write(p.folder / "views.json", p.views)
    p.restart()


def reveal(p):
    if p.view["phase"] == "HANDOFF":
        assert p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat=p.view["seat"])
        p.reject("REACT", spell=SPELL, accept=True)
        p.step("REVEAL")


def slot(actor):
    slots = [s for s in actor["slots"] if s["circle"] == 1]
    assert len(slots) == 1
    return slots[0]


def pool(actor, name):
    resources = [r for r in actor["resources"] if r["pool"] == name]
    assert len(resources) == 1
    return resources[0]


def setup(home, folder, env, model):
    folder.mkdir(mode=0o700)
    p = model.active = growth["endings"]["Ending"](home, folder, env, model)
    p.handoffs, p.restarts = 0, 0
    p.step("CREATE", starter="p1", heroes=[dict(seat="p1", character="Хранитель отблеска", basis="WARLOCK", skin=None),
           dict(seat="p2", character="Проводник по льду", basis="FIGHTER", skin=None)],
           premise="Синтетический мир: соляной двор, где два путника сами выбирают свой путь.")
    p.step("ACCEPT")
    assert SPELL in p.view["spellOptions"], "ADR-0117 RED: WARLOCK cannot prepare spell:hellish-rebuke"
    p.step("SHEET", **WARLOCK, spells=[SPELL, "spell:eldritch-blast"])
    assert SPELL in p.view["selectedSpells"] and slot(p.view["runtime"]) == dict(circle=1, used=0, maximum=1, shortRestRecovery=1)
    p.seat("p2")
    p.step("SHEET", **growth["bots"]["SHEET"])
    p.seat("p1")
    p.say(WORDS)
    assert p.view["activity"]["kind"] == "DUEL"
    p.step("CONFIRM", speed=30, opponents=["resident:opening", "resident:second"])
    reveal(p)
    assert p.view["seat"] == "p2" and p.view.get("battle") is None
    p.step("CONFIRM", join=True, speed=30)
    reveal(p)
    assert {m["id"] for m in p.view["battle"]["members"]} == {"p1", "p2", "resident:opening", "resident:second"}
    return p


def pending(p, limit):
    hits = []
    for _ in range(limit):
        reveal(p)
        battle = p.view["battle"]
        if battle["ended"]:
            raise NoTrigger("Encounter ended before a natural damaging hit offered Hellish Rebuke")
        assert not battle["reaction"], "Unexpected unrelated reaction while waiting for an NPC strike"
        if battle["next"] == "npc":
            before, calls = copy.deepcopy(state(p)), len(p.model.calls)
            command = p.step("NPC_STEP")
            after = state(p)
            added = after["party"]["decisions"][len(before["party"]["decisions"]):]
            for decision in added:
                for face in decision["rolls"]:
                    assert type(face["result"]) is int and 1 <= face["result"] <= face["sides"]
            damage = before["actors"]["p1"]["currentHp"] - after["actors"]["p1"]["currentHp"]
            reveal(p)
            offered = p.view["battle"].get("rebuke")
            if damage > 0:
                hits.append(dict(damage=damage, decisions=added))
                assert offered is not None, "ADR-0117 RED: real NPC damage did not offer the prepared reaction"
            if offered is not None:
                assert damage > 0 and len(added) == 1 and added[0]["key"] == "STRIKE:p1"
                assert added[0]["owner"] == "resident:opening" and len(added[0]["rolls"]) == 1
                assert len(p.model.calls) == calls + 1 and p.model.calls[-1] == "TACTIC"
                assert p.view["seat"] == "p1" and p.view["battle"]["reaction"] is True
                assert offered == dict(attacker="resident:opening", damage=damage, dc=13)
                assert set(p.view["battle"]["legal"]) == {"HELLISH_REBUKE", "DECLINE_REBUKE"}
                assert slot(after["actors"]["p1"])["used"] == 0 and pool(after["actors"]["p1"], "REACTION")["left"] == 1
                assert after["actors"]["p1"]["currentHp"] > 0
                p.checkpoint()
                assert p.view["battle"]["rebuke"] == offered
                return copy.deepcopy(offered), dict(naturalHits=hits, attack=added[0], pendingRevision=p.view["revision"])
        else:
            p.step("BATTLE", order="END_TURN")
    raise NoTrigger(f"No natural hit within {limit} decisions; random faces and HP were never replaced")


def rejected_pending(p):
    before, calls = stored(p.folder), list(p.model.calls)
    for fields in ({}, dict(accept=True), dict(spell=SPELL), dict(spell=SPELL, accept=1),
                   dict(spell=SPELL, accept="true"), dict(spell=SPELL, accept=True, target="resident:second"),
                   dict(spell=SPELL, accept=True, dice=[20, 10, 10]), dict(spell="spell:eldritch-blast", accept=True)):
        p.reject("REACT", **fields)
    p.reject("REACT", seat="p2", spell=SPELL, accept=True)
    p.reject("PASS", next="p2")
    p.reject("BATTLE", order="HELLISH_REBUKE")
    p.reject("BATTLE", order="END_TURN")
    p.reject("NPC_STEP")
    stale = dict(p.command("REACT", spell=SPELL, accept=True), expected=p.view["revision"] - 1)
    p.call(stale, 409)
    assert stored(p.folder) == before and p.model.calls == calls


def finish_and_rest(p, limit):
    p.model.finishing = True
    try:
        for _ in range(limit):
            reveal(p)
            battle = p.view["battle"]
            if battle["ended"]:
                break
            assert not battle["reaction"] and battle.get("rebuke") is None
            if battle["next"] == "npc":
                p.step("NPC_STEP")
            else:
                legal = battle["legal"]
                attack = next((x for x in legal if x.startswith("ELDRITCH_BLAST:")), None)
                attack = attack or next((x for x in legal if x.startswith("STRIKE:")), None)
                p.step("BATTLE", order=attack or "END_TURN")
        else:
            raise NoTrigger(f"Battle did not naturally finish within {limit} decisions; short-rest recovery remains unproven")
        assert p.view["battle"]["ended"] is True
        outcome = p.view["battle"]["outcome"]
        p.seat("p1")
        before = copy.deepcopy(state(p))
        assert slot(before["actors"]["p1"])["used"] == 1
        p.say(REST)
        assert p.view["activity"]["kind"] == "SHORT"
        p.step("CONFIRM")
        after = state(p)
        assert after["minute"] == before["minute"] + 60
        expected = copy.deepcopy(before["actors"]["p1"])
        slot(expected)["used"] = 0
        assert after["actors"]["p1"] == expected, "Short Rest changed more than the pact slot without spending Hit Dice"
        assert slot(p.view["runtime"])["used"] == 0
        p.step("REST_FINISH")
        assert state(p)["actors"]["p1"] == expected
        p.checkpoint()
        assert slot(p.view["runtime"])["used"] == 0
        return dict(outcome=outcome, elapsedMinutes=60, slots=slot(expected), noHitDiceSpent=True, restartReadback=True)
    finally:
        p.model.finishing = False


def resolve(source, root, accept, offer, limit):
    p = clone(source, root / ("accept" if accept else "decline"))
    try:
        rejected_pending(p)
        before, calls = copy.deepcopy(state(p)), list(p.model.calls)
        command = p.step("REACT", spell=SPELL, accept=accept)
        write(p.folder / "reaction-response.json", p.response)
        # Replay before a possible REVEAL advances the visible revision.
        p.checkpoint(command)
        after = state(p)
        added = after["party"]["decisions"][len(before["party"]["decisions"]):]
        assert len(added) == 1 and added[0]["key"] == ("HELLISH_REBUKE" if accept else "DECLINE_REBUKE")
        assert added[0]["owner"] == "p1" and after["minute"] == before["minute"] and p.model.calls == calls
        # An allowlisted phone projection can be hidden when the queue returns to
        # another hero. Read authoritative persisted actors regardless of seat.
        if p.view["phase"] == "HANDOFF":
            assert p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat=p.view["seat"])
            reveal(p)
        battle = p.view["battle"]
        write(p.folder / "resolved-response.json", p.response)
        assert battle.get("rebuke") is None
        expected = copy.deepcopy(before["actors"])
        result = battle.get("rebukeResult")
        faces = added[0]["rolls"]
        if accept:
            slot(expected["p1"])["used"] += 1
            pool(expected["p1"], "REACTION")["left"] -= 1
            assert [f["sides"] for f in faces] == [20, 10, 10]
            assert all(type(f["result"]) is int and 1 <= f["result"] <= f["sides"] for f in faces)
            success = faces[0]["result"] >= offer["dc"]
            raw = sum(f["result"] for f in faces[1:])
            damage = raw // 2 if success else raw
            assert result == dict(target=offer["attacker"], dc=offer["dc"], success=success, automaticFailure=False, damage=damage)
            residents = copy.deepcopy(before["residents"])
            resident = residents["memories"]["OPENING"]
            resident["health"]["hp"] = max(0, resident["health"]["hp"] - damage)
            if resident["health"]["hp"] == 0:
                resident["lastEncounter"] = "NPC_DOWN"
            assert after["residents"] == residents, "Rebuke changed an unrelated resident or the wrong health amount"
        else:
            assert faces == [] and result is None
            assert after["residents"] == before["residents"]
        assert after["actors"] == expected, "Reaction changed HP, ordinary actions, another hero or the wrong slot/reaction amount"
        resolved = stored(p.folder)
        p.checkpoint()
        assert stored(p.folder) == resolved and p.model.calls == calls
        p.call(dict(command, input=dict(spell=SPELL, accept=not accept)), 409)
        stale = dict(p.command("REACT", spell=SPELL, accept=accept), expected=command["expected"])
        p.call(stale, 409)
        p.reject("REACT", spell=SPELL, accept=accept)
        assert stored(p.folder) == resolved and p.model.calls == calls
        rest = finish_and_rest(p, limit) if accept else None
        assert [r[2:6] for r in stored(p.folder)[0]] == p.events
        return dict(accept=accept, decision=added[0], result=result, noRepeatedSpendOrRoll=True,
                    staleAndConflictingOperationsRejected=True, restartReadback=True, shortRest=rest)
    finally:
        retain(p)


def scenario(home, root, env, model, attempts, limit, report):
    for number in range(1, attempts + 1):
        p = setup(home, root / f"attempt-{number:02d}", env, model)
        try:
            try:
                offer, evidence = pending(p, limit)
            except NoTrigger as error:
                report["attempts"].append(dict(number=number, status="NO_TRIGGER", reason=str(error)))
                write(root / "proof.json", report)
                continue
            write(p.folder / "pending-response.json", p.response)
            write(p.folder / "pending-proof.json", dict(offer=offer, **evidence))
            original = stored(p.folder)
            branches = [resolve(p, root, accept, offer, limit) for accept in (False, True)]
            assert stored(p.folder) == original, "Original pending campaign was changed by branch verification"
            report["attempts"].append(dict(number=number, status="TRIGGERED", **evidence))
            return dict(pendingCampaign=str(p.folder / "campaign.sqlite"), offer=offer, branches=branches,
                        sourcePreserved=True, genuineDice=True, twoHeroes=True)
        finally:
            retain(p)
    raise NoTrigger(f"No reaction trigger in {attempts} independent retained worlds; acceptance and recovery remain unproven")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda x: Path(x).resolve())
    parser.add_argument("new_output", type=lambda x: Path(x).resolve())
    parser.add_argument("--attempts", type=int, default=4)
    parser.add_argument("--steps", type=int, default=80)
    args = parser.parse_args()
    if not __debug__:
        parser.error("Run without -O: assertions are required")
    assert 1 <= args.attempts <= 8 and 20 <= args.steps <= 160
    assert (args.dist / "bin/server-app").is_file() and (args.dist / "data/catalog-v2.sqlite").is_file()
    args.new_output.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", playerController="SCRIPTED", seats=2,
                  scope="PACKAGED_JVM_STREAM_SQLITE", distribution=str(args.dist), attempts=[],
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((args.dist / "lib").glob("*.jar"))},
                  limits=dict(worlds=args.attempts, decisions=args.steps),
                  limitation="No live AI, browser rendering, physical phone or human acceptance; no forced dice or HP edits")
    write(args.new_output / "proof.json", report)
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.calls, model.failures, model.finishing = [], [], False
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-hellish-rebuke", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            report["campaign"] = scenario(args.dist, args.new_output, env, model, args.attempts, args.steps, report)
            assert not model.failures, model.failures
            report["status"] = "PASS"
        except Exception as error:
            report.update(status="HOLD_NO_TRIGGER" if isinstance(error, NoTrigger) else "FAIL", error=type(error).__name__ + ": " + str(error))
            (args.new_output / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            if hasattr(model, "active"):
                retain(model.active)
            report.update(modelCalls=model.calls, providerFailures=model.failures)
            write(args.new_output / "proof.json", report)
            model.shutdown()
    print(json.dumps(report, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
