#!/usr/bin/env python3
"""Scripted table controller: 1–4 seats, real packaged JVM/SQLite, no paid inference.
Usage: JAVA_HOME=... python3 -B verification/campaign-table-bots.py DIST NEW_OUTPUT [--stream]
Synthetic players AND model provider; not human play, live-model or browser acceptance.
CLI calls use fresh JVMs; --stream reuses a JVM until the explicit evening restart.
"""
import hashlib
import json
import math
import os
import runpy
import select
import struct
import subprocess
import time
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

shared = runpy.run_path(str(Path(__file__).with_name("campaign-group.py")))
Probe, stored = shared["Probe"], shared["stored"]
witness_source = shared["witness_source"]
ORDINARY_QUESTIONS = ("Где находится водомер?", "Напомни мою помощь жителю у водомера.")
PREMISE = "Город на высоких мостах готовится к дождю. Мы хотим исследовать старый водомер без обязательного боя."
SHEET = dict(strength=10, dexterity=14, constitution=14, intelligence=10, wisdom=12, charisma=8,
             classSkills=["PERCEPTION", "SURVIVAL"], background="SOLDIER", expertise=[],
             armor="CHAIN_MAIL", shield=True, defense="STANDARD", order="NONE")

class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = request["response_format"]["json_schema"]
        context = json.loads(request["messages"][1]["content"])
        role = schema["name"]
        self.server.calls.append(role)
        try:
            if role == "ARCHITECT":
                answer = dict(personRole='Смотритель водомера', secondRole="", thirdRole="",
                              place="Двор водомера", person="Эрн", need="Сверить отметки воды",
                              opening="У водомера лежат мокрые верёвки.", central="Найти лодку", side="Осмотреть мельницу",
                              secondPerson="", secondNeed="", thirdPerson="", thirdNeed="",
                              pastWitness="OPENING", pastHours="12", pastAccount="Вода поднялась на одну отметку.")
            elif role == "ACTIVITY":
                words = context["current"]
                answer = dict(kind="AID_OPENING" if "помогаю" in words else "NONE", reply="")
                assert answer["kind"] == "NONE" or answer["kind"] in context["activities"], (role, answer["kind"])
            elif role == "CHECK":
                answer = dict(skill="PERCEPTION", ability="WIS", dc="13",
                              onSuccess="Виден смоляной след.", onFailure="Верёвка мокрая.")
            elif role == "ACCOUNT_REVIEW":
                assert context.get("current") in ORDINARY_QUESTIONS, "UNEXPECTED_WITNESS_QUESTION"
                assert getattr(self.server, "witness_question", None) is None, "REPEATED_WITNESS_SOURCE"
                answer = witness_source(context, schema, context["current"])
                self.server.witness_question = context["current"]
            else:
                assert role == "GM", role
                line = context["current"]
                if line["kind"] == "QUESTION":
                    assert line["words"] in ORDINARY_QUESTIONS, "UNEXPECTED_TABLE_QUESTION"
                    assert self.server.witness_question == line["words"], "MISSING_WITNESS_SOURCE"
                    assert "newsTopics" not in context, "NEWS_TOPICS_AFTER_OTHER"
                    self.server.witness_question = None
                    if "помощь" in line["words"]:
                        assert "MY_AID_AND_PURCHASES" in context["memoryTopics"]
                        answer = dict(kind="MY_AID_AND_PURCHASES", reply="", development="")
                    else:
                        answer = dict(kind="ANSWER", reply="Водомер находится во дворе.", development="")
                elif "узлом" in line["words"]:
                    answer = dict(kind="RULE", reply="Что различимо на верёвке?", development="")
                else:
                    answer = dict(kind="SCENE", reply="Дождь стучит по мостовой.", development="Прохожие укрывают инструменты.")
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert all("enum" not in props[key] or value in props[key]["enum"] for key, value in answer.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted table provider failed"
            self.send_response(500)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

class Table(Probe):
    def __init__(self, home, folder, env, model, *, stream_timeout_seconds=60):
        assert math.isfinite(stream_timeout_seconds) and stream_timeout_seconds > 0
        super().__init__(home, folder, env, model)
        self.stream_timeout_seconds = stream_timeout_seconds

    def restart(self):
        process = getattr(self, "process", None)
        if process is not None:
            process.stdin.close()
            try:
                try:
                    assert process.wait(timeout=15) == 0
                except subprocess.TimeoutExpired:
                    # Only this Table's child is stopped; never search by port or process name.
                    process.terminate()
                    try:
                        process.wait(timeout=15)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait(timeout=15)
                    raise
            finally:
                if process.poll() is not None:
                    process.stdout.close()
                    self.stderr.close()
                    self.process = None

    def read_exact(self, size, deadline):
        data = bytearray()
        while len(data) < size:
            remaining = deadline - time.monotonic()
            assert remaining > 0 and select.select([self.process.stdout], [], [], remaining)[0], "stream timeout"
            assert time.monotonic() < deadline, "stream timeout"
            part = os.read(self.process.stdout.fileno(), size - len(data))
            assert part, "stream closed before complete response"
            assert time.monotonic() < deadline, "stream timeout"
            data.extend(part)
        return bytes(data)

    def call(self, payload, expected=200):
        if not self.env.get("TABLE_BOTS_STREAM"):
            return super().call(payload, expected)
        body = self.request_bytes(payload)
        if getattr(self, "process", None) is None:
            self.process_count = getattr(self, "process_count", 0) + 1
            self.stderr = (self.folder / ("jvm-stream-" + str(self.process_count) + ".stderr")).open("ab")
            self.process = subprocess.Popen([str(self.home / "bin/server-app"), "--campaign-stream",
                                             "data/catalog-v2.sqlite", str(self.folder)], cwd=self.home,
                                            env=self.env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                            stderr=subprocess.DEVNULL if self.env.get("TABLE_BOTS_NO_RAW_DIAGNOSTICS") == "1" else self.stderr, bufsize=0)
            self.sequence = 0
        self.sequence += 1
        deadline = time.monotonic() + self.stream_timeout_seconds
        self.process.stdin.write(struct.pack(">II", self.sequence, len(body)) + body)
        self.process.stdin.flush()
        sequence, size = struct.unpack(">II", self.read_exact(8, deadline))
        assert sequence == self.sequence and 0 < size <= 262144
        data = json.loads(self.read_exact(size, deadline))
        assert data["status"] == expected, (payload.get("verb"), expected, data)
        if expected != 200:
            assert data == dict(status=expected, view=None)
        return data

    def seat(self, who):
        if self.view["seat"] != who:
            before = stored(self.folder)[1]
            self.step("PASS", next=who)
            assert self.view == dict(phase="HANDOFF", revision=self.view["revision"], seat=who)
            self.resume()
            # A hidden phone projection must not expose another hero or permit a move.
            self.reject("SPEAK", line=dict(seat=who, kind="QUESTION", thread=None, words="Где мы?"), confirmed=False)
            self.step("REVEAL")
            after = stored(self.folder)[1]
            assert before["actors"] == after["actors"] and before["minute"] == after["minute"]
            self.handoffs += 1
        assert self.view["phase"] == "PLAY" and self.view["seat"] == who

    def say(self, words, kind="FREE", thread=None):
        return self.step("SPEAK", line=dict(seat=self.view["seat"], kind=kind, thread=thread, words=words),
                         confirmed=kind != "QUESTION")

def campaign(home, folder, env, model, count):
    folder.mkdir(mode=0o700)
    p = model.active = Table(home, folder, env, model)
    p.handoffs, rolls = 0, []
    seats = ["p" + str(i) for i in range(1, count + 1)]
    heroes = [dict(seat=s, character="Испытатель " + s, basis="FIGHTER", skin=None) for s in seats]
    p.step("CREATE", starter="p1", heroes=heroes, premise=PREMISE)
    p.step("ACCEPT")
    for seat in seats:
        p.seat(seat)
        p.step("SHEET", **SHEET)
    for seat in seats:
        p.seat(seat)
        for thread in ("CENTRAL", "SIDE"):
            p.say("Я отказываюсь от предложенного пути и выбираю свой способ.", "DECLINE", thread)
        before = stored(folder)[1]
        calls = len(model.calls)
        p.say("Где находится водомер?", "QUESTION")
        assert model.calls[calls:] == ["ACCOUNT_REVIEW", "GM"], "ORDINARY_QUESTION_CALL_SEQUENCE"
        after = stored(folder)[1]
        assert before["actors"] == after["actors"] and before["minute"] == after["minute"]
        p.say(seat + ": сравниваю следы на мокрой верёвке с узлом, ничего не передвигая.")
        pending = stored(folder)[1]["base"]["plan"]
        assert pending["dc"] == 13
        p.resume()
        roll = p.step("ROLL")
        p.resume(roll)
        result = stored(folder)[1]["base"]["lastRoll"]
        assert result["dice"] == [result["roll"]] and 1 <= result["roll"] <= 20
        assert result["total"] == result["roll"] + 3 and result["success"] == (result["total"] >= 13)
        rolls.append(dict(seat=seat, **result))
    p.seat("p1")
    words = "Я помогаю Эрну разложить верёвки у водомера без платы."
    p.say(words)
    assert p.view["activity"]["kind"] == "AID"
    p.resume()
    p.step("CANCEL")
    p.say(words)
    aid = p.step("CONFIRM")
    p.resume(aid)
    before, payload = stored(folder)
    assert len({row[0] for row in before}) == len({row[1] for row in before}) == 1
    assert payload["base"]["story"]["group"]["premise"] == PREMISE
    declines = [row["hero"] for row in payload["base"]["story"]["history"] if row["hero"]["kind"] == "DECLINE"]
    assert {(row["seat"], row["thread"]) for row in declines} == {(s, t) for s in seats for t in ("CENTRAL", "SIDE")}
    # Explicitly end this evening and reopen through a separate JVM.
    p.restart()
    p.resume()
    continued = p.step("CONTINUE")
    p.resume(continued)
    rows, after = stored(folder)
    assert rows[:-1] == before and len({row[0] for row in rows}) == 1 and len({row[1] for row in rows}) == 2
    assert after["actors"] == payload["actors"] and after["minute"] == payload["minute"]
    calls = len(model.calls)
    p.say("Напомни мою помощь жителю у водомера.", "QUESTION")
    assert model.calls[calls:] == ["ACCOUNT_REVIEW", "GM"], "AID_QUESTION_CALL_SEQUENCE"
    assert "Эрн" in p.view["answer"]["reply"] and "разложить верёвки" in p.view["answer"]["reply"]
    p.resume()
    for seat in seats:
        p.seat(seat)
        assert stored(folder)[1]["actors"][seat] == payload["actors"][seat]
    p.restart()
    p.resume()
    p.restart()
    rows, final = stored(folder)
    assert [row[2:6] for row in rows] == p.events
    with shared["database"](folder) as db:
        aids = db.execute("SELECT helper_key,recipient_key,words FROM campaign_aid_trail").fetchall()
    assert aids == [("hero:p1", "resident:opening", words)]
    result = dict(status="PASS", seats=count, provider="SCRIPTED", playerController="SCRIPTED", scope="PACKAGED_JVM_STREAM" if env.get("TABLE_BOTS_STREAM") else "PACKAGED_JVM_CLI",
                  sessions=len({row[1] for row in rows}), revisions=len(rows), handoffs=p.handoffs, realChecks=count, rolls=rolls,
                  streamProcesses=getattr(p, "process_count", None),
                  perSeatDeclinedBothThreads=True, cancelledThenAcceptedAidExactlyOnce=True, secondEveningRecall=True,
                  gameId=rows[0][0], revision=p.view["revision"], modelCalls=list(model.calls),
                  limitation="No browser rendering, physical phone, live AI, human GM or human player acceptance")
    (folder / "views.json").write_text(json.dumps(p.views, ensure_ascii=False, indent=2) + "\n")
    (folder / "proof.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(result, ensure_ascii=False), flush=True)
    return result

def main():
    if not __debug__ or len(sys.argv) not in (3, 4) or (len(sys.argv) == 4 and sys.argv[3] != "--stream"):
        raise SystemExit("Usage: python3 -B campaign-table-bots.py DIST NEW_OUTPUT (assertions required)")
    home, root = (Path(value).resolve() for value in sys.argv[1:3])
    assert (home / "bin/server-app").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", playerController="SCRIPTED", tables=[],
                  distribution=str(home), jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.calls, model.failures = [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME") if key in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-table-bots", AETHERION_RECALL="0")
        if len(sys.argv) == 4:
            env["TABLE_BOTS_STREAM"] = "1"
        try:
            for count in (1, 2, 3, 4):
                model.calls = []
                report["tables"].append(campaign(home, root / ("seats-" + str(count)), env, model, count))
                (root / "proof.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
            assert not model.failures, model.failures
            report["status"] = "PASS"
        except Exception as error:
            report["status"], report["error"] = "FAIL", type(error).__name__ + ": " + str(error)
            (root / "failure.txt").write_text(traceback.format_exc())
            raise
        finally:
            if hasattr(model, "active"):
                model.active.restart()
            report["providerFailures"] = model.failures
            (root / "proof.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
            model.shutdown()

if __name__ == "__main__":
    main()
