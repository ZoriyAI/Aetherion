#!/usr/bin/env python3
"""Three distinct L1 heroes, real packaged JVM/SQLite, reaction and restart proof.

Usage: python3 -B campaign-three-battle.py DIST NEW_OUTPUT
Both player and model controllers are SCRIPTED. No live AI, browser, physical
phone or human acceptance. No fixed dice, HP/level edits, Gradle or deletion.
Existing campaign harnesses supply transport, sheets and read-only assertions.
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

HERE = Path(__file__).parent
growth = runpy.run_path(str(HERE / "campaign-growth.py"))
stored, database, write = (growth[k] for k in ("stored", "database", "write"))
CLASSES = ("FIGHTER", "BARBARIAN", "MONK")
NAMES = ("Велена", "Торен", "Сая")
PREMISE = "Три путника пришли в соляной двор. Мы хотим испытать себя в добровольной дружеской схватке, а затем найти собственный путь через город."
DUEL = "Рада, вызываем тебя на дружескую схватку втроём, без намерения убивать."
AFTER = "После схватки предлагаю проверить старый колокол и спросить жителей, кому нужна наша помощь."


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        return

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = request["response_format"]["json_schema"]
        context = json.loads(request["messages"][1]["content"])
        role = schema["name"]
        self.server.calls.append(role)
        try:
            if role == "ARCHITECT":
                answer = dict(personRole='Смотрительница двора', secondRole="", thirdRole="",
                              place="Соляной двор", person="Рада", need="Починить ворота",
                              opening="Рада складывает верёвки у пустых ворот.", central="Осмотреть ворота",
                              side="Проверить старый колокол", secondPerson="", secondNeed="",
                              thirdPerson="", thirdNeed="", pastWitness="OPENING", pastHours="12",
                              pastAccount="Вчера петля ворот треснула на ветру.")
            elif role == "ACTIVITY":
                answer = dict(kind="DUEL" if context["current"] == DUEL else "NONE", reply="")
                assert answer["kind"] == "NONE" or answer["kind"] in context["activities"]
            elif role == "TACTIC":
                battle = context["battle"]
                assert battle["next"] == "npc", "Provider attempted to choose a hero action"
                legal = battle["legal"]
                if battle["reaction"] and self.server.crossing:
                    choice = "DECLINE"
                elif self.server.finishing:
                    choice = "TRUCE"
                elif self.server.retreats == 0 and "RETREAT:p1" in legal:
                    choice = "RETREAT:p1"
                    self.server.retreats += 1
                else:
                    choice = "END_TURN"
                assert choice in legal, (choice, legal)
                answer = dict(order=choice)
            else:
                assert role == "GM" and context["current"]["words"] == AFTER, role
                answer = dict(kind="SCENE", reply="У старого колокола видны следы свежего ремонта.",
                              development="Жители оставили рядом верёвку и инструменты для осмотра.")
            props = schema["schema"]["properties"]
            answer = {k: answer[k] for k in props}
            assert set(answer) == set(schema["schema"]["required"])
            assert all("enum" not in props[k] or v in props[k]["enum"] for k, v in answer.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            self.send_response(500)
            body = b"Three-player scripted provider failed; see proof.json"
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def state(p):
    return stored(p.folder)[1]


def replay(p, command=None):
    before = copy.deepcopy(stored(p.folder))
    p.checkpoint(command)
    assert stored(p.folder) == before, "Fresh JVM changed persisted state or event trail"


def reveal(p, report):
    if p.view["phase"] == "HANDOFF":
        report["handoffs"] += 1
        assert set(p.view) == {"phase", "revision", "seat"}, "Private data exposed under phone cover"
        replay(p)
        p.reveal()


def enter(p, report):
    p.say(DUEL)
    p.step("CONFIRM", speed=30, opponents=["resident:opening"])
    for seat in ("p2", "p3"):
        assert p.view["seat"] == seat and p.view["phase"] == "HANDOFF"
        reveal(p, report)
        assert p.view["battle"] is None and state(p).get("party") is None
        if seat == "p2":
            replay(p)
        p.step("CONFIRM", join=True, speed=30)
    reveal(p, report)
    members = p.view["battle"]["members"]
    assert {m["id"] for m in members} == {"p1", "p2", "p3", "resident:opening"}
    assert all(set(m) == {"id", "name", "x", "y", "down", "prone"} for m in members)
    assert "initiative" not in p.view["battle"]
    initiative = state(p)["party"]["initiative"]
    assert len(initiative) == 4 and all(f["sides"] == 20 and 1 <= f["result"] <= 20 for f in initiative)
    report["initiative"] = initiative
    replay(p)


def exercise(p, report):
    turns, reactions, attack = set(), [], None
    for _ in range(80):
        reveal(p, report)
        b = p.view["battle"]
        assert not b["ended"]
        if b["reaction"]:
            owner = b["acting"]
            assert b["next"] == owner == p.view["seat"] and owner in {"p1", "p2", "p3"}
            # First eligible response declines; second accepts an ordinary unarmed
            # opportunity attack; remaining responders decline. No die is selected.
            accept = len(reactions) == 1
            before = copy.deepcopy(state(p))
            other = next(s for s in ("p1", "p2", "p3") if s != owner)
            p.reject("REACT", seat=other, accept=accept)
            p.reject("BATTLE", order="END_TURN")
            replay(p)
            if not reactions:
                command = p.step("CONTINUE")
                replay(p, command)
                assert p.view["battle"] == b, "Second evening lost the pending reaction"
            command = p.step("REACT", accept=accept)
            after = state(p)
            decisions = after["party"]["decisions"][len(before["party"]["decisions"]):]
            assert len(decisions) == 1 and decisions[0]["owner"] == owner
            assert decisions[0]["key"] == ("ACCEPT" if accept else "DECLINE")
            assert bool(decisions[0]["rolls"]) is accept
            for seat, actor in before["actors"].items():
                expected = copy.deepcopy(actor)
                if seat == owner and accept:
                    reaction = next(r for r in expected["resources"] if r["pool"] == "REACTION")
                    assert reaction["left"] == 1
                    reaction["left"] = 0
                assert after["actors"][seat] == expected, "Reaction changed HP, other resources or another hero"
            for face in decisions[0]["rolls"]:
                assert 1 <= face["result"] <= face["sides"]
            replay(p, command)
            p.call(dict(command, input=dict(accept=not accept)), 409)
            p.resume(command)
            reactions.append(dict(seat=owner, accepted=accept, rolls=decisions[0]["rolls"]))
        elif b["next"] == "npc":
            p.step("NPC_STEP")
        else:
            owner = b["acting"]
            assert owner == p.view["seat"]
            turns.add(owner)
            # One actual player attack after the reaction queue has drained.
            strike = next((v for v in b["legal"] if v.startswith("STRIKE:")), None)
            if len(reactions) >= 3 and attack is None and strike:
                command = p.step("BATTLE", order=strike)
                decision = state(p)["party"]["decisions"][-1]
                assert decision["owner"] == owner and decision["key"] == strike and decision["rolls"]
                attack = copy.deepcopy(decision)
                replay(p, command)
                # A legal attack may naturally finish the encounter.
                if p.view["battle"]["ended"]:
                    break
            elif len(reactions) >= 3 and attack is None:
                approach = next((v for v in b["legal"] if v.startswith("APPROACH:")), None)
                p.step("BATTLE", order=approach or "END_TURN")
            else:
                p.step("BATTLE", order="END_TURN")
        if turns == {"p1", "p2", "p3"} and len(reactions) >= 3 and attack is not None:
            break
    assert turns == {"p1", "p2", "p3"}, turns
    assert len(reactions) == 3 and {r["seat"] for r in reactions} == turns, reactions
    assert any(r["accepted"] for r in reactions) and any(not r["accepted"] for r in reactions)
    assert attack is not None, "No ordinary player strike was reached after legal approaches"
    report.update(playerTurns=sorted(turns), reactions=reactions, playerAttack=attack)
    report["uncovered"].append("Natural critical hit, death saves, downed hero recovery, spell reactions and NPC harm to heroes were not targeted")


def cross_ally(p, report):
    """Keep the rolled initiative. Pause inside the ally's square and reopen both legs."""
    for _ in range(4):
        reveal(p, report)
        battle = p.view["battle"]
        if battle["next"] == "p1":
            break
        if battle["next"] == "npc":
            p.step("NPC_STEP")
        else:
            p.step("BATTLE", order="END_TURN")
    assert battle["acting"] == "p1" and p.view["seat"] == "p1"
    key = "CROSS_S_S"
    route = next(o for o in battle["crossOptions"] if o["order"] == key)
    assert route == dict(order=key, cost=10, via="p2", reactors=["resident:opening"])
    p.reject("BATTLE", order="CROSS_S_N")
    command = p.step("BATTLE", order=key)
    paused = p.view["battle"]
    assert paused["reaction"] and paused["next"] == "npc" and "crossOptions" not in paused
    replay(p, command)
    assert p.view["battle"] == paused
    resume = p.step("CONTINUE")
    replay(p, resume)
    assert p.view["battle"] == paused, "Second evening lost the intermediate square or reaction"
    response = p.step("NPC_STEP")
    replay(p, response)
    after = p.view["battle"]
    assert not after["reaction"] and after["acting"] == "p1"
    for view, y in ((battle, 0), (paused, 5), (after, 10)):
        points = {m["id"]: (m["x"], m["y"]) for m in view["members"]}
        assert points["p1"] == (0, y) and points["p2"] == (0, 5)
    decisions = state(p)["party"]["decisions"][-2:]
    assert [d["key"] for d in decisions] == [key, "DECLINE"] and not any(d["rolls"] for d in decisions)
    report["crossing"] = dict(status="PASS", route=route, resumed=True)


def compass(p, report):
    """Exercise a legal non-provoking step, then reopen the journal before negotiating."""
    reveal(p, report)
    battle = p.view["battle"]
    if battle["ended"]:
        report["compass"] = {"status": "BLOCKED", "reason": "Encounter ended on the strike"}
        return
    seat = battle["next"]
    assert seat == p.view["seat"]

    def point():
        member = next(m for m in p.view["battle"]["members"] if m["id"] == seat)
        return member["x"], member["y"]

    before = point()
    option = next(o for o in battle["stepOptions"] if not o["reactors"])
    key = option["order"]
    assert key in battle["legal"] and option["cost"] == 5
    command = p.step("BATTLE", order=key)
    after = point()
    direction = key.removeprefix("STEP_")
    dx = ("E" in direction) - ("W" in direction)
    dy = ("S" in direction) - ("N" in direction)
    assert after == (before[0] + 5 * dx, before[1] + 5 * dy)
    replay(p, command)
    assert after == point()
    report["compass"] = dict(status="PASS", seat=seat, before=before, after=after, option=option)


def finish(p, report):
    p.model.finishing = True
    for _ in range(32):
        reveal(p, report)
        b = p.view["battle"]
        if b["ended"]:
            break
        if b["reaction"]:
            p.step("REACT", accept=False)
        elif b["next"] == "npc":
            p.step("NPC_STEP")
        else:
            p.step("BATTLE", order="END_TURN")
    assert p.view["battle"]["ended"], "Encounter did not close after all legal turn endings"
    report["outcome"] = p.view["battle"]["outcome"]
    replay(p)
    p.seat("p1")
    old = copy.deepcopy(state(p))
    p.say(AFTER)
    assert p.view["answer"]["kind"] == "SCENE" and p.view["pending"] is None
    assert state(p)["actors"] == old["actors"]
    assert state(p)["base"]["story"]["history"][-1]["hero"]["words"] == AFTER
    replay(p)
    report["continuedFreeScene"] = True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda v: Path(v).resolve())
    parser.add_argument("new_output", type=lambda v: Path(v).resolve())
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--crossing", action="store_true", help="Test crossing an ally with a second-leg interruption")
    modes.add_argument("--compass", action="store_true", help="Check a manual step after the ordinary strike")
    args = parser.parse_args()
    assert __debug__, "Run without -O"
    home, root = args.dist, args.new_output
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", playerController="SCRIPTED", classes=CLASSES,
                  scope="PACKAGED_JVM_STREAM_SQLITE", distribution=str(home), handoffs=0, uncovered=[],
                  limitation="No live AI, browser rendering, physical phone or human acceptance; no forced RNG or SQL writes",
                  jars={f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.calls, model.failures, model.retreats, model.finishing = [], [], 0, False
        model.crossing = args.crossing
        if args.crossing:
            model.retreats = 1
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_RECALL="0",
                   AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-three-battle")
        threading.Thread(target=model.serve_forever, daemon=True).start()
        try:
            p = growth["setup"](home, root / "campaign", env, model, CLASSES, names=NAMES, premise=PREMISE)
            enter(p, report)
            if args.crossing:
                cross_ally(p, report)
            else:
                exercise(p, report)
            if args.compass:
                compass(p, report)
            finish(p, report)
            rows, final = stored(p.folder)
            assert [r[2:6] for r in rows] == p.events
            assert [r[2] for r in rows] == list(range(1, len(rows) + 1))
            assert len({r[3] for r in rows}) == len(rows) and len({r[0] for r in rows}) == 1
            assert len({r[1] for r in rows}) == 2
            assert final["base"]["story"]["group"]["premise"] == PREMISE, "Original player premise changed"
            report.update(status="PASS", events=len(rows), sessions=2, gameId=rows[0][0], revision=p.view["revision"],
                          processRestarts=p.restarts, streamProcesses=p.process_count, actors=final["actors"],
                          decisions=final["party"]["decisions"], preservedPremise=True)
        except Exception as error:
            report.update(status="FAIL", error=type(error).__name__ + ": " + str(error))
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
        finally:
            if hasattr(model, "active"):
                write(model.active.folder / "views.json", model.active.views)
                model.active.restart()
            report.update(modelCalls=model.calls, providerFailures=model.failures)
            if args.compass and report.get("compass", {}).get("status") == "BLOCKED" and report["status"] == "PASS":
                report["status"] = "BLOCKED"
            if model.failures:
                report["status"] = "FAIL"
            write(root / "proof.json", report)
            model.shutdown()
    print(json.dumps(report, ensure_ascii=False), flush=True)
    raise SystemExit(0 if report["status"] == "PASS" else 1)


if __name__ == "__main__":
    main()
