"""Verify a real Pilot distribution, CPU embeddings and sqlite-vec with a local recording story port."""
import json
import os
import runpy
from pathlib import Path
import shlex
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import uuid
from http.server import BaseHTTPRequestHandler, HTTPServer

witness_source = runpy.run_path(str(Path(__file__).with_name("campaign-group.py")))["witness_source"]
HOME = Path(sys.argv[1]).resolve(strict=True)
ROOT = Path(tempfile.mkdtemp(prefix="aetherion-recall-"))
print("Retained isolated campaigns", ROOT, flush=True)
seen = []
runtime_home = None
promise = "Мы пообещали лодочнику вернуться к рассвету."
distractor = "На стеллаже библиотеки лежит медный ключ."
agreement = "Пёстрый причал закрыт. Ждём лодку у водомера."
confirmation = "Договорились. Лодка будет у водомера."


class Story(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        assert self.path == "/v1/chat/completions"
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        seen.append(context := json.loads(request["messages"][1]["content"]))
        schema = request["response_format"]["json_schema"]
        if schema["name"] == "ARCHITECT":
            result = dict(personRole='Путешественница', secondRole="", thirdRole="",
                          place="Порт", person="Лия", need="Дорога", opening="Туман", central="Маяк", side="Мост",
                          secondPerson="", secondNeed="", thirdPerson="", thirdNeed="",
                          pastWitness="OPENING", pastHours="12", pastAccount="Я видела туман над водой.")
        elif schema["name"] == "ACCOUNT_REVIEW":
            result = witness_source(context, schema, context["current"])
        elif context["current"]["kind"] == "QUESTION":
            result = dict(kind="ANSWER", reply="Смотрим журнал.", development="")
        else:
            # Record a distinct consequence from the world rather than echoing the player's line.
            reply = confirmation if context["current"]["words"] == agreement else "Вокруг тихо."
            result = dict(kind="SCENE", reply=reply, development="Время идёт.")
        result = {key: result[key] for key in schema["schema"]["properties"]}
        output = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(result)}}]}
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(output).encode())


def command(verb, inputs, *, recall=True, expected_issue=None):
    global revision
    env = dict(os.environ, AETHERION_AI_PORT=str(server.server_port), AETHERION_RECALL="1" if recall else "0")
    env.pop("AETHERION_AI_KEY_FILE", None)
    if runtime_home is not None:
        env["JAVA_OPTS"] = env.get("JAVA_OPTS", "") + " " + shlex.quote("-Duser.home=" + str(runtime_home))
    request = dict(operation=uuid.uuid4().hex, expected=revision, seat=seat, verb=verb, input=inputs)
    output = subprocess.run([HOME / "bin/server-app", "--campaign", "data/catalog-v2.sqlite", directory],
                            input=json.dumps(request).encode(), cwd=HOME, timeout=60, env=env, capture_output=True)
    assert output.returncode == 0, (verb, output.returncode)
    diagnostics = [line for line in output.stderr.decode().splitlines() if line.startswith("EPISODE_RECALL")]
    expected = [] if expected_issue is None else ["EPISODE_RECALL status=DEGRADED reason=" + expected_issue]
    assert diagnostics == expected, (diagnostics, expected)
    assert b"private worker text" not in output.stderr, "worker stderr must remain private"
    assert output.stdout.count(b"\n") == 1, "CLI stdout must remain a single response"
    response = json.loads(output.stdout)
    assert response["status"] == 200, (verb, response["status"])
    revision += 1
    assert response["view"]["revision"] == revision


def speak(words, kind="FREE", recall=True, expected_issue=None):
    line = {"seat": seat, "kind": kind, "words": words, "thread": None}
    command("SPEAK", dict(line=line, confirmed=True), recall=recall, expected_issue=expected_issue)


def ask(enabled=True, expected_issue=None):
    speak("Что мы обещали перевозчику?", "QUESTION", enabled, expected_issue)
    return [x["hero"]["words"] for x in seen[-1].get("recalled", [])]


def unavailable_runtime(reason):
    """Retained synthetic failures only; never alter the user's installed runtime."""
    user_home = ROOT / "runtime-failures" / reason
    root = user_home / ".local/share/Aetherion/pilot-v2"
    artifacts = {
        "VECTOR_LIBRARY_UNAVAILABLE": "sqlite-vec/0.1.9/linux-x86_64/vec0.so",
        "PYTHON_UNAVAILABLE": "minilm-e8f8c21/cpu/bin/python",
        "MODEL_UNAVAILABLE": "minilm-e8f8c21/model.onnx",
        "TOKENIZER_UNAVAILABLE": "minilm-e8f8c21/tokenizer.json",
    }
    for key, relative in artifacts.items():
        if key == reason:
            continue
        target = root / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        if key == "PYTHON_UNAVAILABLE":
            target.write_text("#!/bin/sh\nprintf 'private worker text\\n' >&2\nexit 23\n")
            target.chmod(0o700)
        elif key == "VECTOR_LIBRARY_UNAVAILABLE" and reason == "SEARCH_FAILED":
            shutil.copyfile(Path.home() / ".local/share/Aetherion/pilot-v2" / relative, target)
        else:
            target.write_text("Retained failure fixture; not a model or library")
    return user_home


with HTTPServer(("127.0.0.1", 0), Story) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    scopes = set()
    for name in ("first", "second"):
        directory, revision, seat = ROOT / name, 0, "p1"
        group = [dict(seat=who, character=who, basis="ROGUE", skin=None) for who in ("p1", "p2")]
        command("CREATE", dict(starter=seat, heroes=group, premise="Город на воде"))
        command("ACCEPT", {})
        speak(promise if name == "first" else distractor)
        for i in range(6):
            speak(f"Я разглядываю книжный шкаф номер {i + 1}.")
        assert ask() == ([promise] if name == "first" else []), "old scene must be selected by meaning in its own campaign"
        assert not ask(False), "disabled recall must preserve ordinary play"
        if name == "first":
            command("PASS", {"next": "p2"})
            seat = "p2"
            command("REVEAL", {})
            assert ask() == [promise], "a shared scene is public and indexed separately for the second viewer"
        with sqlite3.connect((directory / "campaign.sqlite").as_uri() + "?mode=ro", uri=True) as db:
            [(game_id,)] = db.execute("SELECT game_id FROM campaign_identity").fetchall()
            assert game_id not in scopes and len(game_id) == 32
            scopes.add(game_id)
        with sqlite3.connect((directory / "episode-index.sqlite").as_uri() + "?mode=ro", uri=True) as db:
            assert db.execute("SELECT DISTINCT campaign FROM episodes").fetchall() == [(game_id,)]
            rows = db.execute("SELECT observer, length(vector), typeof(vector) FROM episodes ORDER BY observer").fetchall()
            assert rows == [(s, 1536, "blob") for s in (["p1", "p2"] if name == "first" else ["p1"])], rows
        assert promise.encode() not in (directory / "episode-index.sqlite").read_bytes()
    # The second campaign has old public history, so these are runtime failures rather than no-history no-ops.
    for reason in ("VECTOR_LIBRARY_UNAVAILABLE", "PYTHON_UNAVAILABLE", "MODEL_UNAVAILABLE",
                   "TOKENIZER_UNAVAILABLE", "SEARCH_FAILED"):
        runtime_home = unavailable_runtime(reason)
        assert not ask(expected_issue=reason), "recall degradation must preserve ordinary play"
        assert not ask(False), "explicitly disabled recall must stay quiet even with a broken runtime"
    runtime_home = None
    # A public agreement in the middle of the chronicle must survive a handoff and a full JVM restart.
    speak(agreement, recall=False)
    for i in range(8):
        speak(f"Прохожу вдоль канала, пролёт {i + 1}.", recall=False)
    command("PASS", {"next": "p2"}, recall=False)
    seat = "p2"
    command("REVEAL", {}, recall=False)
    command("CONTINUE", {}, recall=False)
    for reason in (None, "VECTOR_LIBRARY_UNAVAILABLE"):
        runtime_home = unavailable_runtime(reason) if reason else None
        speak("Что произошло с местом встречи ПЕСТРЫЙ ПРИЧАЛ?", "QUESTION", bool(reason), reason)
        question = seen[-1]
        assert not question.get("recalled")
        assert all(x["hero"]["words"] != agreement for x in question["recent"])
        [evidence] = question["continuity"]["evidence"]
        assert evidence["position"] == 8 and evidence["intention"]["seat"] == "p1"
        assert evidence["intention"]["words"] == agreement
        assert evidence["outcome"]["reply"] == confirmation
        assert promise not in json.dumps(question, ensure_ascii=False)
    server.shutdown()
print("PASS real JDBC, sqlite-vec, MiniLM, RU paraphrase, campaign/seat separation, quiet normal states, safe runtime degradation, middle-history handoff")
