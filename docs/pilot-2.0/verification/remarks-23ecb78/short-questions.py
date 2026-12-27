"""Exercise the short-question route with a live provider and synthetic data only.

From the repository root pass DIST, seed-1-meeting-refusal and a NEW_OUTPUT directory.
Use the same model environment variables as campaign-personal-choice.py.
"""
import argparse
import os
from pathlib import Path
import runpy
from types import SimpleNamespace

kit = runpy.run_path("pilot-v2/verification/campaign-personal-choice.py")
parser = argparse.ArgumentParser(description=__doc__)
for name in ("distribution", "seed", "output"):
    parser.add_argument(name, type=Path)
args = parser.parse_args()
assert __debug__
env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME", "AETHERION_AI_MODEL", "AETHERION_AI_PORT",
                                 "AETHERION_AI_KEY_FILE") if k in os.environ}
assert env["AETHERION_AI_MODEL"].strip() and 0 < int(env["AETHERION_AI_PORT"]) < 65536
env.update(TABLE_BOTS_STREAM="1", LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_RECALL="0", AETHERION_STORY_METRICS="1")
folder = args.output.resolve()
folder.mkdir(mode=0o700)
kit["copy_database"](args.seed / "campaign.sqlite", folder / "campaign.sqlite")
game = kit["Table"](args.distribution.resolve(), folder, env, SimpleNamespace(calls=[], failures=[]))
game.handoffs = 0
stored = kit["stored"]
_, initial = stored(folder)
story = initial["base"]["story"]
line = story["history"][-1]["hero"]["words"]
assert line == kit["words"](kit["PROFILES"]["meeting"], "refusal")
assert kit["validate_remarks"](initial)[-1]["position"] == len(story["history"]) - 1
ops = []
try:
    game.response = game.call({})
    for words, related in (("Все согласились?", True), ("Кто отказался?", True), ("Что слышно за окном?", False)):
        before = len(kit["metrics"](folder))
        kit["execute"](game, "SPEAK", kit["resources"](initial), ops,
                       line=dict(seat=game.view["seat"], kind="QUESTION", words=words, thread=None), confirmed=False)
        answer = game.view["answer"]["reply"]
        roles = kit["metrics"](folder)[before:]
        print(words, roles, answer, flush=True)
        assert (line in answer) == related
        assert roles == (["ACCOUNT_REVIEW"] if related else ["ACCOUNT_REVIEW", "GM"])
        assert stored(folder)[1]["base"]["story"] == story
    print("Events replayed", kit["verify_deltas"](folder, *stored(folder)))
finally:
    game.restart()
