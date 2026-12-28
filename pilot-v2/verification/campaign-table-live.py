#!/usr/bin/env python3
"""Replay synthetic player questions against a configured local Architect and GM.

python3 -B verification/campaign-table-live.py DIST CASES.json NEW_OUTPUT
CASES is a JSON list of {"seats": 1..4, "premise": "...", "questions": ["...", "..."]}.
Only use reviewed fictional inputs. No browser, real player, cloud key or pre-existing save required.
"""
import json
import os
import re
import runpy
import sys
from pathlib import Path
from types import SimpleNamespace

bots = runpy.run_path(str(Path(__file__).with_name("campaign-table-bots.py")))
stored = bots["stored"]
METRIC = re.compile(r"^STORY_METRICS role=(\w+) calls=(\d+) .*?ms=(\d+) completed=(true|false)", re.M)


def metrics(folder):
    result = []
    for log in sorted(folder.glob("jvm-stream-*.stderr"), key=lambda f: int(f.stem.split("-")[-1])):
        for role, calls, ms, success in METRIC.findall(log.read_text(errors="replace")):
            result.append(dict(role=role, calls=int(calls), ms=int(ms), completed=success == "true"))
    return result


def validate(cases):
    if not isinstance(cases, list) or not cases:
        raise ValueError("Expected one or more synthetic tables")
    for case in cases:
        if not isinstance(case, dict) or set(case) != {"seats", "premise", "questions"}:
            raise ValueError("Expected seats, premise and questions")
        if type(case["seats"]) is not int or not 1 <= case["seats"] <= 4:
            raise ValueError("Expected 1–4 seats")
        q = case["questions"]
        if not isinstance(q, list) or len(q) != 2 or not all(
                isinstance(v, str) and v.strip() for v in [case["premise"], *q]):
            raise ValueError("Supply a world and two nonempty questions")


def ask(p, question):
    before = metrics(p.folder)
    _, start = stored(p.folder)
    cmd = p.say(question, "QUESTION")
    response = p.view["answer"]
    assert response["kind"] == "ANSWER" and response["reply"].strip()
    calls = metrics(p.folder)
    assert any(r["role"] == "GM" and r["completed"] for r in calls[len(before):])
    p.resume(cmd)
    assert metrics(p.folder) == calls
    _, end = stored(p.folder)
    assert all(start.get(k) == end.get(k) for k in ("actors", "minute", "party", "pack", "battle"))
    assert start["base"]["story"]["world"]["place"] == end["base"]["story"]["world"]["place"]
    return response["reply"]


def play(p, case):
    heroes = [dict(seat=f"p{i}", character=name, basis="FIGHTER", skin=None)
              for i, name in enumerate(("Лада", "Егор", "Вера", "Павел")[:case["seats"]], 1)]
    p.handoffs = 0
    p.step("CREATE", starter="p1", heroes=heroes, premise=case["premise"])
    assert p.view["phase"] == "DRAFT" and p.view["company"]["premise"] == case["premise"]
    assert any(m["role"] == "ARCHITECT" and m["completed"] for m in metrics(p.folder))
    world = p.view["world"]
    p.step("ACCEPT")
    for hero in heroes:
        p.seat(hero["seat"])
        p.step("SHEET", **bots["SHEET"])
    first = ask(p, case["questions"][0])
    rows, old = stored(p.folder)
    before = metrics(p.folder)
    p.restart()
    p.resume()
    retry = p.step("CONTINUE")
    p.resume(retry)
    p.restart()
    p.resume(retry)
    assert metrics(p.folder) == before
    after, state = stored(p.folder)
    assert after[:-1] == rows and len({row[1] for row in after}) == 2
    assert old["actors"] == state["actors"] and old["minute"] == state["minute"]
    p.seat("p1")
    second = ask(p, case["questions"][1])
    p.restart()
    p.resume()
    p.restart()
    rows, state = stored(p.folder)
    assert len({r[0] for r in rows}) == 1 and len({r[1] for r in rows}) == 2
    assert [r[2:6] for r in rows] == p.events and len(state["actors"]) == len(heroes)
    assert state["base"]["story"]["group"]["premise"] == case["premise"]
    (p.folder / "review.json").write_text(json.dumps(dict(world=world, answers=[first, second]),
                                                       ensure_ascii=False, indent=2) + "\n")
    return dict(seats=len(heroes), events=len(rows), handoffs=p.handoffs, sessions=2, metrics=metrics(p.folder))


def main():
    if not __debug__ or len(sys.argv) != 4:
        raise SystemExit(__doc__)
    home, source, out = (Path(s).resolve() for s in sys.argv[1:])
    cases = json.loads(source.read_text(encoding="utf-8"))
    validate(cases)
    assert (home / "bin/server-app").is_file()
    env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME", "AETHERION_AI_KEY_FILE") if k in os.environ}
    env.update(AETHERION_AI_PORT=os.environ["AETHERION_AI_PORT"], AETHERION_AI_MODEL=os.environ["AETHERION_AI_MODEL"],
               LANG="C.UTF-8", LC_ALL="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_RECALL="0", AETHERION_STORY_METRICS="1")
    assert 1 <= int(env["AETHERION_AI_PORT"]) <= 65535 and env["AETHERION_AI_MODEL"].strip()
    out.mkdir(mode=0o700)
    report = dict(provider="CONFIGURED_LOOPBACK", model=env["AETHERION_AI_MODEL"], playerController="SCRIPTED",
                  scope="PACKAGED_JVM_STREAM", status="IN_PROGRESS", tables=[])
    for i, case in enumerate(cases, 1):
        folder = out / f"table-{i}"
        folder.mkdir(mode=0o700)
        p = bots["Table"](home, folder, env, SimpleNamespace(calls=[]), stream_timeout_seconds=360)
        try:
            row = play(p, case)
            row["status"] = "PASS"
        except Exception as error:
            row = dict(seats=case["seats"], status="FAIL", error=type(error).__name__,
                       revision=p.view["revision"], metrics=metrics(folder))
            import traceback
            (folder / "failure.txt").write_text("".join(traceback.format_tb(error.__traceback__)))
        finally:
            p.restart()
        report["tables"].append(row)
        print(i, row["seats"], row["status"], flush=True)
        if i == len(cases):
            report["status"] = "PASS" if all(t["status"] == "PASS" for t in report["tables"]) else "FAIL"
        (out / "proof.json").write_text(json.dumps(report, indent=2) + "\n")
    if report["status"] != "PASS":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
