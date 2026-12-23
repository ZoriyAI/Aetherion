"""Independent-seed diagnostics of two original Python matrix cells, never a gate.

python3 -IB scripts/focused-matrix.py --runs 250 --seeds 101,202,303 --output /tmp/fresh.json
This executes the digest-pinned original simulator, not src/game.ts.
"""
import argparse
import csv
import hashlib
import json
from pathlib import Path
import random
import runpy

ROOT = Path(__file__).resolve().parents[1]
SIM = ROOT / "scripts/v14_master_dnd2024_world_physics_sim.py"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=int, default=250)
    parser.add_argument("--seeds", default="101,202,303")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    seeds = [int(value) for value in args.seeds.split(",")]
    if not 1 <= args.runs <= 10000 or len(set(seeds)) != len(seeds) or any(not 0 <= s <= 4294967295 for s in seeds):
        parser.error("Use 1..10000 trials and distinct uint32 seeds")
    paths = [SIM, ROOT / "scripts/v10-parity.py", ROOT / "scripts/focused-matrix.py", ROOT / "docs/balance-v14.csv"]
    def hashes():
        return {str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest() for path in paths}
    before = hashes()
    adapter = runpy.run_path(str(ROOT / "scripts/v10-parity.py"))
    if before[str(SIM.relative_to(ROOT))] != adapter["SOURCE_SHA256"]:
        raise ValueError("Unexpected original simulator source")
    model = runpy.run_path(str(SIM))
    with (ROOT / "docs/balance-v14.csv").open() as stream:
        baseline = list(csv.DictReader(stream))
    rows = []
    for cls, level, difficulty in [("Bard", 3, "Boss"), ("Cleric", 1, "High")]:
        original = next(row for row in baseline if row["roster"] == cls and int(row["level"]) == level and row["difficulty"] == difficulty)
        for seed in seeds:
            random.seed(seed)
            wins = deaths = 0
            for _ in range(args.runs):
                heroes = [model["build_hero"](cls, level, 1, geared=level >= 3)]
                enemies = model["spawn_encounter"](level, 1, difficulty, 0, heroes)
                won, instant = model["sim_combat_authentic"](heroes, enemies)
                wins += int(won)
                deaths += int(instant)
            rows.append({"classId": cls.lower(), "level": level, "difficulty": difficulty.lower(), "seed": seed, "runs": args.runs, "wins": wins, "instantDeaths": deaths, "winRate": wins / args.runs, "originalBaseline": original})
    after = hashes()
    report = {"engine": "original digest-pinned Python v14 simulator; does not exercise live TypeScript", "configuration": {"runs": args.runs, "seeds": seeds}, "sourceHashes": before, "sourceHashesAfter": after, "sourceUnchanged": before == after, "rows": rows}
    with args.output.open("x", encoding="utf-8") as stream:
        json.dump(report, stream, indent=2)
        stream.write("\n")
    print(json.dumps({"output": str(args.output), "sourceUnchanged": report["sourceUnchanged"], "rows": rows}))
    if before != after:
        raise SystemExit("Source changed during measurement")


if __name__ == "__main__":
    main()
