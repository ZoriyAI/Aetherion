"""Exercise the short-question route with a live provider and synthetic data only.

From the repository root pass DIST, seed-1-meeting-refusal and a NEW_OUTPUT directory.
Use the same model environment variables as campaign-personal-choice.py.
"""
import argparse
import json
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
game = kit["Table"](args.distribution.resolve(), folder, env, SimpleNamespace(calls=[], failures=[]), stream_timeout_seconds=520)
game.handoffs = 0
stored = kit["stored"]
_, initial = stored(folder)
story = initial["base"]["story"]
line = story["history"][-1]["hero"]["words"]
assert line == kit["words"](kit["PROFILES"]["meeting"], "refusal")
assert kit["validate_remarks"](initial)[-1]["position"] == len(story["history"]) - 1
reports = initial["placeHistory"]["reports"]
assert not initial["placeHistory"]["hearings"]
assert len(reports) == 1 and reports[0]["witness"] == "OPENING"
secret = reports[0]["account"]
questions = ("Все согласились?", "Кто отказался?", "Что слышно за окном?",
             "Смотритель, что здесь произошло за последние три дня?")
ops, results = [], []
try:
    game.response = game.call({})
    for number, words in enumerate(questions):
        before = len(kit["metrics"](folder))
        kit["execute"](game, "SPEAK", kit["resources"](initial), ops,
                       line=dict(seat=game.view["seat"], kind="QUESTION", words=words, thread=None), confirmed=False)
        answer = game.view["answer"]["reply"]
        roles = kit["metrics"](folder)[before:]
        assert roles == ["ACCOUNT_REVIEW"] * (1 if number < 2 else 3)
        assert (line in answer) == (number < 2)
        assert (secret in answer) == (number == 3)
        state = stored(folder)[1]
        assert state["base"]["story"] == story
        assert state["placeHistory"]["reports"] == reports
        hearings = state["placeHistory"]["hearings"]
        assert len(hearings) == int(number == 3)
        if number == 2:
            assert answer == "Пока не удаётся различить эту деталь. Что хотите проверить внимательнее?"
        if number == 3:
            assert hearings[0]["reports"] == ["report:" + reports[0]["operation"]]
        results.append(dict(questionIndex=number, hearings=len(hearings), calls=len(roles)))
    count = kit["verify_deltas"](folder, *stored(folder))
    print(json.dumps(dict(status="PASS", events=count, questions=results)))
finally:
    game.restart()
