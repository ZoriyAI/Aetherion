"""Verify first-round evidence and generate UTF-8 CSVs for a human reviewer."""
import csv
import json
import math
import statistics
from collections import Counter
from pathlib import Path

import evaluate
from lab import Replay, STAGES, run_phase

ROOT = Path(__file__).resolve().parent


def require(ok):
    if not ok:
        raise ValueError("trial integrity check failed")


def get_jsonl(path):
    return [json.loads(line) for line in path.read_text().splitlines()]


def by_case(root):
    rows = get_jsonl(root / "results.jsonl")
    plan = evaluate.schedule()
    require(len(plan) == len(rows))
    records = {}
    for (mode, case), row in zip(plan, rows):
        require((mode, case.group, case.name) == (row["mode"], row["group"], row["name"]))
        require(row["status"] == 200 and row["model"] == "typesafe/jev-1.16-20261216")
        ps = row["probabilities"]
        require(set(ps) == set(case.options) and row["choice"] in ps)
        require(abs(sum(evaluate.scalar(x) for x in ps.values()) - 1) < .002)
        require(abs(row["cost"] - row["tokens"] * 2.1e-8) < 1e-10)
        key = (case.group, case.name)
        records.setdefault(key, {})[mode] = row
    return records


def timing(rows):
    times = sorted(r["ms"] for r in rows)
    print(len(rows), "tokens", sum(r["tokens"] for r in rows), "cost", math.fsum(r["cost"] for r in rows),
          "ms median p95 max", statistics.median(times), times[math.ceil(len(times)*.95)-1], times[-1])


def original(records):
    out = [["group", "case", "state", "task", "expected_id", "base", "reverse", "repeat", "choice_text",
            "confidence", "match"]]
    for c in evaluate.TRIALS:
        r = records[c.group, c.name]
        ids = [r[m]["choice"] for m in ("base", "reverse", "repeat")]
        out.append([c.group, c.name, c.state, c.question, c.expected, *ids, c.options[ids[0]],
                    r["base"]["confidence"], "" if not c.expected else ids[0] == c.expected])
        if c.group == "chance":
            print(c.name, Counter(v["choice"] for k, v in r.items() if k not in {"reverse", "joint"}))
    for group in dict.fromkeys(x[0] for x in out[1:]):
        subset = [x for x in out[1:] if x[0] == group]
        print(group, len(subset), "matched", sum(x[-1] is True for x in subset),
              "flip/repeat", sum(x[5]!=x[6] for x in subset), sum(x[5]!=x[7] for x in subset))
    return out


def open_matrix(root):
    rows = json.loads((root / "round2/variants.json").read_text())
    more = json.loads((root / "round2/novelty.json").read_text())
    out = [["id", "тема", "задача", "условие A", "условие Б", "варианты", "выбор А", "выбор Б",
            "А обратный порядок", "А повтор", "А другие ID", "А без паузы", "изменилось с контекстом"]]
    for i in range(64):
        a, b, rev = rows[i*3:i*3+3]
        m = {r["mode"]: r["answer"] for r in more if r["i"] == i}
        out.append([i+1, a["domain"], a["task"], a["context"], b["context"], " | ".join(a["options"].values()),
                    a["selected"], b["selected"], rev["selected"], m["same"], m["ids"], m["compact"],
                    a["selected"] != b["selected"]])
    return out


def thematic(root):
    fields = ["тема", "условие", "совпадение заложено", "эталон", "прямой выбор",
              "общая проверка", "оценка по одному", "обе проверки"]
    rows = [fields]
    for stage in ("perception", "blindtest"):
        for r in json.loads((root / f"round2/{stage}.json").read_text()):
            values = [r["choices"].get(r[k], "—") for k in ("expected","raw","screened","rated","combined")]
            rows.append([stage, r["state"], r["linked"], *values])
    return rows


def check(root=ROOT, export=None):
    records = by_case(root)
    timing([r for case in records.values() for r in case.values()])
    matrix = original(records)
    replay = Replay(root / "round2")
    for stage in STAGES:
        run_phase(replay, stage)
    require(set(replay.rows) == replay.used)
    timing(list(replay.rows.values()))
    for name, data in [("trial-1", matrix), ("64-world-choices", open_matrix(root)),
                       ("144-context-checks", thematic(root))]:
        if export:
            with (export / (name+".csv")).open("x", encoding="utf-8-sig", newline="") as f:
                csv.writer(f).writerows(data)
        else:
            with (root / (name+".csv")).open(encoding="utf-8-sig", newline="") as f:
                require(list(csv.reader(f)) == [[str(x) for x in row] for row in data])
    print("verified offline replay")


if __name__ == "__main__":
    check()
