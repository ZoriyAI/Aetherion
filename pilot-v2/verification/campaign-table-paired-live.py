#!/usr/bin/env python3
"""Opt-in loopback comparison from ONE fresh synthetic four-seat campaign.

python3 -B verification/campaign-table-paired-live.py BEFORE AFTER CASES.json NEW_OUTPUT --live
See campaign-table-paired-live-RU.md. No existing save is accepted as input.
"""
import argparse
import copy
import hashlib
import json
import os
import runpy
import sqlite3
import sys
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace


def backup(source, destination):
    """Copy only this run's database, retaining the source and all sidecars."""
    destination.touch(mode=0o600, exist_ok=False)
    with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as src:
        with closing(sqlite3.connect(destination)) as dst:
            dst.execute("PRAGMA journal_mode=PERSIST")
            dst.execute("PRAGMA temp_store=MEMORY")
            src.backup(dst)
            assert dst.execute("PRAGMA integrity_check").fetchone() == ("ok",)
            assert not dst.execute("PRAGMA foreign_key_check").fetchall()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


live = runpy.run_path(str(Path(__file__).with_name("campaign-table-live.py")))
metrics = live["metrics"]


def question(table, words, stored, record, key):
    """Record the actual answer; verify only question-state and receipt invariants."""
    _, before = stored(table.folder)
    start = metrics(table.folder)
    receipt = table.say(words, "QUESTION")
    answer = copy.deepcopy(table.view["answer"])
    record[key] = answer
    _, after = stored(table.folder)
    assert all(before.get(k) == after.get(k) for k in ("actors", "minute", "party", "pack", "battle"))
    assert before["base"]["story"]["world"]["place"] == after["base"]["story"]["world"]["place"]
    # Same command and operation identity: no new user action or model request intended.
    calls = metrics(table.folder)
    assert answer["kind"] == "ANSWER" and answer["reply"].strip()
    assert any(m["role"] == "GM" and m["completed"] for m in calls[len(start):]), "No completed GM call"
    table.resume(receipt)
    assert metrics(table.folder) == calls
    return receipt


def write_report(out, report):
    (out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    lines = ["Парное локальное наблюдение. Семантическая оценка: ТРЕБУЕТСЯ ЧЕЛОВЕК.",
             "Успех протокольных проверок не доказывает верность воспоминаний."]
    if "firstAnswer" in report:
        lines += ["", "ПЕРВЫЙ ОТВЕТ ГМ (предложение ещё не принято):",
                  json.dumps(report["firstAnswer"], ensure_ascii=False, indent=2)]
    for row in report["branches"]:
        lines += ["", f"ПАРА {row['pair']} / {row['version']} / {row['status']}"]
        if "continuedView" in row:
            lines += ["Проекция после CONTINUE:", json.dumps(row["continuedView"], ensure_ascii=False, indent=2)]
        if "answer" in row:
            lines += ["Ответ после перезапуска:", json.dumps(row["answer"], ensure_ascii=False, indent=2)]
        if "errorType" in row:
            lines += [f"Стадия: {row['stage']}; ошибка: {row['errorType']}"]
    (out / "answers.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("before", "after", "cases", "output"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--case", type=int, default=1, help="1-based case selection; selected case must have four seats")
    parser.add_argument("--live", action="store_true", help="explicitly permit local Architect/GM requests")
    args = parser.parse_args()
    if not __debug__ or not args.live:
        parser.error("Assertions and explicit --live are required; no game was opened")
    bots, stored = live["bots"], live["stored"]
    cases = json.loads(args.cases.read_text(encoding="utf-8"))
    live["validate"](cases)
    if not 1 <= args.case <= len(cases) or cases[args.case - 1]["seats"] != 4:
        parser.error("Select a synthetic four-seat case")
    case = cases[args.case - 1]
    homes = {name: getattr(args, name).resolve() for name in ("before", "after")}
    if not all((home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
               for home in homes.values()):
        parser.error("Both inputs must be extracted server distributions with catalogs")
    # Same minimal environment for every branch. No hosted provider or inherited JVM options.
    env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME", "AETHERION_AI_KEY_FILE") if k in os.environ}
    port, model = os.environ.get("AETHERION_AI_PORT", ""), os.environ.get("AETHERION_AI_MODEL", "")
    if not port.isascii() or not port.isdigit() or not 1 <= int(port) <= 65535 or not model.strip():
        parser.error("Configure the local model port and model name before opting in")
    env.update(AETHERION_AI_PORT=port, AETHERION_AI_MODEL=model, LANG="C.UTF-8", LC_ALL="C.UTF-8",
               TABLE_BOTS_STREAM="1", AETHERION_STORY_METRICS="1", AETHERION_RECALL="0")
    os.umask(0o077)
    out = args.output.resolve()
    out.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", semanticStatus="HUMAN_REVIEW_REQUIRED", provider="CONFIGURED_LOOPBACK",
                  playerController="SCRIPTED", seats=4, selectedCase=args.case, pairs=3, branches=[],
                  limitation="No browser, physical phone, human play or semantic acceptance; server metrics only, no independent provider counts",
                  artifacts={name: {"catalogSha256": digest(home / "data/catalog-v2.sqlite"),
                                    "jars": {p.name: digest(p) for p in sorted((home / "lib").glob("*.jar"))}}
                             for name, home in homes.items()})
    assert report["artifacts"]["before"]["catalogSha256"] == report["artifacts"]["after"]["catalogSha256"]
    write_report(out, report)

    def table(home, name):
        folder = out / name
        folder.mkdir(mode=0o700, exist_ok=False)
        probe = bots["Table"](home, folder, env, SimpleNamespace(calls=[]), stream_timeout_seconds=360)
        probe.handoffs = 0
        return probe

    base = table(homes["before"], "fresh-world")
    try:
        heroes = [dict(seat=f"p{i}", character=name, basis="FIGHTER", skin=None)
                  for i, name in enumerate(("Ася", "Тимур", "Нина", "Лев"), 1)]
        base.step("CREATE", starter="p1", heroes=heroes, premise=case["premise"])
        report["world"] = copy.deepcopy(base.view["world"])
        base.step("ACCEPT")  # Accepts the world draft, never an NPC offer.
        for hero in heroes:
            base.seat(hero["seat"])
            base.step("SHEET", **bots["SHEET"])
        base.seat("p1")
        question(base, case["questions"][0], stored, report, "firstAnswer")
        report["baseMetrics"] = metrics(base.folder)
        assert any(m["role"] == "ARCHITECT" and m["completed"] for m in report["baseMetrics"])
        base_response = copy.deepcopy(base.response)
    finally:
        write_report(out, report)
        base.restart()
    baseline = out / "question-backup.sqlite"
    backup(base.folder / "campaign.sqlite", baseline)
    baseline_digest = digest(baseline)
    baseline_state = stored(base.folder)
    report["baselineSha256"] = baseline_digest
    write_report(out, report)
    failed = False
    for pair in range(1, 4):
        # Alternate order to expose (not eliminate) local provider order effects.
        order = ("before", "after") if pair % 2 else ("after", "before")
        for version in order:
            row = dict(pair=pair, version=version, status="IN_PROGRESS", stage="BACKUP")
            report["branches"].append(row)
            probe = table(homes[version], f"pair-{pair}-{version}")
            try:
                assert digest(baseline) == baseline_digest
                backup(baseline, probe.folder / "campaign.sqlite")
                assert stored(probe.folder) == baseline_state
                probe.response = copy.deepcopy(base_response)
                row["stage"] = "PROJECTION_COMPATIBILITY"
                probe.resume()
                row["stage"] = "CONTINUE"
                continued = probe.step("CONTINUE")
                row["continuedView"] = copy.deepcopy(probe.view)
                probe.restart()
                row["stage"] = "RESTART_AND_CONTINUE_RECEIPT"
                probe.resume(continued)
                assert not metrics(probe.folder)
                probe.seat("p1")
                row["stage"] = "QUESTION_AND_RECEIPT_RETRY"
                question_receipt = question(probe, case["questions"][1], stored, row, "answer")
                # Retry that question receipt again across a distinct JVM lifetime.
                calls = metrics(probe.folder)
                probe.restart()
                probe.resume(question_receipt)
                assert metrics(probe.folder) == calls
                row["metrics"] = calls
                row["status"] = "PROTOCOL_CHECKS_COMPLETED"
                row["stage"] = "COMPLETE"
                row["events"] = len(stored(probe.folder)[0])
            except (Exception, KeyboardInterrupt) as error:
                failed = True
                row.update(status="FAILED", errorType=type(error).__name__)
                if isinstance(error, KeyboardInterrupt):
                    raise
            finally:
                try:
                    probe.restart()
                finally:
                    write_report(out, report)
            print(f"pair={pair} version={version} status={row['status']} semantic=HUMAN_REVIEW_REQUIRED", flush=True)
    assert digest(baseline) == baseline_digest
    report["status"] = "FAILED" if failed else "OBSERVATIONS_RECORDED"
    write_report(out, report)
    return int(failed)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (Exception, KeyboardInterrupt) as failure:
        # Do not emit tracebacks, absolute paths, command payloads or key-file contents.
        print(f"ERROR paired-live type={type(failure).__name__}; retained output may be incomplete", file=sys.stderr)
        sys.exit(130 if isinstance(failure, KeyboardInterrupt) else 1)
