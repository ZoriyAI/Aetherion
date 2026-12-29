#!/usr/bin/env python3
"""Exercise two real GM routing paths on an isolated shared-phone table.

python3 -B verification/campaign-companion-live.py DIST NEW_DIRECTORY
Set JAVA_HOME to JDK 21 and supply AETHERION_AI_MODEL and AETHERION_AI_PORT.
Synthetic utterances include the text after dictation. No microphone is tested.
"""
import json
import os
import runpy
import sys
from pathlib import Path
from types import SimpleNamespace

live = runpy.run_path(str(Path(__file__).with_name("campaign-free-table-live.py")))
remarks = runpy.run_path(str(Path(__file__).with_name("campaign-personal-choice.py")))["validate_remarks"]
bots, metrics, stored = (live[key] for key in ("bots", "metrics", "stored"))
HEROES = (("p1", "Тая"), ("p2", "Ян"))
TURNS = (
    ("p1", "«Ян, подожди! Дай я сначала посмотрю.»", "QUOTED"),
    ("p2", "Тая, тяни меня за запястье, тогда я смогу пролезть.", "WORDS"),
    ("p1", "Ян помоги мне поднять сундук", "WORDS"),
    ("p2", "«Держи крепче, Тая — не отпускай!»", "QUOTED"),
    ("p1", "Ян, посмотри. Я осматриваю замок.", "PLAY"),
    ("p2", "Тая! Ты слышишь меня?", "WORDS"),
)


def play(table):
    table.handoffs = 0
    heroes = [dict(seat=seat, character=name, basis="FIGHTER", skin=None) for seat, name in HEROES]
    premise = ("Тихий причал на спине морского исполина. В дощатом сарае стоит сундук с замком. "
               "Никто не решает за путников, кому доверять и что делать.")
    table.step("CREATE", starter="p1", heroes=heroes, premise=premise, worldTerms=dict(locale="RU", names={}))
    table.step("ACCEPT")
    for seat, _ in HEROES:
        table.seat(seat)
        table.step("SHEET", **bots["SHEET"])
    for index, (seat, words, expected) in enumerate(TURNS):
        table.seat(seat)
        before_rows, before = stored(table.folder)
        start = len(metrics(table.folder))
        command = table.say(words)
        after_rows, after = stored(table.folder)
        assert after_rows[:-1] == before_rows and after_rows[-1][4:6] == (seat, "SPEAK")
        assert table.view["seat"] == seat
        calls = metrics(table.folder)[start:]
        assert all(item["completed"] for item in calls)
        roles = [item["role"] for item in calls]
        if expected == "PLAY":
            assert "GM" in roles and before.get("remarks") == after.get("remarks"), roles
        else:
            assert roles == ([] if expected == "QUOTED" else ["ACCOUNT_REVIEW"]), roles
            for name in ("actors", "minute", "growth", "pack", "services"):
                assert before.get(name) == after.get(name), name
            position = len(before["base"]["story"]["history"])
            target = next(other for other, _ in HEROES if other != seat)
            assert after["remarks"] == (before.get("remarks") or []) + [dict(position=position, addressedTo=target)]
            exchange = after["base"]["story"]["history"][position]
            assert exchange["hero"]["seat"] == seat and exchange["hero"]["words"] == words
            assert not any(table.view.get(k) for k in ("pending", "activity", "plan"))
        live["verify_resume"](table, command)
        print(json.dumps(dict(turn=index + 1, expected=expected, roles=roles, revision=table.view["revision"])), flush=True)
        if index == 2:
            live["verify_resume"](table, table.step("CONTINUE"))
    rows, state = stored(table.folder)
    assert len({row[1] for row in rows}) == 2
    assert [row[2:6] for row in rows] == table.events
    assert len(remarks(state)) == 5
    print(json.dumps(dict(status="PASS", turns=len(TURNS), sessions=2, handoffs=table.handoffs, revisions=len(rows))))


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, folder = (Path(value).resolve() for value in sys.argv[1:])
    assert (home / "bin/server-app").is_file()
    env = {k: os.environ[k] for k in ("PATH", "HOME", "JAVA_HOME", "AETHERION_AI_KEY_FILE") if k in os.environ}
    env.update(AETHERION_AI_PORT=os.environ["AETHERION_AI_PORT"], AETHERION_AI_MODEL=os.environ["AETHERION_AI_MODEL"],
               LANG="C.UTF-8", LC_ALL="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_STORY_METRICS="1")
    assert 1 <= int(env["AETHERION_AI_PORT"]) <= 65535 and env["AETHERION_AI_MODEL"].strip()
    folder.mkdir(mode=0o700)
    table = bots["Table"](home, folder, env, SimpleNamespace(calls=[]), stream_timeout_seconds=180)
    try:
        play(table)
    finally:
        table.restart()


if __name__ == "__main__":
    main()
