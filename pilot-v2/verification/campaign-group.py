"""Compiled-server group encounter proof; no Gradle, browser or real model required.
Usage: python3 -B verification/campaign-group.py DIST NEW_EMPTY_OUTPUT_PATH
All calls start a fresh JVM. Synthetic model input and retained saves are isolated.
"""

import json
import os
import sqlite3
import subprocess
import sys
import threading
from contextlib import closing
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


def witness_source(context, schema, words, *, stage="SOURCE", source="OTHER"):
    assert stage in ("SOURCE", "CONFIRM") and source in ("OTHER", "PAST"), "WITNESS_REVIEW_MODE"
    assert type(words) is str and words.strip(), "WITNESS_REVIEW_WORDS"
    assert context == dict(current=words), "WITNESS_REVIEW_EXACT_INPUT"
    choices = ["PAST", "PRESENT", "OTHER"] if stage == "SOURCE" else ["PAST", "OTHER"]
    assert schema["name"] == "ACCOUNT_REVIEW" and schema["strict"] is True, "WITNESS_REVIEW_FORMAT"
    assert schema["schema"] == dict(type="object", properties=dict(source=dict(type="string", enum=choices)),
                                    required=["source"], additionalProperties=False), "WITNESS_REVIEW_SCHEMA"
    return dict(source=source)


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
                          place="Соляной двор", person="Рада", need="Починить ворота",
                          opening="Во дворе тихо.", central="Найти лодку", side="Починить сеть",
                          secondPerson="Ян", secondNeed="Вернуть письмо", thirdPerson="", thirdNeed="",
                          pastWitness="OPENING", pastHours="12", pastAccount="Я видела сломанную петлю ворот.")
        elif schema["name"] == "ACTIVITY":
            answer = dict(kind="DUEL_OPENING", reply="")
        else:
            assert schema["name"] == "TACTIC", schema["name"]
            acting = context["battle"]["acting"]
            assert acting in ("resident:opening", "resident:second"), acting
            retreat = acting == "resident:opening" and context["battle"]["distance"] == 5
            answer = dict(order="RETREAT:p1" if retreat and "RETREAT:p1" in context["battle"]["legal"] else "END_TURN")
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


def database(folder):
    return sqlite3.connect((folder / "campaign.sqlite").as_uri() + "?mode=ro", uri=True)


def stored(folder):
    with closing(database(folder)) as db:
        assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        rows = db.execute("SELECT game_id, session_id, revision, operation, seat, verb, world_minute "
                          "FROM campaign_event_trail ORDER BY revision").fetchall()
        payload = json.loads(db.execute("SELECT payload FROM campaign_saves").fetchone()[0])
        return rows, payload


class Probe:
    def __init__(self, home, folder, env, model):
        self.home, self.folder, self.env, self.model = home, folder, env, model
        self.views = []
        self.response, self.events = dict(view=dict(revision=0, seat="p1")), []

    @property
    def view(self):
        return self.response["view"]

    @staticmethod
    def request_bytes(payload):
        # Match JSON.stringify on the phone; ASCII-escaping Cyrillic can triple the frame size.
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(body) > 65536:
            raise ValueError(f"campaign request is {len(body)} bytes, maximum 65536")
        return body

    def call(self, payload, expected=200):
        result = subprocess.run([str(self.home / "bin/server-app"), "--campaign", "data/catalog-v2.sqlite", str(self.folder)],
                                cwd=self.home, env=self.env, input=self.request_bytes(payload), capture_output=True,
                                check=True, timeout=50)
        data = json.loads(result.stdout)
        assert data["status"] == expected, (
            payload.get("verb"), expected, data, result.stderr.decode(errors="replace"),
        )
        if expected != 200:
            assert data == dict(status=expected, view=None)
        return data

    def command(self, verb, seat=None, **inputs):
        revision = self.view["revision"]
        cmd = dict(expected=revision, operation=f"{revision + 1:032x}", seat=seat or self.view["seat"], verb=verb, input=inputs)
        if "gameId" in self.response:
            cmd["gameId"] = self.response["gameId"]
        return cmd

    def step(self, verb, **inputs):
        cmd = self.command(verb, **inputs)
        self.response = self.call(cmd)
        assert self.view["revision"] == cmd["expected"] + 1
        if verb == "SPEAK" or self.views:
            self.views.append(dict(verb=verb, input=inputs, response=self.response))
        self.events.append((self.view["revision"], cmd["operation"], cmd["seat"], verb))
        return cmd

    def resume(self, replay=None):
        before, calls = stored(self.folder), list(self.model.calls)
        assert self.call({}) == self.response
        if replay is not None:
            assert self.call(replay) == self.response
        assert stored(self.folder) == before and self.model.calls == calls

    def reject(self, verb, seat=None, **inputs):
        before, calls = stored(self.folder), list(self.model.calls)
        self.call(self.command(verb, seat, **inputs), 400)
        self.resume()
        assert stored(self.folder) == before and self.model.calls == calls

    def reveal(self):
        if self.view["phase"] != "HANDOFF":
            return
        assert self.view == dict(phase="HANDOFF", revision=self.view["revision"], seat=self.view["seat"])
        self.resume()
        self.reject("BATTLE", order="END_TURN")
        self.reject("CONTINUE")
        calls = list(self.model.calls)
        reveal = self.step("REVEAL")
        self.resume(reveal)
        assert self.model.calls == calls and self.view["phase"] == "PLAY"


def setup(probe):
    heroes = [dict(seat=seat, character=seat, basis="FIGHTER", skin=None) for seat in ("p1", "p2", "p3")]
    probe.step("CREATE", starter="p1", heroes=heroes, premise="Спор у ворот соляного двора")
    probe.step("ACCEPT")
    sheet = dict(strength=10, dexterity=14, constitution=14, intelligence=10, wisdom=12, charisma=8,
                 classSkills=["PERCEPTION", "SURVIVAL"], background="SOLDIER", expertise=[],
                 armor="CHAIN_MAIL", shield=True, defense="STANDARD", order="NONE")
    for seat in ("p1", "p2", "p3"):
        if probe.view["seat"] != seat:
            probe.step("PASS", next=seat)
            probe.reveal()
        probe.step("SHEET", **sheet)
    outsider = stored(probe.folder)[1]["actors"]["p3"]
    probe.step("PASS", next="p1")
    probe.reveal()
    probe.step("SPEAK", line=dict(seat="p1", kind="FREE", thread=None, words="Вызываю Раду на поединок."), confirmed=True)
    assert probe.view["activity"]["person"] == "Рада"
    probe.step("CONFIRM", speed=30, opponents=["resident:opening", "resident:second"])
    assert probe.view["phase"] == "HANDOFF" and probe.view["seat"] == "p2"
    probe.reveal()
    assert probe.view["battle"] is None and stored(probe.folder)[1].get("party") is None
    probe.step("CONFIRM", join=True, speed=30)
    assert probe.view["phase"] == "HANDOFF" and probe.view["seat"] == "p3"
    probe.reveal()
    assert probe.view["battle"] is None and stored(probe.folder)[1].get("party") is None
    probe.step("CONFIRM", join=False)
    probe.reveal()
    return outsider


def battle(probe):
    group = probe.view["battle"]
    assert {member["id"] for member in group["members"]} == {"p1", "p2", "resident:opening", "resident:second"}
    for member in group["members"]:
        assert set(member) == {"id", "name", "x", "y", "down", "prone"}
    assert "initiative" not in group
    assert probe.view["seat"] != "p3" and group["acting"] != "p3"
    return group


def continue_reaction(probe):
    before = dict(probe.view)
    rows, payload = stored(probe.folder)
    cmd = probe.step("CONTINUE")
    assert probe.view == dict(before, revision=before["revision"] + 1)
    probe.resume(cmd)
    after, current = stored(probe.folder)
    assert all(current[key] == value for key, value in payload.items() if key != "base")
    assert after[:-1] == rows and after[-1][0] == rows[-1][0] and after[-1][1] != rows[-1][1]
    assert len({row[1] for row in after}) == 2


def encounter(probe):
    initial = battle(probe)
    points = {member["id"]: (member["x"], member["y"]) for member in initial["members"]}
    for seat in ("p1", "p2"):
        assert max(abs(a - b) for a, b in zip(points[seat], points["resident:opening"])) == 5
    probe.reject("BATTLE", seat="p3", order="END_TURN")
    reactions, humans, residents = [], set(), set()
    for _ in range(22):
        probe.reveal()
        group = battle(probe)
        if group["reaction"]:
            assert len(reactions) < 2
            reactions.append(group["acting"])
            assert group["next"] == group["acting"] == probe.view["seat"]
            if len(reactions) == 1:
                continue_reaction(probe)
            cmd = probe.step("REACT", accept=len(reactions) == 2)
            probe.resume(cmd)
            if len(reactions) == 2:
                moved = stored(probe.folder)[1]["party"]
        elif group["next"] == "npc":
            residents.add(group["acting"])
            probe.step("NPC_STEP")
        else:
            assert group["next"] == group["acting"] == probe.view["seat"]
            humans.add(group["acting"])
            probe.step("BATTLE", order="END_TURN")
        if len(reactions) == 2 and humans == {"p1", "p2"} and residents == {"resident:opening", "resident:second"}:
            break
    assert len(reactions) == 2 and set(reactions) == {"p1", "p2"}, reactions
    assert humans == {"p1", "p2"} and residents == {"resident:opening", "resident:second"}
    verify_reactions(probe, reactions, points, moved)
    return reactions, humans, residents


def verify_reactions(probe, reactions, points, moved):
    faces = stored(probe.folder)[1]["party"]["initiative"]
    assert reactions == sorted(("p1", "p2"), key=lambda seat: (-faces[int(seat[1]) - 1]["result"], seat))
    probe.reveal()
    final = battle(probe)
    assert final["reaction"] is False
    opening = next(member for member in final["members"] if member["id"] == "resident:opening")
    after = (opening["x"], opening["y"])
    assert after == points["resident:opening"] if opening["down"] else max(abs(a - b) for a, b in zip(after, points["p1"])) > 5
    assert [decision["key"] for decision in moved["decisions"] if decision["key"] in ("ACCEPT", "DECLINE")] == ["DECLINE", "ACCEPT"]


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit("Usage: python3 -B campaign-group.py DIST NEW_EMPTY_OUTPUT_PATH (assertions required)")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    with HTTPServer(("127.0.0.1", 0), Model) as model:
        model.calls = []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = dict(os.environ, AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="isolated-group-test", AETHERION_RECALL="0")
        env.pop("AETHERION_AI_KEY_FILE", None)
        probe = Probe(home, root, env, model)
        outsider = setup(probe)
        reactions, humans, residents = encounter(probe)
        rows, payload = stored(root)
        assert [row[2:6] for row in rows] == probe.events
        assert len({row[0] for row in rows}) == 1 and len({row[1] for row in rows}) == 2
        assert all(row[6] == 0 for row in rows) and model.calls[:2] == ["ARCHITECT", "ACTIVITY"]
        assert [row[5] for row in rows].count("CONTINUE") == 1 and payload["actors"]["p3"] == outsider
        assert len(payload["party"]["challenge"]["heroes"]) == len(payload["party"]["challenge"]["opponents"]) == 2
        # Only the synthetic public responses produced above, never a real party save.
        (root / "views.json").write_text(json.dumps(probe.views, ensure_ascii=False) + "\n")
        report = dict(status="PASS", subject="compiled campaign group protocol and SQLite", reactions=reactions,
                      humanTurns=sorted(humans), npcTurns=sorted(residents), modelCalls=model.calls, revisions=len(rows),
                      limitation="Synthetic model; browser, physical phone, human play and full rules acceptance not exercised")
        (root / "proof.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
        print(json.dumps(report, ensure_ascii=False))
        model.shutdown()


if __name__ == "__main__":
    main()
