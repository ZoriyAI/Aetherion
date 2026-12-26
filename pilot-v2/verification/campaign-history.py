"""Test the shipped campaign reader with two identical games and an optional older server.

Usage: python3 verification/campaign-history.py DIST NEW_OUTPUT_DIRECTORY [OLD_DIST]
The test director supplies only a synthetic world. Each call starts a fresh JVM.
"""

import hashlib
import json
import os
import sqlite3
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


class Architect(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert data["response_format"]["json_schema"]["name"] == "ARCHITECT"
        self.server.calls += 1
        world = dict(place="Солёная пристань", person="Рада", need="Починить шлюз",
                     opening="Ветер стих.", central="Найти лодку", side="Починить сети",
                     secondPerson="Ян", secondNeed="Найти товарища",
                     thirdPerson="", thirdNeed="")
        result = dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(world)))])
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())


def call(home, env, folder, payload, expected=200):
    response = subprocess.run(
        [str(home / "bin/server-app"), "--campaign", "data/catalog-v2.sqlite", str(folder)],
        cwd=home, env=env, input=json.dumps(payload).encode(), capture_output=True, check=True, timeout=50,
    )
    data = json.loads(response.stdout)
    assert data["status"] == expected, (folder.name, payload.get("verb"), data["status"])
    if expected != 200:
        assert data == {"status": expected, "view": None}
    return data


def operation(revision, verb, game_id=None, **inputs):
    # Intentionally reuse identical operation numbers across isolated games.
    data = dict(expected=revision, operation=f"{revision + 1:032x}", seat="p1", verb=verb, input=inputs)
    if game_id is not None:
        data["gameId"] = game_id
    return data


def read_history(folder):
    uri = (folder / "campaign.sqlite").as_uri() + "?mode=ro"
    with sqlite3.connect(uri, uri=True) as db:
        assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert db.execute("SELECT count(*) FROM campaign_game_lifetimes").fetchone() == (1,)
        return db.execute(
            "SELECT game_id, session_id, revision, verb, created_at, world_minute "
            "FROM campaign_event_trail ORDER BY revision"
        ).fetchall()


def check_pair(home, root, env, gm, create):
    left, right = root / "a", root / "b"
    a, b = (call(home, env, path, create) for path in (left, right))
    assert a["view"] == b["view"] and a["view"]["phase"] == "DRAFT" and a["view"]["revision"] == 1
    assert a["gameId"] != b["gameId"]
    aid, bid = a["gameId"], b["gameId"]
    before = read_history(right)
    assert before[0][1] != read_history(left)[0][1]
    count = gm.calls
    call(home, env, right, operation(1, "EDIT", aid, premise="Чужой замысел"), 409)
    assert gm.calls == count and call(home, env, right, {}) == b and before == read_history(right)
    accept = operation(1, "ACCEPT", aid)
    active = call(home, env, left, accept)
    assert active["view"]["phase"] == "PLAY"
    assert active == call(home, env, left, accept) == call(home, env, left, {})
    handoff = call(home, env, left, operation(2, "PASS", aid, next="p2"))
    assert handoff["view"] == dict(phase="HANDOFF", revision=3, seat="p2")
    assert call(home, env, left, {}) == handoff
    rows = read_history(left)
    assert [(r[2], r[3]) for r in rows] == [(1, "CREATE"), (2, "ACCEPT"), (3, "PASS")]
    assert all(r[0] == aid and r[1] == rows[0][1] and r[4].endswith("Z") and r[5] == 0 for r in rows)
    assert before == read_history(right)
    with sqlite3.connect((left / "campaign.sqlite").as_uri() + "?mode=ro", uri=True) as db:
        assert db.execute("SELECT count(*) FROM campaign_object_trail WHERE revision=3").fetchone() == (0,)
        assert db.execute("SELECT count(*) FROM campaign_object_lifetimes WHERE kind='RESIDENT'").fetchone() == (2,)
        assert not db.execute("SELECT 1 FROM sqlite_schema WHERE name LIKE '%export%'").fetchall()
    print("PASS separate game/session IDs, rejection before model, replay, UTC, zero object copies on handoff")


def check_upgrade(old, home, folder, env, create):
    original = call(old, env, folder, create)
    database = folder / "campaign.sqlite"
    digest = hashlib.sha256(database.read_bytes()).digest()
    assert call(home, env, folder, {})["view"] == original["view"]
    assert hashlib.sha256(database.read_bytes()).digest() == digest
    accepted = call(home, env, folder, operation(1, "ACCEPT"))
    assert accepted == call(home, env, folder, {})
    assert [(r[2], r[3]) for r in read_history(folder)] == [(1, "IMPORT"), (2, "ACCEPT")]
    with sqlite3.connect(database.as_uri() + "?mode=ro", uri=True) as db:
        created, observed = db.execute("SELECT created_at, observed_at FROM campaign_game_lifetimes").fetchone()
        assert created is None and observed.endswith("Z")
    assert len(list((folder / "backups").iterdir())) == 1
    print("PASS legacy read unchanged, first write backup, import, original creation time unknown")


def main():
    if not __debug__:
        raise RuntimeError("This verification requires assertions")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:3])
    root.mkdir(mode=0o700, exist_ok=False)
    heroes = [dict(seat=seat, character=seat, basis="FIGHTER", skin=None) for seat in ("p1", "p2")]
    create = operation(0, "CREATE", starter="p1", heroes=heroes, premise="Тонущая гавань")
    with HTTPServer(("127.0.0.1", 0), Architect) as gm:
        gm.calls = 0
        threading.Thread(target=gm.serve_forever, daemon=True).start()
        env = dict(os.environ, AETHERION_AI_PORT=str(gm.server_port), AETHERION_AI_MODEL="isolated-test", AETHERION_RECALL="0")
        env.pop("AETHERION_AI_KEY_FILE", None)
        check_pair(home, root, env, gm, create)
        if len(sys.argv) == 4:
            check_upgrade(Path(sys.argv[3]).resolve(), home, root / "legacy", env, create)
        gm.shutdown()


if __name__ == "__main__":
    main()
