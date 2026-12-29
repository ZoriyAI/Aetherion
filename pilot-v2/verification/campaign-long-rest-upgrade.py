#!/usr/bin/env python3
"""Test an actual V16/V17 → V18 campaign using two distributions and a scripted Architect.

python3 -B verification/campaign-long-rest-upgrade.py OLD_DIST NEW_DIST NEW_OUTPUT
"""
import hashlib
import json
import os
import runpy
import sqlite3
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

bots = runpy.run_path(str(Path(__file__).with_name("campaign-table-bots.py")))
stored = bots["stored"]


def schema(db):
    return db.execute("SELECT version FROM flyway_schema_history WHERE success=1 "
                      "ORDER BY installed_rank DESC LIMIT 1").fetchone()[0]


def migrate(old, new, folder, model):
    env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME") if key in os.environ}
    env.update(TABLE_BOTS_STREAM="1", LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_RECALL="0",
               AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-table-bots")
    p = model.active = bots["Table"](old, folder, env, model)
    p.handoffs = 0
    heroes = [dict(seat=seat, character=name, basis="FIGHTER", skin=None)
              for seat, name in (("p1", "Лада"), ("p2", "Егор"))]
    p.step("CREATE", starter="p1", heroes=heroes, premise=bots["PREMISE"])
    p.step("ACCEPT")
    for hero in heroes:
        p.seat(hero["seat"])
        p.step("SHEET", **bots["SHEET"])
    p.restart()
    path = folder / "campaign.sqlite"
    with bots["shared"]["database"](folder) as db:
        previous = schema(db)
        assert previous in ("16", "17")
    events, original = stored(folder)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    game, rev, calls = p.response["gameId"], p.view["revision"], list(model.calls)
    assert calls == ["ARCHITECT"]
    p.home = new
    p.response = p.call({})
    assert p.response["gameId"] == game and p.view["revision"] == rev and p.view["seat"] == "p2"
    p.resume()
    p.restart()
    assert hashlib.sha256(path.read_bytes()).hexdigest() == digest
    assert not list((folder / "backups").glob("*.sqlite"))
    assert stored(folder) == (events, original)

    command = p.step("CONTINUE")
    p.resume(command)
    p.restart()
    p.resume(command)
    p.restart()
    rows, state = stored(folder)
    assert rows[:-1] == events and rows[-1][2:6] == (rev + 1, command["operation"], "p2", "CONTINUE")
    assert rows[-1][0] == game and len({row[1] for row in rows}) == 2
    assert state["actors"] == original["actors"] and state["minute"] == original["minute"]
    assert model.calls == calls and not model.failures
    with bots["shared"]["database"](folder) as db:
        assert schema(db) == "18"
    backup, = (folder / "backups").glob("*.sqlite")
    with sqlite3.connect(backup.as_uri() + "?mode=ro&immutable=1", uri=True) as db:
        assert schema(db) == previous
        assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert json.loads(db.execute("SELECT payload FROM campaign_saves").fetchone()[0]) == original
        assert db.execute("SELECT game_id,session_id,revision,operation,seat,verb,world_minute "
                          "FROM campaign_event_trail ORDER BY revision").fetchall() == events
    return dict(status="PASS", provider="SCRIPTED", seats=2, sessions=2, before=rev, after=len(rows),
                firstWrite="CONTINUE", retries=2, backupVersion=int(previous), saveVersion=18,
                originalSha256=digest, backupSha256=hashlib.sha256(backup.read_bytes()).hexdigest())


def main():
    if not __debug__ or len(sys.argv) != 4:
        raise SystemExit(__doc__)
    old, new, folder = (Path(arg).resolve() for arg in sys.argv[1:])
    assert all((dist / "bin/server-app").is_file() for dist in (old, new))
    folder.mkdir(mode=0o700)
    with HTTPServer(("127.0.0.1", 0), bots["Provider"]) as model:
        model.calls, model.failures = [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        try:
            result = migrate(old, new, folder, model)
        finally:
            if hasattr(model, "active"):
                model.active.restart()
            model.shutdown()
    (folder / "proof.json").write_text(json.dumps(result, indent=2) + "\n")
    print(f"V{result['backupVersion']} -> V18 PASS", result["before"], "->", result["after"])


if __name__ == "__main__":
    main()
