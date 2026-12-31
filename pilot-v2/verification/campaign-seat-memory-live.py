#!/usr/bin/env python3
"""Opt-in fresh four-seat memory observation on ONE extracted distribution.

python3 -B verification/campaign-seat-memory-live.py DIST NEW_OUTPUT --live
No existing save input. See campaign-seat-memory-live-RU.md.
"""
import argparse
import copy
import json
import logging
import os
import runpy
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

paired = runpy.run_path(str(Path(__file__).with_name("campaign-table-paired-live.py")))
live = paired["live"]
metrics, question, digest = paired["metrics"], paired["question"], paired["digest"]
stored, bots = live["stored"], live["bots"]
LOG = logging.getLogger("seat-memory")


def reason(error):
    if isinstance(error, KeyboardInterrupt):
        return "CANCELLED"
    if isinstance(error, (TimeoutError, subprocess.TimeoutExpired)):
        return "TIMEOUT"
    if isinstance(error, AssertionError):
        return "INVARIANT"
    if isinstance(error, OSError):
        return "IO_FAILURE"
    if isinstance(error, (ValueError, KeyError, TypeError)):
        return "INVALID_DATA"
    return "UNKNOWN"


def write_report(out, report):
    (out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    lines = ["Память мест: семантическая оценка ТРЕБУЕТСЯ ЧЕЛОВЕК.",
             "Протокольные проверки не доказывают правильность ответа или приватность контекста модели."]
    for row in report["observations"]:
        lines += ["", f"{row['step']} / {row['seat']}",
                  json.dumps(row, ensure_ascii=False, indent=2)]
    (out / "answers.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")


def observe(probe, case, report, save):
    def stage(name):
        report["stage"] = name
        save()

    def ask(name, words):
        stage(name)
        row = dict(step=name, seat=probe.view["seat"], question=words)
        report["observations"].append(row)
        receipt = question(probe, words, stored, row, "answer")
        row["status"] = "PROTOCOL_CHECKS_COMPLETED"
        row["metricsAfter"] = metrics(probe.folder)
        save()
        return receipt

    stage("CREATE")
    heroes = [dict(seat=f"p{i}", character=name, basis="FIGHTER", skin=None)
              for i, name in enumerate(("Ася", "Тимур", "Нина", "Лев"), 1)]
    probe.step("CREATE", starter="p1", heroes=heroes, premise=case["premise"])
    assert probe.view["phase"] == "DRAFT" and probe.view["company"]["premise"] == case["premise"]
    report["world"] = copy.deepcopy(probe.view["world"])
    assert any(m["role"] == "ARCHITECT" and m["completed"] for m in metrics(probe.folder))
    probe.step("ACCEPT")  # World draft only: no acceptance of any nickname.
    stage("SHEETS")
    for hero in heroes:
        probe.seat(hero["seat"])
        probe.step("SHEET", **bots["SHEET"])
    probe.seat("p1")
    ask("P1_NICKNAME", case["questions"][0])
    stage("HANDOFF_P2")
    calls = metrics(probe.folder)
    probe.seat("p2")
    assert probe.view.get("answer") is None, "P1 answer survived handoff"
    assert metrics(probe.folder) == calls
    # Static input only: the runner never inserts P1's answer into P2's question.
    ask("P2_RECALL_WITHOUT_P1_ANSWER", case["questions"][1])
    stage("HANDOFF_P3")
    calls = metrics(probe.folder)
    probe.seat("p3")
    assert probe.view.get("answer") is None
    assert metrics(probe.folder) == calls
    third_receipt = ask("P3_INDEPENDENT", "Что сейчас видно на открытой площадке у причала? Я только осматриваюсь, ничего не трогаю.")
    before = stored(probe.folder)
    calls = metrics(probe.folder)
    stage("RESTART_AND_P3_RECEIPT")
    probe.restart()
    probe.resume(third_receipt)
    assert stored(probe.folder) == before and metrics(probe.folder) == calls
    stage("CONTINUE")
    continued = probe.step("CONTINUE")
    report["continuedView"] = copy.deepcopy(probe.view)
    probe.resume(continued)
    rows, state = stored(probe.folder)
    assert rows[:-1] == before[0] and len(rows) == len(before[0]) + 1
    assert len({r[0] for r in rows}) == 1 and len({r[1] for r in rows}) == 2
    assert all(before[1].get(k) == state.get(k) for k in ("actors", "minute", "party", "pack", "battle"))
    assert before[1]["base"]["story"]["world"]["place"] == state["base"]["story"]["world"]["place"]
    assert metrics(probe.folder) == calls
    stage("RETURN_P1")
    probe.seat("p1")
    assert probe.view.get("answer") is None
    assert metrics(probe.folder) == calls
    final_receipt = ask("P1_RECALL_AFTER_RESTART", case["questions"][1])
    stage("FINAL_RECEIPT_RESTART")
    calls = metrics(probe.folder)
    final = stored(probe.folder)
    probe.restart()
    probe.resume(final_receipt)
    assert stored(probe.folder) == final and metrics(probe.folder) == calls
    rows, state = stored(probe.folder)
    assert [r[2:6] for r in rows] == probe.events
    assert len({r[0] for r in rows}) == 1 and len({r[1] for r in rows}) == 2
    assert len(state["actors"]) == 4
    assert state["base"]["story"]["group"]["premise"] == case["premise"]
    report.update(events=len(rows), sessions=2, handoffs=probe.handoffs, metrics=calls)


def execute(probe, case, report, save):
    try:
        observe(probe, case, report, save)
        report.update(status="OBSERVATIONS_RECORDED", stage="COMPLETE")
        LOG.info("stage=COMPLETE reason=NONE attempt=1 outcome=RECORDED")
    except (Exception, KeyboardInterrupt) as error:
        report.update(status="CANCELLED" if isinstance(error, KeyboardInterrupt) else "FAILED",
                      reason=reason(error), errorType=type(error).__name__)
        LOG.log(logging.WARNING if isinstance(error, KeyboardInterrupt) else logging.ERROR,
                "stage=%s reason=%s attempt=1 outcome=%s", report["stage"], reason(error), report["status"])
    finally:
        try:
            probe.restart()
        except (Exception, KeyboardInterrupt) as error:
            report["shutdownFailure"] = dict(reason=reason(error), errorType=type(error).__name__)
            report["status"] = "CANCELLED" if isinstance(error, KeyboardInterrupt) else "FAILED"
            LOG.log(logging.WARNING if isinstance(error, KeyboardInterrupt) else logging.ERROR,
                    "stage=SHUTDOWN reason=%s attempt=1 outcome=%s", reason(error), report["status"])
        save()
    return 0 if report["status"] == "OBSERVATIONS_RECORDED" else 130 if report["status"] == "CANCELLED" else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--live", action="store_true", help="permit configured loopback Architect/GM requests")
    args = parser.parse_args()
    if not __debug__ or not args.live:
        parser.error("Assertions and explicit --live required; no game opened")
    source = Path(__file__).with_name("campaign-table-paired-cases.json")
    cases = json.loads(source.read_text(encoding="utf-8"))
    live["validate"](cases)
    case = cases[1]
    assert case["seats"] == 4
    home = args.dist.resolve()
    if not (home / "bin/server-app").is_file() or not (home / "data/catalog-v2.sqlite").is_file():
        parser.error("DIST must be an extracted server distribution with catalog")
    port, model = os.environ.get("AETHERION_AI_PORT", ""), os.environ.get("AETHERION_AI_MODEL", "")
    if not port.isascii() or not port.isdigit() or not 1 <= int(port) <= 65535 or not model.strip():
        parser.error("Configure the loopback model port and model name")
    env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME", "AETHERION_AI_KEY_FILE") if k in os.environ}
    env.update(AETHERION_AI_PORT=port, AETHERION_AI_MODEL=model, LANG="C.UTF-8", LC_ALL="C.UTF-8",
               AETHERION_MODEL_RECOVERY_MS=os.environ.get("AETHERION_MODEL_RECOVERY_MS", "105000"),
               TABLE_BOTS_STREAM="1", AETHERION_STORY_METRICS="1", AETHERION_RECALL="0")
    os.umask(0o077)
    out = args.output.resolve()
    out.mkdir(mode=0o700, exist_ok=False)
    folder = out / "fresh-world"
    folder.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", stage="SETUP", semanticStatus="HUMAN_REVIEW_REQUIRED",
                  provider="CONFIGURED_LOOPBACK", playerController="SCRIPTED", seats=4, selectedCase=2,
                  observations=[], casesSha256=digest(source),
                  artifacts=dict(catalogSha256=digest(home / "data/catalog-v2.sqlite"),
                                 jars={p.name: digest(p) for p in sorted((home / "lib").glob("*.jar"))}),
                  limitation="No browser, phone, human play, semantic acceptance or independent provider counts; server metrics only")
    save = lambda: write_report(out, report)
    save()
    probe = bots["Table"](home, folder, env, SimpleNamespace(calls=[]), stream_timeout_seconds=360)
    probe.handoffs = 0
    return execute(probe, case, report, save)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s component=seat-memory %(message)s")
    try:
        sys.exit(main())
    except (Exception, KeyboardInterrupt) as error:
        LOG.error("stage=BOUNDARY reason=%s attempt=1 outcome=FAILED type=%s", reason(error), type(error).__name__)
        sys.exit(130 if isinstance(error, KeyboardInterrupt) else 1)
