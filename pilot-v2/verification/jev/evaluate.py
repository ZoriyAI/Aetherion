"""Pinned Jev Decisions probe. Never loads a management key or reads campaign data."""
import argparse
import http.client
import json
import math
import os
import random
import statistics
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from cases import dialogue_cases
from npc import tactics, social
from world import world

MODEL = "typesafe/jev-1.16"
LIMIT = 0.015
TRIALS = [*dialogue_cases(), *tactics(), *social(), *world()]
LOCAL = threading.local()


def schedule():
    trials = []
    randomizer = random.Random(1027)
    for mode in ("base", "reverse", "repeat"):
        group = [(mode, case) for case in TRIALS]
        randomizer.shuffle(group)
        trials.extend(group)
    trials.extend((f"draw{i}", case) for i in range(18) for case in TRIALS if case.group == "chance")
    trials.extend(("joint", case) for case in TRIALS if case.group == "chance")
    return trials


def payload(mode, case):
    criteria = case.options if mode != "reverse" else dict(reversed(list(case.options.items())))
    qs = {"pick": {"type": "choice", "instructions": case.question, "criteria": criteria}}
    if mode == "joint":
        qs["first"] = {"type": "noul", "instructions": "Произойдёт ли исход «" + criteria["a"] + "»?"}
        qs["certainty"] = {"type": "score", "instructions": "Насколько определён исход до броска?",
                           "criteria": ["Нет перевеса", "Один исход вероятнее", "Один исход гарантирован"]}
    return {"model": MODEL, "state": case.state, "questions": qs}


def request(key, data):
    if not hasattr(LOCAL, "conn"):
        LOCAL.conn = http.client.HTTPSConnection("openrouter.ai", timeout=12)
    connection = LOCAL.conn
    start = time.perf_counter()
    try:
        connection.request("POST", "/api/v1/decisions", json.dumps(data, ensure_ascii=False).encode(),
                           {"Content-Type": "application/json", "Authorization": "Bearer " + key})
        response = connection.getresponse()
        raw = response.read(512000)
        ms = round((time.perf_counter() - start) * 1000, 2)
        if response.status != 200:
            return {"status": response.status, "ms": ms}
        return {"status": 200, "ms": ms, "data": json.loads(raw)}
    except (OSError, ValueError, http.client.HTTPException) as exc:
        connection.close()
        return {"status": 0, "error": type(exc).__name__}


def scalar(v, high=1):
    if type(v) not in (int, float) or not math.isfinite(v) or not 0 <= v <= high:
        raise ValueError("invalid number")
    return v


def decode(data, mode, case):
    if data["model"] not in (MODEL, MODEL + ".0", MODEL + "-20261216"):
        raise ValueError("unexpected model")
    usage = data["usage"]
    pick = data["answers"]["pick"]
    ps = pick["probabilities"]
    if set(ps) != set(case.options) or pick["choice"] not in ps:
        raise ValueError("unknown choice")
    if abs(sum(scalar(p) for p in ps.values()) - 1) > 0.002:
        raise ValueError("invalid probabilities")
    result = dict(model=data["model"], choice=pick["choice"], probabilities=ps,
                  confidence=scalar(pick["confidence"]), cost=scalar(usage["cost"]),
                  tokens=scalar(usage.get("input_tokens", usage.get("prompt_tokens")), 262144))
    if mode == "joint":
        result["noul"] = scalar(data["answers"]["first"]["noul"])
        result["score"] = scalar(data["answers"]["certainty"]["score"], 2)
    return result


def one(key, task):
    mode, case = task
    row = dict(mode=mode, group=case.group, name=case.name)
    response = request(key, payload(mode, case))
    data = response.pop("data", None)
    row.update(response)
    if data is not None:
        try:
            row.update(decode(data, mode, case))
        except (KeyError, TypeError, ValueError) as exc:
            row.update(error=type(exc).__name__)
    return row


def run(key, path, jobs=3, tasks=None):
    tasks = schedule() if tasks is None else tasks
    if not 1 <= jobs <= 3 or len(tasks) > 530:
        raise ValueError("trial bound")
    results = []
    with Path(path).open("x", encoding="utf-8") as stream, ThreadPoolExecutor(jobs) as pool:
        for pos in range(0, len(tasks), jobs):
            rows = list(pool.map(lambda t: one(key, t), tasks[pos:pos + jobs]))
            for row in rows:
                print(json.dumps(row, ensure_ascii=False), file=stream, flush=True)
                results.append(row)
            if any("cost" not in r for r in rows) or math.fsum(x["cost"] for x in results) >= LIMIT:
                print("STOP", len(results), [r["status"] for r in rows], flush=True)
                break
            if pos % 30 == 0:
                print("observations", len(results), "cost", round(math.fsum(r["cost"] for r in results), 8), flush=True)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="Make billable calls with an inference key")
    parser.add_argument("--out", type=Path, default=Path("new-results.jsonl"))
    parser.add_argument("--jobs", type=int, default=3)
    args = parser.parse_args()
    print("plan", MODEL, len(TRIALS), "cases,", len(schedule()), "requests")
    if args.live:
        records = run(os.environ["OPENROUTER_API_KEY"], args.out, args.jobs)
        if len(records) != len(schedule()) or not all("cost" in r for r in records):
            raise SystemExit("Incomplete run")
