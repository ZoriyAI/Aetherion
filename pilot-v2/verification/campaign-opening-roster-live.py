#!/usr/bin/env python3
"""Exercise the configured live Architect on fictional inputs. No phone or human acceptance.
Run with python3 -B verification/campaign-opening-roster-live.py DIST NEW_OUTPUT.
Each CLI call opens a new JVM. Real provider identity must be verified separately.
"""
import json
import os
import sqlite3
import subprocess
import sys
import uuid
from contextlib import closing
from pathlib import Path


class Table:
    """Keep one fresh SQLite campaign per world and preserve receipts, including failure evidence."""

    def __init__(self, home, root, case):
        self.home = home
        self.save = root / case
        self.save.mkdir(mode=0o700)
        self.revision = 0
        self.env = dict(os.environ, AETHERION_RECALL="0", AETHERION_STORY_METRICS="1", AETHERION_OPENING_ROSTER="1")

    def call(self, command):
        proc = subprocess.run(
            [self.home / "bin/server-app", "--campaign", "data/catalog-v2.sqlite", self.save],
            cwd=self.home, env=self.env, input=json.dumps(command, ensure_ascii=False).encode(),
            timeout=510, capture_output=True, check=True,
        )
        result = json.loads(proc.stdout)
        calls = [line for line in proc.stderr.decode().splitlines() if line.startswith("STORY_METRICS ")]
        with (self.save / "proof.jsonl").open("a", encoding="utf-8") as log:
            log.write(json.dumps(dict(command=command, result=result, calls=calls), ensure_ascii=False) + "\n")
        assert result["status"] == 200, (self.save.name, self.revision, result["status"])
        return result, calls

    def send(self, verb, **params):
        command = dict(verb=verb, operation=uuid.uuid4().hex, expected=self.revision, seat="p1", input=params)
        response, calls = self.call(command)
        if verb in ("CREATE", "EDIT"):
            assert sum("role=ARCHITECT " in line for line in calls) >= 2, "Missing extraction or full draft"
        else:
            assert not calls
        assert self.call(command) == (response, []), "Receipt or model use changed on replay"
        assert self.call({}) == (response, []), "Reopen must not regenerate"
        self.revision += 1
        assert response["view"]["revision"] == self.revision
        with closing(sqlite3.connect((self.save / "campaign.sqlite").as_uri() + "?mode=ro", uri=True)) as db:
            assert db.execute("pragma integrity_check").fetchall() == [("ok",)]
            assert not db.execute("pragma foreign_key_check").fetchall()
            assert db.execute("select count(*) from campaign_event_trail").fetchone() == (self.revision,)
        return response["view"]["people"]


def cast(people):
    return [(p["id"], p["person"], p["role"]) for p in people]


def check(people, roots, names):
    if roots:
        assert len(people) == len(roots), cast(people)
        assert all(root in p["role"].casefold() for root, p in zip(roots, people)), cast(people)
    if names:
        assert [p["person"] for p in people] == names, cast(people)


def exercise(table, key, premise, roles, names):
    heroes = [dict(seat="p1", character="Ари", basis="BARD", skin=None),
              dict(seat="p2", character="Рун", basis="WIZARD", skin=None)]
    if key == "groups":
        heroes = [dict(seat=f"p{i}", character=name, basis=basis, skin=None)
                  for i, (name, basis) in enumerate(zip(["Таисия", "Мирон", "Нина"], ["BARBARIAN", "ROGUE", "WIZARD"]), 1)]
    initial = table.send("CREATE", starter="p1", heroes=heroes, premise=premise)
    check(initial, roles, names)
    if key == "partial":
        assert any(p["person"] == "Вея" and "штурман" in p["role"].casefold() for p in initial)
    if key == "reef":
        updated = table.send("EDIT", premise="Сохрани место, порядок и имена. На площадке ровно два жителя. "
                             "Зоя теперь маячница, Сава остаётся картографом. Обнови связанные с этим цели.")
        check(updated, ["маяч", "картограф"], names)
        assert table.send("UNDO") == initial
    if key in WEATHER:
        changed = table.send("EDIT", premise=WEATHER[key])
        assert cast(changed) == cast(initial), (cast(initial), cast(changed))
        assert table.send("UNDO") == initial
    return cast(initial)


WEATHER = {
    "reef": "Измени только погоду. Вместо солнечного дня началась гроза. Жители, их занятия, имена и место остаются прежними.",
    "air": "Исправь лишь освещение в начале сцены на лунный свет. Никого не добавляй и не меняй занятия и имена.",
    "archive": "Только измени погоду на снегопад. Всё остальное сохрани.",
    "en": "Change the weather only. It is a foggy evening. Keep the same residents, names and occupations in the same order.",
}
CASES = [
    ("groups", "Наш мир — город воздушных пристаней над долиной. На утреннем рынке трое героев видят двух "
     "канатчиков и стеклодува. Почему сегодня не взлетели корабли?", ["канат", "канат", "стекло"], []),
    ("air", "Город воздушных пристаней над долиной. На утреннем рынке сейчас ровно трое местных жителей — "
     "два канатчика и один стеклодув. Грузовой подъёмник застрял между ярусами.", ["канат", "канат", "стекло"], []),
    ("reef", "Поселение стоит на коралловых террасах, а тропы исчезают с приливом. В начальной сцене на сигнальной "
     "площадке находятся ровно два местных жителя: картограф Зоя и картограф Сава. Они спорят о линии на одной карте.",
     ["картограф", "картограф"], ["Зоя", "Сава"]),
    ("archive", "Мир подземных архивов, где время отмечают ударами по камню. У сломанного хронометра находится ровно "
     "один местный житель — часовщик Лукьян. Двое героев спускаются к нему.", ["часов"], ["Лукьян"]),
    ("en", "A village afloat. Exactly three locals wait at the ferry: brewer Tam, brewer Ren and pilot Fia. "
     "Nobody knows why the bells are silent.", ["brew", "brew", "pilot"], ["Tam", "Ren", "Fia"]),
    ("partial", "Над океаном туманов парит город. Среди встречающих на пристани есть штурман Вея. "
     "Неизвестно, кто ещё решит здесь задержаться.", [], []),
    ("open", "Сеть полярных станций на льдине. Герои ищут причину странного полярного сияния. "
     "О составе местных жителей ничего не известно.", [], []),
]


def main(home, root):
    assert (home / "bin/server-app").is_file()
    root.mkdir(mode=0o700)
    results = {}
    for key, *args in CASES:
        table = Table(home, root, key)
        try:
            people = exercise(table, key, *args)
            results[key] = dict(status="PASS", cast=people, events=table.revision)
        except (AssertionError, subprocess.SubprocessError, KeyError) as failure:
            results[key] = dict(status="FAIL", error=type(failure).__name__, revision=table.revision)
        print(key, results[key], flush=True)
        (root / "results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return int(any(row["status"] != "PASS" for row in results.values()))


if __name__ == "__main__":
    if len(sys.argv) != 3 or not __debug__:
        raise SystemExit(__doc__)
    raise SystemExit(main(*(Path(arg).resolve() for arg in sys.argv[1:])))
