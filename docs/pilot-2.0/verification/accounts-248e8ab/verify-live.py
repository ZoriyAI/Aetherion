"""Replay one generated test save with a local GM on an isolated copy.

From pilot-v2: python3 -B ../docs/pilot-2.0/verification/accounts-SHA/replay-live.py DIST SEED NEW_OUTPUT
SEED is e.g. the seats-4-rumour directory produced by campaign-account-worlds.py.
Set AETHERION_AI_MODEL and AETHERION_AI_PORT for the local provider.
Only use synthetic verification seeds. Optional fourth argument replaces the player's words.
"""
import hashlib
import json
import os
import runpy
import sqlite3
import sys
from pathlib import Path
from types import SimpleNamespace


def run(home, seed, folder, text=None):
    suite = runpy.run_path(str(Path("verification/campaign-table-bots.py").resolve()))
    env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
    env.update(AETHERION_AI_MODEL=os.environ["AETHERION_AI_MODEL"],
               AETHERION_AI_PORT=os.environ["AETHERION_AI_PORT"],
               TABLE_BOTS_STREAM="1", AETHERION_RECALL="0", AETHERION_STORY_METRICS="1")
    source = seed / "before-action.sqlite"
    info = json.loads((seed / "before-action.json").read_text(encoding="utf-8"))
    signature = hashlib.sha256(source.read_bytes()).hexdigest()
    if "sourceSha256" in info:
        assert info["sourceSha256"] == signature
    folder.mkdir(mode=0o700, exist_ok=False)
    with sqlite3.connect(source.as_uri()+"?mode=ro", uri=True) as src, sqlite3.connect(folder / "campaign.sqlite") as dest:
        src.backup(dest)
    table = suite["Table"](home, folder, env, SimpleNamespace(calls=[]))
    before, old = suite["stored"](folder)
    try:
        table.response = table.call({})
        assert table.response == info["response"]
        table.restart()
        table.resume()
        assert table.view["seat"] == info["seat"]
        operation = table.say(text if text is not None else info["cue"])
        answer = table.view["answer"]
        print(json.dumps(answer, ensure_ascii=False))
        table.restart()
        table.resume(operation)
        assert table.view["answer"] == answer
    finally:
        table.restart()
    after, current = suite["stored"](folder)
    assert after[:-1] == before and after[-1][5] == "SPEAK" and after[-1][4] == info["seat"]
    assert after[-1][6] == before[-1][6] and after[-1][1] == before[-1][1]
    assert old["actors"] == current["actors"] and current["base"]["answer"] == answer
    history = current["base"]["story"]["history"]
    previous = old["base"]["story"]["history"]
    if answer["kind"] == "SCENE":
        assert history[:-1] == previous and history[-1]["gm"] == answer
    else:
        assert history == previous
    assert hashlib.sha256(source.read_bytes()).hexdigest() == signature
    logs = [(folder / f"jvm-stream-{i}.stderr").read_text() for i in (1, 2, 3)]
    assert ["STORY_METRICS" in log for log in logs] == [False, True, False]
    print("Receipt and saved state verified. Inspect the meaning of the reply separately.")
    if text is None and "expectedStatement" in info:
        shown = answer["development"] if answer["kind"] == "SCENE" else answer["reply"]
        assert answer["kind"] in ("SCENE", "ANSWER") and shown == info["expectedStatement"]
        print("Exact source statement verified.")


if __name__ == "__main__":
    if not __debug__ or len(sys.argv) not in (4, 5):
        raise SystemExit(__doc__)
    run(*(Path(arg).resolve() for arg in sys.argv[1:4]), *sys.argv[4:])
