#!/usr/bin/env python3
"""python3 -B campaign-fifth-combat.py DIST NEW_OUTPUT.

Earn L5 for a Fighter and Wizard through four separate public milestones, then
play a real party encounter through the packaged JVM stream. Check two attacks
in one turn, rejection of a third action, Fire Bolt and level-3 Magic Missile,
receipt retry, process restart, a second evening and exact SQLite event replay.
Provider/controllers are SCRIPTED. Engine RNG is untouched; missed cantrip
damage and absent critical hits are explicitly reported, never manufactured.
No live AI, browser, physical phone or human acceptance. Retain every artifact.
"""
import copy
import hashlib
import io
import json
import os
import runpy
import sys
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

fifth = runpy.run_path(str(Path(__file__).with_name("campaign-fifth-level.py")))
growth, boundary = fifth["growth"], fifth["boundary"]
write, stored = fifth["write"], fifth["stored"]
DUEL_WORDS = "Предлагаю Эрну и Иве учебный поединок во дворе, сохраняя право прекратить бой."


class Provider(boundary["Provider"]):
    """Only scenario facts and legal NPC decisions; no player decisions or dice."""
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(raw)
        schema = request["response_format"]["json_schema"]
        role = schema["name"]
        if role not in ("ARCHITECT", "TACTIC") and not (role == "ACTIVITY" and self.server.dueling):
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        self.server.calls.append(role)
        try:
            context = json.loads(request["messages"][1]["content"])
            if role == "ARCHITECT":
                answer = dict(personRole='Смотритель водомера', secondRole='Мастер мостков', thirdRole="",
                              place="Двор водомера", person="Эрн", need="Сверить отметки воды",
                              opening="Мастера сушат канаты после дождя.", central="Исследовать водомер",
                              side="Проверить безопасный проход", secondPerson="Ива", secondNeed="Проверить крепления",
                              thirdPerson="", thirdNeed="", pastWitness="OPENING", pastHours="12",
                              pastAccount="Ночью мастера укрепили мостки над водой.")
            elif role == "ACTIVITY":
                assert context["current"] == DUEL_WORDS and "DUEL_OPENING" in context["activities"], context
                answer = dict(kind="DUEL_OPENING", reply="")
            else:
                battle = context["battle"]
                assert battle["next"] == "npc" and battle["acting"].startswith("resident:"), battle
                key = "TRUCE" if self.server.finish and "TRUCE" in battle["legal"] else "END_TURN"
                assert key in battle["legal"], battle
                answer = dict(order=key)
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema["schema"]["required"])
            assert all("enum" not in props[key] or value in props[key]["enum"] for key, value in answer.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted fifth-level combat provider failed"
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def state(p):
    return stored(p.folder)[1]


def pool(snapshot, seat, name):
    rows = [r for r in snapshot["actors"][seat]["resources"] if r["pool"] == name]
    assert len(rows) == 1, (seat, name, rows)
    return rows[0]["left"]


def reveal(p):
    hidden = p.view["phase"] == "HANDOFF"
    p.reveal()
    if hidden:
        p.handoffs += 1


def turn(p, seat):
    """Read every resulting actor; unrelated heroes and NPCs legally end turns."""
    for _ in range(24):
        reveal(p)
        battle = p.view["battle"]
        assert battle is not None and not battle["ended"] and not battle["reaction"], battle
        if battle["next"] == seat:
            assert battle["acting"] == p.view["seat"] == seat
            return
        if battle["next"] == "npc":
            p.step("NPC_STEP")
        else:
            assert "END_TURN" in battle["legal"]
            p.step("BATTLE", order="END_TURN")
    raise AssertionError("Requested hero did not receive a turn within six encounter cycles")


def battle_order(p, key):
    battle = p.view["battle"]
    assert key in battle["legal"] and battle["next"] == p.view["seat"], (key, battle)
    before, calls = copy.deepcopy(state(p)), list(p.model.calls)
    prior = before["party"]["decisions"]
    command = p.step("BATTLE", order=key)
    after = state(p)
    decisions = after["party"]["decisions"]
    assert decisions[:-1] == prior and len(decisions) == len(prior) + 1
    receipt = copy.deepcopy(decisions[-1])
    assert receipt["key"] == key and receipt["owner"] == command["seat"]
    assert p.model.calls == calls, "Engine action unexpectedly called an AI provider"
    for face in receipt["rolls"]:
        assert type(face["result"]) is int and 1 <= face["result"] <= face["sides"], face
    p.checkpoint(command)
    assert state(p) == after, "Restart/retry repeated a roll, payment or damage"
    p.call(dict(command, input=dict(order="END_TURN")), 409)
    p.resume(command)
    return command, before, after, receipt


def target_hp(snapshot, target):
    memories = snapshot["residents"]["memories"]
    rows = [value["health"] for value in memories.values() if value["health"]["instanceId"] == target]
    assert len(rows) == 1, (target, memories)
    return rows[0]["hp"]


def strikes(p):
    turn(p, "p1")
    original = copy.deepcopy(p.view["battle"])
    assert original["canAct"] and pool(state(p), "p1", "ACTION") == 1
    key = "STRIKE:resident:opening"
    first_command, before, after, first = battle_order(p, key)
    assert pool(after, "p1", "ACTION") == 0
    assert not p.view["battle"]["canAct"] and key in p.view["battle"]["legal"]
    assert p.view["battle"]["acting"] == "p1" and p.view["battle"]["round"] == original["round"]
    assert after["actors"]["p2"] == before["actors"]["p2"]
    for name in ("BONUS_ACTION", "REACTION"):
        assert pool(after, "p1", name) == pool(before, "p1", name)
    # A new operation carrying the old revision must not become a second strike.
    p.call(dict(p.command("BATTLE", order=key), expected=first_command["expected"]), 409)
    assert state(p) == after
    second_command, before_second, after_second, second = battle_order(p, key)
    assert before_second == after and pool(after_second, "p1", "ACTION") == 0
    assert p.view["battle"]["acting"] == "p1" and p.view["battle"]["round"] == original["round"]
    assert key not in p.view["battle"]["legal"] and not p.view["battle"]["canAct"]
    assert after_second["actors"] == after["actors"], "The second strike spent another actor resource"
    # Surge remains a separate explicit choice. Never invoke it to mask a third action.
    for unavailable in (key, "DASH", "DODGE", "DISENGAGE"):
        p.reject("BATTLE", order=unavailable)
    p.reject("BATTLE", order=key, dice=[20])
    assert state(p) == after_second
    damage = target_hp(before, "resident:opening") - target_hp(after_second, "resident:opening")
    assert damage >= 0 and target_hp(after_second, "resident:opening") > 0, "Legal fixed-damage unarmed strikes unexpectedly ended the target"
    return dict(actor="p1", basis="FIGHTER", round=original["round"], first=first, second=second,
                damage=damage, actionAfterFirst=0, actionAfterSecond=0,
                revisions=[first_command["expected"] + 1, second_command["expected"] + 1],
                restartBetweenAttacks=True, exactRetries=True, staleAndConflictingRejected=True,
                thirdStrikeRejected=True, unrelatedThirdActionsRejected=True, surgeNotUsed=True)


def spells(p):
    turn(p, "p2")
    key = "FIRE_BOLT:resident:second"
    _, before, after, bolt = battle_order(p, key)
    battle = copy.deepcopy(p.view["battle"])
    assert after["actors"]["p2"]["slots"] == before["actors"]["p2"]["slots"]
    assert pool(before, "p2", "ACTION") == 1 and pool(after, "p2", "ACTION") == 0
    d20 = [r for r in bolt["rolls"] if r["sides"] == 20]
    damage_faces = [r for r in bolt["rolls"] if r["sides"] == 10]
    assert len(d20) in (1, 2) and all(r["sides"] in (10, 20) for r in bolt["rolls"]), bolt
    assert type(battle["hit"]) is bool
    if battle["hit"]:
        # No advantage effects were introduced; a nearby hostile gives disadvantage.
        critical = min(r["result"] for r in d20) == 20
        assert len(damage_faces) == (4 if critical else 2), "L5 Fire Bolt must roll 2d10, or 4d10 on a critical hit"
        assert battle["damage"] == sum(r["result"] for r in damage_faces)
        assert target_hp(after, "resident:second") == max(0, target_hp(before, "resident:second") - battle["damage"])
    else:
        assert damage_faces == [] and battle["damage"] == 0
    p.reject("BATTLE", order=key)
    p.step("BATTLE", order="END_TURN")
    turn(p, "p2")
    target = "resident:opening"
    key = "MAGIC_MISSILE:3:" + ",".join([target] * 5)
    _, before_missile, after_missile, missile = battle_order(p, key)
    old_slots = copy.deepcopy(before_missile["actors"]["p2"]["slots"])
    new_slots = after_missile["actors"]["p2"]["slots"]
    next(slot for slot in old_slots if slot["circle"] == 3)["used"] += 1
    assert new_slots == old_slots, "Circle-3 spell charged the wrong slot or more than one slot"
    assert len(missile["rolls"]) == 5 and all(face["sides"] == 4 for face in missile["rolls"]), missile
    damage = sum(face["result"] + 1 for face in missile["rolls"])
    assert p.view["battle"]["damage"] == damage
    assert target_hp(after_missile, target) == max(0, target_hp(before_missile, target) - damage)
    assert pool(before_missile, "p2", "ACTION") == 1 and pool(after_missile, "p2", "ACTION") == 0
    assert after_missile["actors"]["p1"] == before_missile["actors"]["p1"]
    p.reject("BATTLE", order=key)
    return dict(actor="p2", basis="WIZARD", fireBolt=bolt, fireBoltHit=battle["hit"],
                fireBoltDamage=battle["damage"], fireBoltDamageDice=len(damage_faces),
                fireBoltScaling="OBSERVED" if damage_faces else "NOT_OBSERVED_NATURAL_MISS",
                fireBoltSlotsUnchanged=True, magicMissile=missile, magicMissileCircle=3,
                magicMissileDarts=5, oneSlotSpent=True, sameTurnRecastRejected=True,
                restartAndExactRetry=True)


def finish(p):
    p.model.finish = True
    try:
        for _ in range(24):
            reveal(p)
            battle = p.view["battle"]
            if battle["ended"]:
                p.checkpoint()
                return battle["outcome"]
            assert not battle["reaction"], battle
            if battle["next"] == "npc":
                p.step("NPC_STEP")
            else:
                p.step("BATTLE", order="END_TURN")
    finally:
        p.model.finish = False
    raise AssertionError("Encounter did not finish after five darts and legal NPC truce")


def combat(p):
    boundary["handoff"](p, "p1")
    earned = copy.deepcopy(state(p)["growth"])
    assert all("fifth" in earned["gains"][seat] for seat in p.classes)
    p.model.dueling = True
    try:
        p.say(DUEL_WORDS)
    finally:
        p.model.dueling = False
    p.step("CONFIRM", speed=30, opponents=["resident:opening", "resident:second"])
    reveal(p)
    assert p.view["seat"] == "p2" and p.view["battle"] is None
    p.step("CONFIRM", join=True, speed=30)
    reveal(p)
    assert {m["id"] for m in p.view["battle"]["members"]} == {"p1", "p2", "resident:opening", "resident:second"}
    p.checkpoint()
    result = dict(status="IN_PROGRESS", extraAttack=strikes(p))
    write(p.folder / "combat-proof.json", result)
    result["spells"] = spells(p)
    write(p.folder / "combat-proof.json", result)
    result["outcome"] = finish(p)
    assert state(p)["growth"]["gains"] == earned["gains"], "Combat rewrote a prior growth receipt"
    attack_rolls = result["extraAttack"]["first"]["rolls"] + result["extraAttack"]["second"]["rolls"]
    result.update(status="PASS", priorGrowthPreserved=True, rng="NATURAL_ENGINE_RNG_UNMODIFIED",
                  criticalFaceObserved=any(r["sides"] == 20 and r["result"] == 20 for r in attack_rolls),
                  limitation="A missing hit/critical branch is unobserved, not a failure or a manufactured roll; no exhaustive RNG acceptance")
    write(p.folder / "combat-proof.json", result)
    p.model.combat_result = result


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__ + "Assertions must be enabled.")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", controller="SCRIPTED", humanAcceptance=False,
                  scope="PACKAGED_JVM_STREAM_SQLITE", distribution=str(home),
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))},
                  limitation="No live AI, browser, physical phone, human players or exhaustive dice-branch acceptance")
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.dueling, model.finish = False, False
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME") if key in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-fifth-combat", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            report["campaign"] = fifth["measure"](home, root / "campaign", env, model, ("FIGHTER", "WIZARD"),
                selected_spells={"WIZARD": ["spell:fire-bolt", "spell:magic-missile"]}, post_level=combat)
            report.update(status="PASS", combat=model.combat_result)
            print("Fighter/Wizard reached L5; two attacks in one turn across restart, third action rejected, Fire Bolt and five-dart circle-3 Magic Missile, exact receipts and event replay verified.")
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
