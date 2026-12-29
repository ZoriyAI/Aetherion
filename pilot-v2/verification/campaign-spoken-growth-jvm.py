#!/usr/bin/env python3
"""Two-hero consent/recovery proof: python3 -B campaign-spoken-growth-jvm.py DIST NEW_OUTPUT.
Scripted provider and players, actual packaged JVM and read-only SQLite inspection.
No live AI, browser, speech/audio, physical phone or human acceptance. Retains all artifacts.
"""
import copy
import hashlib
import json
import os
import runpy
import sys
import threading
import traceback
from contextlib import closing
from http.server import HTTPServer
from pathlib import Path

KIT = runpy.run_path(str(Path(__file__).with_name("campaign-growth.py")))
CONTROL = runpy.run_path(str(Path(__file__).with_name("campaign-spoken-growth.py")))
STORED, WRITE = KIT["stored"], KIT["write"]


def unchanged(table):
    return copy.deepcopy((STORED(table.folder), table.view, table.model.calls))


def decide(table, rows, *choices):
    pending, offers = list(choices), []
    def choose(proposal):
        offers.append(copy.deepcopy(proposal))
        assert pending, "UNEXPECTED_PERSONAL_DECISION"
        return pending.pop(0)
    def replay(command):
        table.resume(command)  # Checks exact receipt, SQLite and provider-call invariance.
    command = CONTROL["review_growth"](table, choose, lambda **fields: rows.append(fields), replay)
    assert not pending, "UNUSED_PERSONAL_DECISION"
    return command, offers


def pause(table, rows):
    before = unchanged(table)
    command, offers = decide(table, rows, "PAUSE")
    assert command is None and len(offers) == 1 and unchanged(table) == before
    return offers[0]


def restored(table, command=None):
    before = unchanged(table)
    table.checkpoint(command)
    assert unchanged(table) == before, "RESTART_CHANGED_GROWTH_OR_REPLAYED_PROVIDER"


def invalid(table):
    before = unchanged(table)
    table.reject("GROWTH", decision="ROLL")
    table.reject("GROWTH", decision="FIXED")
    stale = dict(table.command("GROWTH", decision="ROLL"), expected=table.view["revision"] - 1)
    table.call(stale, 409)
    assert unchanged(table) == before


def review(table, rows):
    stages = []
    for seat in ("p1", "p2"):
        table.seat(seat)
        KIT["rest"](table, 1)
        assert table.view["runtime"]["availableHitDice"] == []
    table.seat("p1")
    KIT["scene"](table, "Отмечаю безопасный проход мелом, не принимая чужих решений.")
    assert table.view["growth"]["mode"] == "REVIEW"
    stages.append(dict(seat="p1", stage="REVIEW", refusal=pause(table, rows)))
    table.seat("p2")
    command, _ = decide(table, rows, "REVIEW")
    assert table.view["growth"]["mode"] == "WAIT" and table.model.reviews == 1
    restored(table, command)
    before = unchanged(table)
    command, offers = decide(table, rows)
    assert command is None and offers == [] and unchanged(table) == before
    table.reject("GROWTH", decision="REVIEW")
    stages.append(dict(seat="p2", stage="WAIT", modelDeclined=True))
    table.seat("p1")
    KIT["scene"](table, "Сверяю отметки шлюза и записываю новый мирный путь.")
    assert table.view["growth"]["mode"] == "REVIEW"
    command, offers = decide(table, rows, "REVIEW", "PAUSE")
    assert len(offers) == 2 and table.view["growth"]["mode"] == "CHOOSE" and table.model.reviews == 2
    assert STORED(table.folder)[1]["growth"]["gains"] == {}
    restored(table, command)
    evidence = table.view["growth"]["evidence"]
    stages.append(dict(seat="p1", stage="CHOOSE", evidence=evidence, deferred=True))
    table.seat("p2")
    assert table.view["growth"]["mode"] == "CHOOSE" and table.view["growth"]["evidence"] == evidence
    stages.append(dict(seat="p2", stage="CHOOSE", refusal=pause(table, rows)))
    restored(table)
    return stages, evidence


def award(table, rows, seat, choice, evidence):
    table.seat(seat)
    before = copy.deepcopy(STORED(table.folder)[1])
    assert before["actors"][seat]["availableHitDice"] == [], "PREVIOUS_SPEND_NOT_RETAINED"
    neighbour = next(s for s in ("p1", "p2") if s != seat)
    table.reject("GROWTH", seat=neighbour, decision="ROLL")
    table.reject("GROWTH", decision=choice, gain=999)
    calls = list(table.model.calls)
    command, offers = decide(table, rows, choice)
    assert len(offers) == 1 and table.model.calls == calls
    earned = copy.deepcopy(table.view["growth"])
    assert earned["mode"] == "EARNED" and earned["level"] == 2 and earned["evidence"] == evidence
    assert STORED(table.folder)[1]["actors"][neighbour] == before["actors"][neighbour]
    assert table.view["runtime"]["availableHitDice"] == [earned["die"]]
    restored(table, command)
    invalid(table)
    before = unchanged(table)
    command2, offers = decide(table, rows)
    assert command2 is None and offers == [] and unchanged(table) == before
    receipt = dict(seat=seat, decision=choice, face=earned["face"], gain=earned["gain"],
                   revision=table.view["revision"])
    return receipt, dict(seat=seat, stage="EARNED", growth=earned)


def sample(home, root, env, model):
    model.calls, model.public, model.review_windows, model.reviews, model.resting = [], [], [], 0, False
    table = KIT["setup"](home, root / "table", env, model, ["WARLOCK", "FIGHTER"],
                         names=("Севера", "Тихон"), premise="Два картографа исследуют тихие каналы города шлюзов.")
    rows, awards = [], []
    stages, evidence = review(table, rows)
    for seat, choice in (("p1", "FIXED"), ("p2", "ROLL")):
        receipt, stage = award(table, rows, seat, choice, evidence)
        awards.append(receipt)
        stages.append(stage)
    for seat in ("p1", "p2"):
        table.seat(seat)
        assert table.view["growth"]["mode"] == "EARNED"
    restored(table)
    assert not model.failures and model.calls.count("ADVANCEMENT") == 2
    assert set(STORED(table.folder)[1]["growth"]["gains"]) == {"p1", "p2"}
    with closing(KIT["database"](table.folder)) as db:
        KIT["verify_current_schema"](db)
        commands = db.execute("SELECT seat,verb,input FROM campaign_event_trail WHERE verb='GROWTH' ORDER BY revision").fetchall()
    assert [(s, json.loads(i)["decision"]) for s, _, i in commands] == [
        ("p2", "REVIEW"), ("p1", "REVIEW"), ("p1", "FIXED"), ("p2", "ROLL")]
    WRITE(root / "decisions.json", rows)
    return dict(status="PASS", provider="SCRIPTED", playerController="SCRIPTED", scope="PACKAGED_JVM_STREAM_SQLITE",
                heroes=[dict(seat="p1", basis="WARLOCK"), dict(seat="p2", basis="FIGHTER")],
                stages=stages, awards=awards, growthCommands=commands, restarts=table.restarts,
                streamProcesses=table.process_count, modelCalls=model.calls, reviewWindows=model.review_windows,
                previouslySpentHitDiceNotRestored=True,
                bounds="Only first advancement 1->2, WARLOCK/FIGHTER; no wounds/spent slots, live judgement, browser, voice or human proof")


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, root = (Path(value).resolve() for value in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    result = dict(status="IN_PROGRESS", distribution=str(home),
                  verification={name: hashlib.sha256(Path(__file__).with_name(name).read_bytes()).hexdigest()
                                for name in (Path(__file__).name, "campaign-spoken-growth.py", "campaign-growth.py")},
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), KIT["Provider"]) as model:
        model.calls, model.failures = [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-spoken-growth", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            result.update(sample(home, root, env, model))
        except Exception as error:
            result.update(status="FAIL", error=type(error).__name__ + ": " + str(error))
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            active = getattr(model, "active", None)
            if active is not None:
                WRITE(root / "views.json", active.views)
                active.restart()
            result["providerFailures"] = model.failures
            WRITE(root / "proof.json", result)
            model.shutdown()
    print(json.dumps(result, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
