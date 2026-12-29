#!/usr/bin/env python3
"""Run python3 -B campaign-level-boundary.py DIST NEW_OUTPUT.

Measure the first unavailable level on five fresh one-to-four-seat campaigns.
A successful run confirms the current cap, not level 10 support. If progression
changes, fail visibly and extend the probe before updating the acceptance report.
Never edit saved characters or change the rolls to force advancement.
"""
import hashlib
import os
import runpy
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

growth = runpy.run_path(str(Path(__file__).with_name("campaign-growth.py")))
write, stored = growth["write"], growth["stored"]


def measure(home, folder, env, model, classes):
    model.calls, model.public, model.review_windows = [], [], []
    model.reviews, model.resting, model.failures = 1, False, []
    p = growth["setup"](home, folder, env, model, classes)
    try:
        growth["scene"](p)
        p.step("GROWTH", decision="REVIEW")
        for seat in p.classes:
            p.seat(seat)
            old = p.view["runtime"]
            p.step("GROWTH", decision="FIXED")
            earned = growth["growth"](p, "EARNED", 2)
            for field in ("currentHp", "maxHp"):
                assert p.view["runtime"][field] == old[field] + earned["gain"]
            assert p.view["runtime"]["availableHitDice"] == old["availableHitDice"] + [earned["die"]]
        p.checkpoint()
        attempts = []
        for seat, basis in p.classes.items():
            p.seat(seat)
            growth["scene"](p, "Проверяю иной проход после отдыха и роста, сохраняя решения жителей.")
            growth["growth"](p, "EARNED", 2)
            for decision in ("REVIEW", "FIXED", "ROLL"):
                # reject checks HTTP 400, unchanged events and state, no extra model call, and a readback.
                p.reject("GROWTH", decision=decision)
                attempts.append(dict(seat=seat, basis=basis, decision=decision, status=400))
        p.step("CONTINUE")
        p.checkpoint()
        for seat in p.classes:
            p.seat(seat)
            growth["growth"](p, "EARNED", 2)
        events, _ = stored(folder)
        assert len({row[1] for row in events}) == 2 and [row[2:6] for row in events] == p.events
        with growth["database"](folder) as db:
            assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
            assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert not model.failures, model.failures
        row = dict(classes=classes, attempts=attempts, reached=2, firstBoundary="2->3",
                   continuation=True, restarts=p.restarts, events=len(events))
        write(folder / "proof.json", row)
        return row
    finally:
        p.restart()


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="INCOMPLETE", target=10, controller="SCRIPTED", provider="SCRIPTED",
                  humanAcceptance=False, tables=[], jars={
                      p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))
                  })
    with HTTPServer(("127.0.0.1", 0), growth["Provider"]) as model:
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-level-boundary", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            for n, classes in enumerate(growth["TABLES"], 1):
                report["tables"].append(measure(home, root / f"table-{n}", env, model, classes))
                write(root / "proof.json", report)
            assert len({c for row in report["tables"] for c in row["classes"]}) == 12
            assert sum(len(row["attempts"]) for row in report["tables"]) == 36
            report.update(status="BOUNDARY_CONFIRMED", unreachableAfterRejection=list(range(4, 11)))
            print("12 classes reached level 2. Transition 2->3 rejected 36 times. Levels 4-10 unreachable.")
        finally:
            write(root / "proof.json", report)
            model.shutdown()


if __name__ == "__main__":
    main()
