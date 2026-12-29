#!/usr/bin/env python3
"""Scripted consent on a copy of a stopped, open two-bot spoken table.

AETHERION_SPEECH_PORT=<port> python3 -B campaign-spoken-finale.py DIST SPOKEN_DIR NEW_DIR
Uses real local TTS + STT. No human, model choice, or natural ending is claimed.
The source must be a fictional campaign-spoken-table.py output with canFinish.
"""
import hashlib
import json
import os
import runpy
import sqlite3
import sys
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace

kit = runpy.run_path(str(Path(__file__).with_name("campaign-spoken-table.py")))
stored, review, bridge = (kit[key] for key in ("stored", "review", "bridge"))
last_words = {"p1": "Спасибо за этот вечер.", "p2": "До новой встречи."}


def digest(folder):
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
            for p in (folder / "campaign.sqlite", folder / "campaign.sqlite-wal") if p.is_file()}


def play(table):
    table.response = table.call({})
    assert table.view["canFinish"] and {h["seat"] for h in table.view["company"]["heroes"]} == set(last_words)
    rows, before = stored(table.folder)
    assert len({r[1] for r in rows}) == 2
    table.handoffs = 0
    trace, statements = [], []

    def announce(**data):
        trace.append(data)

    def check(command):
        table.restart()
        kit["replay"](table, command)

    def dictate(seat, words):
        assert table.view["seat"] == seat
        line, exact = review["dictate"](words,
            lambda line, n: bridge(table, "player", words=line, attempt=n)["text"],
            lambda _: "REPEAT", announce)
        assert exact and review["tokens"](line) == review["tokens"](last_words[seat])
        statements.append(dict(seat=seat, text=line))
        return line

    def ballot(choices):
        votes = iter(choices)
        def choose(seat, task, view):
            assert seat == view["seat"] == table.view["seat"]
            assert task in ("decision", "confirm")
            who, action = next(votes)
            assert who == seat
            return dict(choice=action, words=last_words[seat] if action == "SIGN" else "")
        outcome = review["ending"](table, choose, announce, check, lambda: bridge(table, "narrator"), dictate)
        assert next(votes, None) is None
        return outcome

    a = table.view["seat"]
    b, = set(last_words) - {a}
    assert ballot([(a, "PAUSE")]) == "PAUSE"
    assert stored(table.folder) == (rows, before)
    assert ballot([(a, "PROPOSE"), (a, "SIGN"), (b, "DECLINE")]) == "CONTINUE"
    assert table.view["seat"] == b and table.view["canFinish"] and not table.view.get("finale")
    statements.clear()
    assert ballot([(b, "PROPOSE"), (b, "SIGN"), (a, "SIGN")]) == "CLOSED"
    closed = table.view["finale"]
    assert closed["signed"] == [b, a] and closed["words"] == statements
    assert statements and len(statements) == 2 and trace[-1]["finaleVoice"]["parts"] > 0
    assert table.handoffs == 2 and not kit["metrics"](table.folder)
    current, after = stored(table.folder)
    assert current[:len(rows)] == rows and [e[5] for e in current[len(rows):]] == [
        "FINALE", "FINALE", "REVEAL", "FINALE"] * 2
    assert before["base"]["story"] == after["base"]["story"]
    assert all(before.get(k) == after.get(k) for k in ("minute", "actors", "pack", "party", "growth"))
    return dict(status="PASS", playerController="SCRIPTED", audio="LOCAL_SYNTHETIC", humanAcceptance=False,
                decisions=[r["confirmation"] for r in trace if "confirmation" in r],
                newEvents=len(current)-len(rows), restarts=table.process_count-1, seats=closed["signed"],
                recordings=sum("recording" in r for r in trace), finaleVoice=trace[-1]["finaleVoice"])


def main():
    if len(sys.argv) != 4 or not __debug__:
        raise SystemExit(__doc__)
    home, source, target = (Path(arg).resolve() for arg in sys.argv[1:])
    assert all((source / name).is_file() for name in ("campaign.sqlite", "design.json", "review.jsonl"))
    assert (home / "bin/server-app").is_file() and source not in target.parents
    port = int(os.environ["AETHERION_SPEECH_PORT"])
    assert 1024 <= port <= 65535
    target.mkdir(mode=0o700, exist_ok=False)
    original = digest(source)
    with closing(kit["bots"]["shared"]["database"](source)) as db:
        with closing(sqlite3.connect(target / "campaign.sqlite")) as copy:
            db.backup(copy)
    env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME", "HOME")}
    env.update(AETHERION_SPEECH_PORT=str(port), TABLE_BOTS_STREAM="1", AETHERION_STORY_METRICS="1",
               AETHERION_RECALL="0", LANG="C.UTF-8")
    table = kit["bots"]["Table"](home, target, env, SimpleNamespace(calls=[]))
    try:
        proof = play(table)
    finally:
        table.restart()
        assert digest(source) == original
    proof["sourceUnchanged"] = original
    (target / "proof.json").write_text(json.dumps(proof, indent=2))
    print(json.dumps(proof))


if __name__ == "__main__":
    main()
