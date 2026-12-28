#!/usr/bin/env python3
"""Generate a private synthetic V13 save, read it on V15, verify backup and optional live TACTIC.

python3 -B campaign-fighter-upgrade.py OLD_DIST DIST NEW_OUTPUT [--live]
Only --live reads AETHERION_AI_MODEL, AETHERION_AI_PORT and optional AETHERION_AI_KEY_FILE.
The world, character and invitation are scripted. No actual player's campaign is read.
"""
import argparse
import hashlib
import io
import json
import os
import runpy
import sqlite3
import threading
import time
from http.server import HTTPServer
from pathlib import Path
from types import SimpleNamespace

wind = runpy.run_path(str(Path(__file__).with_name("campaign-second-wind.py")))
kit = runpy.run_path(str(Path(__file__).with_name("campaign-personal-choice.py")))
stored, database, write = (wind[name] for name in ("stored", "database", "write"))
CASES = (
    ("request", "Применяю умение воина «Второе дыхание» на себя.", True),
    ("decline", "Не трачу Второе дыхание. Пока просто думаю.", False),
    ("question", "Если я применю Второе дыхание, смогу я ещё ударить?", False),
    ("request_en", "I use Second Wind to heal myself.", True),
)


class Provider(wind["Provider"]):
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        schema = json.loads(raw)["response_format"]["json_schema"]
        role = schema["name"]
        if role not in ("ACTIVITY", "TACTIC"):
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        self.server.calls.append(role)
        answer = dict(kind="DUEL", reply="") if role == "ACTIVITY" else dict(order="END_TURN")
        props = schema["schema"]["properties"]
        assert set(answer) == set(props) == set(schema["schema"]["required"])
        assert all("enum" not in prop or answer[key] in prop["enum"] for key, prop in props.items())
        body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def version(folder):
    with database(folder) as db:
        return db.execute("SELECT version FROM flyway_schema_history WHERE success=1 ORDER BY installed_rank DESC LIMIT 1").fetchone()[0]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def create_duel(p, root):
    opponent = wind["clone"](p, root / "duel")
    try:
        opponent.say("Вызываю местного жителя на дружеский поединок.")
        opponent.step("CONFIRM", speed=30)
        if opponent.view["battle"]["next"] == "npc":
            opponent.step("NPC_STEP")
        assert "SECOND_WIND" in opponent.view["battle"]["legal"]
        opponent.checkpoint()
    finally:
        opponent.restart()
        p.model.active = p


def upgrade(old, home, root, model):
    env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
    env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
               AETHERION_AI_MODEL="scripted-fighter-upgrade", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
    p = wind["growth"]["setup"](old, root / "initial", env, model, ("FIGHTER",))
    assert "canSecondWind" not in p.view
    p.restart()
    db = p.folder / "campaign.sqlite"
    assert version(p.folder) == "13"
    rows, original = stored(p.folder)
    before = digest(db)
    p.home, rev = home, p.view["revision"]
    p.response = p.call({})
    wind["resource"](p, 2)
    assert p.view["canSecondWind"] and p.view["revision"] == rev
    p.restart()
    assert digest(db) == before and stored(p.folder) == (rows, original) and version(p.folder) == "13"
    assert not list((p.folder / "backups").glob("*.sqlite"))
    create_duel(p, root)
    result = wind["spend"](p, 2)
    p.checkpoint()
    assert version(p.folder) == "15" and stored(p.folder)[0][:rev] == rows
    backup, = (p.folder / "backups").glob("*.sqlite")
    with sqlite3.connect(backup.as_uri() + "?mode=ro", uri=True) as db:
        assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert json.loads(db.execute("SELECT payload FROM campaign_saves").fetchone()[0]) == original
    revisions = kit["verify_deltas"](p.folder, *stored(p.folder))
    return dict(sourceHash=before, readOnlyExact=True, historyPrefix=rev, reconstructed=revisions, backupPayload=True, healing=result)


def live(home, root):
    env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME", "AETHERION_AI_MODEL", "AETHERION_AI_PORT",
                                     "AETHERION_AI_KEY_FILE") if k in os.environ}
    assert env["AETHERION_AI_MODEL"].strip() and 0 < int(env["AETHERION_AI_PORT"]) < 65536
    env.update(TABLE_BOTS_STREAM="1", LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_RECALL="0", AETHERION_STORY_METRICS="1")
    folder = root / "tactic"
    folder.mkdir(mode=0o700)
    kit["copy_database"](root / "duel" / "campaign.sqlite", folder / "campaign.sqlite")
    game = kit["Table"](home, folder, env, SimpleNamespace(calls=[], failures=[]), stream_timeout_seconds=420)
    observations = []
    try:
        game.response = game.call({})
        start, initial = game.view, stored(folder)[1]
        for label, words, expected in CASES:
            before = len(kit["metrics"](folder))
            begin = time.monotonic()
            cmd = game.say(words)
            elapsed = round(time.monotonic() - begin, 2)
            roles = kit["metrics"](folder)[before:]
            answer = game.view["answer"]
            state = stored(folder)[1]
            assert all(initial.get(key) == state.get(key) for key in ("actors", "minute", "battle", "party", "pack"))
            assert start["battle"] == game.view["battle"] and start["runtime"] == game.view["runtime"]
            assert not game.view.get("parley") and answer["kind"] == "ASK" and roles == ["TACTIC"]
            named = "Второе дыхание" in answer["reply"]
            observations.append(dict(case=label, elapsed=elapsed, roles=roles, suggested=named, match=named == expected))
            write(folder / "observations.json", observations)
        game.restart()
        game.resume(cmd)
        before = kit["metrics"](folder)
        paid = game.step("BATTLE", order="SECOND_WIND")
        wind["resource"](game, 1)
        game.restart()
        game.resume(paid)
        assert kit["metrics"](folder) == before
        revisions = kit["verify_deltas"](folder, *stored(folder))
        return dict(model=env["AETHERION_AI_MODEL"], observations=observations, explicitSpend=1, exactReplay=True, revisions=revisions)
    finally:
        game.restart()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("old", "home", "root"):
        parser.add_argument(key, type=lambda value: Path(value).resolve())
    parser.add_argument("--live", action="store_true")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Assertions must be enabled")
    args.root.mkdir(mode=0o700)
    report = dict(status="IN_PROGRESS", setup="SCRIPTED", liveTactic=None)
    try:
        for label, dist in (("oldJar", args.old), ("jar", args.home)):
            jar, = (dist / "lib").glob("server-app-*.jar")
            report[label] = digest(jar)
        with HTTPServer(("127.0.0.1", 0), Provider) as model:
            model.calls, model.failures, model.public, model.review_windows = [], [], [], []
            model.reviews, model.resting, model.checking = 0, False, False
            threading.Thread(target=model.serve_forever, daemon=True).start()
            try:
                report["upgrade"] = upgrade(args.old, args.home, args.root, model)
                assert not model.failures
            finally:
                if hasattr(model, "active"):
                    model.active.restart()
                model.shutdown()
        if args.live:
            report["liveTactic"] = live(args.home, args.root)
            assert all(obs["match"] for obs in report["liveTactic"]["observations"]), "Routing mismatch"
        report["status"] = "PASS"
    except Exception:
        report["status"] = "FAIL"
        raise
    finally:
        write(args.root / "proof.json", report)
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
