"""Verify a real Pilot distribution, CPU embeddings and sqlite-vec with a local recording story port."""
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import threading
import uuid
from http.server import BaseHTTPRequestHandler, HTTPServer

HOME = Path(sys.argv[1]).resolve(strict=True)
ROOT = Path(tempfile.mkdtemp(prefix="aetherion-recall-"))
print("Retained isolated campaigns", ROOT, flush=True)
seen = []
promise = "Мы пообещали лодочнику вернуться к рассвету."
distractor = "На стеллаже библиотеки лежит медный ключ."


class Story(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        assert self.path == "/v1/chat/completions"
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        seen.append(context := json.loads(request["messages"][1]["content"]))
        if request["response_format"]["json_schema"]["name"] == "ARCHITECT":
            result = dict(place="Порт", person="Лия", need="Дорога", opening="Туман", central="Маяк", side="Мост")
        elif context["current"]["kind"] == "QUESTION":
            result = dict(kind="ANSWER", reply="Смотрим журнал.", development="")
        else:
            result = dict(kind="SCENE", reply=context["current"]["words"], development="Время идёт.")
        output = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(result)}}]}
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(output).encode())


def command(verb, inputs, *, recall=True):
    global revision
    env = dict(os.environ, AETHERION_AI_PORT=str(server.server_port), AETHERION_RECALL="1" if recall else "0")
    env.pop("AETHERION_AI_KEY_FILE", None)
    request = dict(operation=uuid.uuid4().hex, expected=revision, seat=seat, verb=verb, input=inputs)
    output = subprocess.check_output([HOME / "bin/server-app", "--campaign", "data/catalog-v2.sqlite", directory],
                                     input=json.dumps(request).encode(), cwd=HOME, timeout=60, env=env)
    response = json.loads(output)
    assert response["status"] == 200, (verb, response["status"])
    revision += 1
    assert response["view"]["revision"] == revision


def speak(words, kind="FREE", recall=True):
    line = {"seat": seat, "kind": kind, "words": words, "thread": None}
    command("SPEAK", dict(line=line, confirmed=True), recall=recall)


def ask(enabled=True):
    speak("Что мы обещали перевозчику?", "QUESTION", enabled)
    return [x["hero"]["words"] for x in seen[-1].get("recalled", [])]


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
    server.shutdown()
print("PASS real JDBC, sqlite-vec, MiniLM, RU paraphrase, old public scene, campaign and seat separation, disabled fallback")
