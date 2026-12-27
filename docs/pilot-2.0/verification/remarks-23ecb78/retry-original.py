"""Reopen a disposable synthetic campaign after the reply to the first SPEAK was lost.

Run from the repository root. Do not use a player's campaign. Requires no model.
"""
import argparse
import json
import os
from pathlib import Path
import runpy
from types import SimpleNamespace

kit = runpy.run_path("pilot-v2/verification/campaign-personal-choice.py")
parser = argparse.ArgumentParser(description=__doc__)
for option in ("distribution", "seed", "interrupted", "output"):
    parser.add_argument(option, type=Path)
args = parser.parse_args()
assert __debug__
fixture = json.loads((args.seed / "before-action.json").read_text(encoding="utf-8"))
assert fixture["variant"] == "rumour" and fixture["seats"] == 4 and fixture["seat"] == "p3"
assert kit["digest"](args.seed / "before-action.sqlite") == fixture["sourceSha256"]
folder = args.output.resolve()
folder.mkdir(mode=0o700)
kit["copy_database"](args.interrupted / "campaign.sqlite", folder / "campaign.sqlite")
env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_RECALL="0",
           AETHERION_STORY_METRICS="1", AETHERION_AI_PORT="1", AETHERION_AI_MODEL="offline-receipt")
p = kit["Table"](args.distribution.resolve(), folder, env, SimpleNamespace(calls=[], failures=[]))
p.response = fixture["response"]
words = kit["words"](kit["PROFILES"]["tool"], "refusal-leave")
line = dict(seat="p3", kind="FREE", thread=None, words=words)
command = p.command("SPEAK", line=line, confirmed=True)
before = kit["stored"](folder)
rows, state = before
assert rows[-1][2:6] == (command["expected"] + 1, command["operation"], "p3", "SPEAK")
assert state["base"]["story"]["history"][-1]["hero"] == line
assert kit["validate_remarks"](state)[-1]["position"] == len(state["base"]["story"]["history"]) - 1
digest = kit["snapshot"](folder)
try:
    resumed = p.call({})
    assert resumed["view"]["revision"] == rows[-1][2] and words in resumed["view"]["answer"]["development"]
    assert p.call(command) == resumed
    p.restart()
    assert p.call(command) == resumed
finally:
    p.restart()
assert before == kit["stored"](folder) and kit["snapshot"](folder) == digest
assert not kit["metrics"](folder)
report = dict(status="PASS", revision=rows[-1][2], replayedEvents=kit["verify_deltas"](folder, *before),
              requestsAfterRestart=2, identicalAnswer=True, databaseUnchanged=True, modelCalls=0)
kit["write"](folder / "proof.json", report)
print(json.dumps(report))
