"""Reproduce each original v14 matrix row, then run an independent L2 safety sample."""
import argparse
import csv
import hashlib
import io
from pathlib import Path
import random
import runpy

ROOT = Path(__file__).resolve().parents[1]
SIM = ROOT / "scripts/v14_master_dnd2024_world_physics_sim.py"
adapter = runpy.run_path(str(ROOT / "scripts/v10-parity.py"))
if hashlib.sha256(SIM.read_bytes()).hexdigest() != adapter["SOURCE_SHA256"]:
    raise ValueError("Unexpected simulator version")
model = runpy.run_path(str(SIM))
inputs = adapter["matrix_inputs"](model)
trials = inputs["TRIALS"]


def sample(rosters, levels):
    random.seed(2026)
    for group, roster in rosters.items():
        size = len(roster)
        for level in levels:
            for difficulty, (low, high) in inputs["TARGETS"].items():
                wins = deaths = 0
                for _ in range(trials):
                    heroes = [model["build_hero"](cls, level, size, geared=level >= 3) for cls in roster]
                    enemies = model["spawn_encounter"](level, size, difficulty, 0, heroes)
                    win, instant = model["sim_combat_authentic"](heroes, enemies)
                    wins += win
                    deaths += instant
                rate = 100 * wins / trials
                yield (group, level, difficulty, wins, trials, rate, low, high,
                       "OK" if low <= rate <= high else "OUT", deaths)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true", help="explicitly update CSV instead of checking it")
    args = parser.parse_args()
    solo = {cls: [cls] for cls in model["ALL_12_CLASSES"]}
    rows = list(sample({**solo, **inputs["PARTIES"]}, (1, 3, 5, 8)))
    safety = list(sample(solo, (2,)))
    missed = [r for r in rows if r[8] == "OUT"]
    print(f"Matrix {len(rows) - len(missed)}/{len(rows)} in band, {len(rows)*trials} fights")
    for row in missed:
        print(f"{row[0]} L{row[1]} {row[2]} {row[5]:.1f}% [{row[6]}, {row[7]}]")
    for level, cases in [(1, [r for r in rows if r[1] == 1 and r[0] in solo]), (2, safety)]:
        instant = sum(row[9] for row in cases)
        print(f"L{level} Solo massive damage instant deaths {instant}/{len(cases)*trials}")
        if instant or len(cases) != 48:
            raise SystemExit("Solo safety regression or missing scenarios")
    if len(rows) != 240 or trials != 250 or any(row[0] not in solo for row in missed) or len(missed) > 12:
        raise SystemExit("Matrix coverage or acceptance failed")
    data = io.StringIO()
    writer = csv.writer(data, lineterminator="\n")
    writer.writerow(["roster","level","difficulty","wins","trials","percent","min","max","status","instant_deaths"])
    writer.writerows(rows)
    output = ROOT / "docs/balance-v14.csv"
    if args.write:
        output.write_text(data.getvalue(), encoding="utf-8")
    elif output.read_text(encoding="utf-8") != data.getvalue():
        raise SystemExit("Matrix differs from the checked-in report")


if __name__ == "__main__":
    main()
