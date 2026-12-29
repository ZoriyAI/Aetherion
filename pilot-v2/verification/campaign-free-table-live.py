#!/usr/bin/env python3
"""Two simulated players, actual configured loopback Architect and GM, new isolated save.

python3 -B verification/campaign-free-table-live.py DIST NEW_DIRECTORY
Set AETHERION_AI_PORT and AETHERION_AI_MODEL. This is a longer diagnostic,
not a browser test or a judgement of the fiction. Review the local decisions
and responses in review.jsonl separately. Never supply a player's save.
"""
import json
import os
import runpy
import sys
from pathlib import Path
from types import SimpleNamespace

helpers = runpy.run_path(str(Path(__file__).with_name("campaign-table-live.py")))
bots, metrics, stored = (helpers[key] for key in ("bots", "metrics", "stored"))
WORLD = (
    "Над облаками стоят три сада. В каждом туман поют на свой лад и собирают в сосуды. "
    "Сегодня замолчал южный сад. У входа ждут два садовника и гончар. "
    "В середине площади работает фонтан. Никто никому не должен служить. Без войн."
)
TURNS = [
    ("p1", "DECLINE", "Не берусь за предложенное дело. Остаюсь на площади."),
    ("p1", "FREE", "Предлагаю гончару встретиться у фонтана на рассвете и сравнить звучание пустых чаш. Что он ответит?"),
    ("p2", "FREE", "Я пока просто слушаю, как журчит вода в фонтане."),
    ("p1", "FREE", "Я спрашиваю одного из садовников, каким он запомнил вчерашнее утро."),
    ("p2", "QUESTION", "Чем пахнет воздух на площади?"),
    ("p1", "FREE", "Предлагаю желающим минуту помолчать. Сам остаюсь у входа."),
    ("p2", "FREE", "Напеваю короткую мелодию и жду отклика."),
    ("p1", "QUESTION", "Кто из местных остаётся рядом?"),
    ("p2", "FREE", "Прошу второго садовника рассказать, как здесь учат детей."),
    ("p1", "FREE", "Я оглядываю край площади, оставаясь на месте."),
    ("p2", "QUESTION", "Что стало слышно после моей мелодии?"),
    ("p1", "QUESTION", "С кем и где я предлагал увидеться утром?"),
    ("p1", "QUESTION", "Что именно ответил гончар на моё предложение встретиться у фонтана на рассвете?"),
]


def verify_resume(table, command):
    before = metrics(table.folder)
    table.restart()
    table.resume(command)
    assert metrics(table.folder) == before, "replay called the model"


def answer_addressee(table, number, command, log):
    """These two scripted speakers can name a visible listener. Never auto-confirm an activity."""
    view = table.view
    if (number not in (4, 9) or not view.get("pending") or view.get("activity")
            or (view.get("answer") or {}).get("kind") != "ASK"):
        return command
    names = [p["person"] for p in view["people"] if "садов" in p.get("role", "").casefold() and not p["down"]]
    if not names:
        return command
    verify_resume(table, command)
    name = names[0] if number == 4 else names[-1]
    words = f"Обращаюсь к жителю по имени {name}. Хочу услышать только воспоминание, ничего не поручаю."
    clarified = table.say(words)
    print(json.dumps(dict(turn=number, clarification=True, seat=view["seat"], words=words,
                          answer=table.view.get("answer"), revision=table.view["revision"]),
                     ensure_ascii=False), file=log, flush=True)
    assert table.view["decisions"] == view["decisions"]
    return clarified


def play(table):
    table.handoffs = 0
    heroes = [dict(seat=seat, character=name, basis="FIGHTER", skin=None)
              for seat, name in (("p1", "Лада"), ("p2", "Егор"))]
    table.step("CREATE", starter="p1", heroes=heroes, premise=WORLD, worldTerms={"locale": "RU", "names": {}})
    assert table.view["phase"] == "DRAFT"
    table.step("ACCEPT")
    for hero in heroes:
        table.seat(hero["seat"])
        table.step("SHEET", **bots["SHEET"])
    with (table.folder / "review.jsonl").open("x", encoding="utf-8") as log:
        for number, (seat, kind, words) in enumerate(TURNS, 1):
            table.seat(seat)
            command = table.say(words, kind, "CENTRAL" if kind == "DECLINE" else None)
            view = table.view
            record = dict(turn=number, seat=seat, revision=view["revision"], kind=kind, words=words,
                          answer=view.get("answer"), decisions=view.get("decisions"), plan=view.get("plan"))
            print(json.dumps(record, ensure_ascii=False), file=log, flush=True)
            print(number, seat, view["revision"], (view.get("answer") or {}).get("kind"), flush=True)
            assert view["decisions"] == {"p1": {"CENTRAL": "DECLINE"}}, "a personal refusal changed or spread"
            command = answer_addressee(table, number, command, log)
            view = table.view
            if view.get("plan"):
                verify_resume(table, command)
                command = table.step("ROLL")
            if table.view.get("pending") or table.view.get("activity"):
                raise RuntimeError("Unresolved choice. Inspect the recorded situation before continuing.")
            if number == 7:
                verify_resume(table, command)
                verify_resume(table, table.step("CONTINUE"))
            else:
                table.resume(command)
    rows, state = stored(table.folder)
    assert len({row[0] for row in rows}) == 1 and len({row[1] for row in rows}) == 2
    assert [row[2:6] for row in rows] == table.events
    assert state["base"]["story"]["group"]["premise"] == WORLD
    calls = metrics(table.folder)
    assert {"GM", "ARCHITECT"}.issubset({r["role"] for r in calls if r["completed"]})
    print(json.dumps(dict(status="PASS", scope="persistence, personal decision and replay only",
                          turns=len(TURNS), events=len(rows), handoffs=table.handoffs, sessions=2,
                          provider="CONFIGURED_LOOPBACK", players="SCRIPTED", semanticReview="REQUIRED")))


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, out = (Path(s).resolve() for s in sys.argv[1:])
    assert (home / "bin/server-app").is_file()
    env = {k: os.environ[k] for k in ("PATH", "HOME", "JAVA_HOME", "AETHERION_AI_KEY_FILE") if k in os.environ}
    env.update(AETHERION_AI_PORT=os.environ["AETHERION_AI_PORT"], AETHERION_AI_MODEL=os.environ["AETHERION_AI_MODEL"],
               LANG="C.UTF-8", LC_ALL="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_STORY_METRICS="1",
               AETHERION_RECALL=os.environ.get("AETHERION_RECALL", "1"))
    assert 1 <= int(env["AETHERION_AI_PORT"]) <= 65535 and env["AETHERION_AI_MODEL"].strip()
    out.mkdir(mode=0o700)
    table = bots["Table"](home, out, env, SimpleNamespace(calls=[]), stream_timeout_seconds=360)
    try:
        play(table)
    finally:
        table.restart()


if __name__ == "__main__":
    main()
