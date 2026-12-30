"""Compiled-server spell smoke. Every command starts a fresh JVM; only the model is a fixture.
Usage: python3 -B campaign-spells.py DIST NEW_EMPTY_OUTPUT_PATH
No fixed dice, DB writes, browser or human acceptance. Retains synthetic save and evidence.
"""

import copy
import hashlib
import json
import os
import runpy
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

shared = runpy.run_path(str(Path(__file__).with_name("campaign-group.py")))
Probe, database, stored = (shared[name] for name in ("Probe", "database", "stored"))
WORD, BOLT = "spell:healing-word", "spell:fire-bolt"
TABLES = ("campaign_identity", "campaign_sessions", "campaign_events", "campaign_objects", "campaign_object_versions")
SHEET = dict(strength=10, dexterity=14, constitution=14, intelligence=16, wisdom=12, charisma=16,
             background="SOLDIER", expertise=[], armor=None, shield=False, defense="STANDARD", order="NONE")


class Model(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = request["response_format"]["json_schema"]
        context = json.loads(request["messages"][1]["content"])
        self.server.calls.append(schema["name"])
        if schema["name"] == "ARCHITECT":
            answer = dict(personRole='Смотрительница двора', secondRole='Посыльный', thirdRole="",
                          place="Соляной двор", person="Рада", need="Починить ворота", opening="Во дворе тихо.",
                          central="Найти лодку", side="Починить сеть", secondPerson="Ян", secondNeed="Вернуть письмо",
                          thirdPerson="", thirdNeed="",
                          pastWitness="OPENING", pastHours="12", pastAccount="Я видела сломанную петлю ворот.")
        elif schema["name"] == "ACTIVITY":
            answer = dict(kind="DUEL_OPENING", reply="")
        else:
            assert schema["name"] == "TACTIC", schema["name"]
            battle = context["battle"]
            proposed = {"p1": "HEALING_WORD:p2", "p2": "FIRE_BOLT:resident:second"}.get(battle["acting"], "STRIKE:p2")
            answer = dict(order=proposed if proposed in battle["legal"] else "END_TURN")
        fields = schema["schema"]["properties"]
        answer = {key: answer[key] for key in fields}
        assert set(answer) == set(schema["schema"]["required"])
        for key, value in answer.items():
            assert "enum" not in fields[key] or value in fields[key]["enum"], (key, value)
        body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)


def history(folder):
    if not (folder / "campaign.sqlite").exists():
        return {table: [] for table in TABLES}
    with database(folder) as db:
        return {table: db.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall() for table in TABLES}


class SpellProbe(Probe):
    def step(self, verb, **inputs):
        before = history(self.folder)
        cmd = super().step(verb, **inputs)
        after = history(self.folder)
        for table, rows in before.items():
            assert after[table][:len(rows)] == rows, (verb, table, "rewritten history")
        return cmd

    def resume(self, replay=None):
        before = history(self.folder)
        super().resume(replay)
        assert history(self.folder) == before

    def reject(self, verb, seat=None, **inputs):
        before = history(self.folder)
        super().reject(verb, seat, **inputs)
        assert history(self.folder) == before


def pool(actor, name):
    return next(resource["left"] for resource in actor["resources"] if resource["pool"] == name)


def setup(probe):
    heroes = [dict(seat="p1", character="Бард", basis="BARD", skin=None),
              dict(seat="p2", character="Волшебник", basis="WIZARD", skin=None)]
    probe.step("CREATE", starter="p1", heroes=heroes, premise="Встреча у ворот соляного двора")
    probe.step("ACCEPT")
    for seat, spell, other, skills in (("p1", WORD, BOLT, ["PERCEPTION", "PERSUASION", "INSIGHT"]),
                                       ("p2", BOLT, WORD, ["ARCANA", "HISTORY"])):
        if probe.view["seat"] != seat:
            probe.step("PASS", next=seat)
            probe.reveal()
        options = [WORD] if spell == WORD else [BOLT, "spell:poison-spray", "spell:magic-missile",
                                                    "spell:ray-of-frost", "spell:shocking-grasp"]
        assert probe.view["spellOptions"] == options, (seat, options, probe.view["spellOptions"])
        assert probe.view["selectedSpells"] == []
        data = dict(SHEET, classSkills=skills)
        for wrong in ([other], [spell, spell], [], ["unknown"], spell, [True]):
            probe.reject("SHEET", **data, spells=wrong)
        cmd = probe.step("SHEET", **data, spells=[spell], **({"preparedCureWounds": True} if seat == "p1" else {}))
        assert probe.view["spellOptions"] == [] and probe.view["selectedSpells"] == [spell]
        probe.resume(cmd)
    probe.step("PASS", next="p1")
    probe.reveal()
    assert probe.view["selectedSpells"] == [WORD]
    probe.step("SPEAK", line=dict(seat="p1", kind="FREE", thread=None, words="Вызываю Раду на поединок."), confirmed=True)
    probe.step("CONFIRM", speed=30, opponents=["resident:opening", "resident:second"])
    probe.reveal()
    assert probe.view["seat"] == "p2" and probe.view["selectedSpells"] == [BOLT]
    probe.step("CONFIRM", join=True, speed=30)
    probe.reveal()


def proposal(probe):
    before = stored(probe.folder)[1]
    probe.step("SPEAK", line=dict(seat=probe.view["seat"], kind="FREE", thread=None, words="Уточняю заклинание и его цель."), confirmed=True)
    after = stored(probe.folder)[1]
    assert after["actors"] == before["actors"] and after["party"] == before["party"]
    assert after["residents"] == before["residents"] and probe.view["answer"]["kind"] == "ASK"


def cast(probe, seat):
    order = "HEALING_WORD:p2" if seat == "p1" else "FIRE_BOLT:resident:second"
    assert order in probe.view["battle"]["legal"]
    for invalid in (("HEALING_WORD:p3", "FIRE_BOLT:resident:opening") if seat == "p1" else ("FIRE_BOLT:p1", "HEALING_WORD:p1")):
        probe.reject("BATTLE", order=invalid)
    probe.reject("BATTLE", seat="p2" if seat == "p1" else "p1", order=order)
    proposal(probe)
    before = stored(probe.folder)[1]
    cmd = probe.step("BATTLE", order=order)
    probe.resume(cmd)
    after = stored(probe.folder)[1]
    decision = after["party"]["decisions"][-1]
    assert decision["owner"] == seat and decision["key"] == order
    assert decision["rolls"] and all(isinstance(face["result"], int) and 1 <= face["result"] <= face["sides"] for face in decision["rolls"])
    result = dict(owner=seat, order=order, rolls=decision["rolls"], hit=probe.view["battle"]["hit"], damage=probe.view["battle"]["damage"])
    if seat == "p1":
        check_healing(probe, before, after, decision, result)
    else:
        check_bolt(probe, before, after, result)
    return result


def check_healing(probe, before, after, decision, result):
    seat, old, actor, order = "p1", before["actors"]["p1"], after["actors"]["p1"], result["order"]
    assert pool(actor, "BONUS_ACTION") == pool(old, "BONUS_ACTION") - 1 and pool(actor, "ACTION") == pool(old, "ACTION")
    assert actor["slots"][0]["used"] == old["slots"][0]["used"] + 1
    assert after["residents"] == before["residents"]
    target = before["actors"]["p2"]
    healed = min(target["maxHp"] - target["currentHp"], sum(face["result"] for face in decision["rolls"]) + 3)
    assert [face["sides"] for face in decision["rolls"]] == [4, 4]
    assert probe.view["battle"]["healed"] == after["actors"]["p2"]["currentHp"] - target["currentHp"] == healed
    assert after["actors"]["p2"] == dict(target, currentHp=target["currentHp"] + healed)
    assert "CURE:p2" not in probe.view["battle"]["legal"]
    probe.reject("BATTLE", order="CURE:p2")
    probe.reject("BATTLE", order=order)
    assert "STRIKE:resident:opening" in probe.view["battle"]["legal"]
    probe.resume(probe.step("BATTLE", order="STRIKE:resident:opening"))
    assert stored(probe.folder)[1]["actors"][seat]["slots"] == actor["slots"]
    result.update(healed=healed, actionCost=0, bonusActionCost=1, slotCost=1, ordinaryAttackAfter=True)


def check_bolt(probe, before, after, result):
    old, actor, order = before["actors"]["p2"], after["actors"]["p2"], result["order"]
    assert pool(actor, "ACTION") == pool(old, "ACTION") - 1 and pool(actor, "BONUS_ACTION") == pool(old, "BONUS_ACTION")
    assert actor["slots"] == old["slots"] and isinstance(result["hit"], bool)
    assert after["actors"]["p1"] == before["actors"]["p1"]
    old_hp = before["residents"]["memories"]["SECOND"]["health"]["hp"]
    hp = after["residents"]["memories"]["SECOND"]["health"]["hp"]
    assert old_hp - hp == min(old_hp, result["damage"]) and after["residents"]["memories"]["OPENING"] == before["residents"]["memories"]["OPENING"]
    if not result["hit"]:
        assert result["damage"] == 0
    assert "FIRE_BOLT:resident:second" not in probe.view["battle"]["legal"]
    probe.reject("BATTLE", order=order)
    result.update(actionCost=1, bonusActionCost=0, slotCost=0)


def encounter(probe):
    completed = {}
    for _ in range(32):
        probe.reveal()
        battle = probe.view["battle"]
        assert not battle["ended"] and {member["id"] for member in battle["members"]} == {"p1", "p2", "resident:opening", "resident:second"}
        if battle["reaction"]:
            probe.step("REACT", accept=False)
        elif battle["next"] == "npc":
            probe.step("NPC_STEP")
        elif battle["next"] not in completed:
            completed[battle["next"]] = cast(probe, battle["next"])
        else:
            probe.step("BATTLE", order="END_TURN")
        if len(completed) == 2:
            return completed
    raise AssertionError("Natural initiative did not reach both casters within the bounded smoke")


def continuation(probe):
    before = copy.deepcopy(probe.view)
    rows, payload = stored(probe.folder)
    cmd = probe.step("CONTINUE")
    assert probe.view == dict(before, revision=before["revision"] + 1)
    probe.resume(cmd)
    after, current = stored(probe.folder)
    assert all(current[key] == value for key, value in payload.items() if key != "base")
    assert after[:-1] == rows and after[-1][0] == rows[-1][0] and after[-1][1] != rows[-1][1]
    assert len({row[1] for row in after}) == 2


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit("Usage: python3 -B campaign-spells.py DIST NEW_EMPTY_OUTPUT_PATH (assertions required)")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    with HTTPServer(("127.0.0.1", 0), Model) as model:
        model.calls = []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = dict(os.environ, AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="isolated-spell-test", AETHERION_RECALL="0")
        env.pop("AETHERION_AI_KEY_FILE", None)
        probe = SpellProbe(home, root, env, model)
        setup(probe)
        casts = encounter(probe)
        continuation(probe)
        rows, payload = stored(root)
        assert [row[2:6] for row in rows] == probe.events
        assert len({row[0] for row in rows}) == 1 and len({row[1] for row in rows}) == 2
        assert payload["spells"] == {"p1": [WORD], "p2": [BOLT]} and payload["prepared"] == ["p1"]
        with database(root) as db:
            triggers = db.execute("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'immutable_%'").fetchall()
            assert all(any(name[0] == "immutable_" + table + "_" + action for name in triggers) for table in TABLES for action in ("update", "delete"))
        digest = hashlib.sha256(json.dumps(history(root), sort_keys=True).encode()).hexdigest()
        result = dict(status="PASS", subject="real compiled spell campaign and read-only SQLite history", casts=casts,
                      revisions=len(rows), sessions=2, historySha256=digest, modelCalls=model.calls,
                      initiative=payload["party"]["initiative"], foreignKeyViolations=0, immutableTables=list(TABLES), freshJvmEveryCall=True,
                      limitation="Fixture model; natural dice, no guaranteed hit or positive healing; no browser or human-table acceptance")
        (root / "proof.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
        (root / "views.json").write_text(json.dumps(probe.views, ensure_ascii=False) + "\n")
        print(json.dumps(result, ensure_ascii=False))
        model.shutdown()


if __name__ == "__main__":
    main()
