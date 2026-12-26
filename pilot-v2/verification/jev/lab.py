"""Offline and live sequential evaluations. Only synthetic events, with no campaign adapter."""
import hashlib
import importlib
import json
import math
import os
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import evaluate

STAGES = ["journey", "rotation", "variants", "challenges", "restraint", "novelty",
          "followthrough", "recovery", "gate", "calibrate", "perception", "blindtest"]
LOCK = threading.Lock()
BUDGET = 0.024


def unit(seed, channel):
    value = hashlib.sha256(f"{seed}/{channel}".encode()).digest()[:6]
    return int.from_bytes(value, "big") / 2**48


def choose(weights, number):
    mark = number * sum(weights.values())
    for key, weight in weights.items():
        mark -= weight
        if mark < 0:
            return key
    return next(reversed(weights))


class Session:
    def __init__(self, key, folder):
        self.key = key
        self.folder = Path(folder)
        self.folder.mkdir(exist_ok=False)
        self.rows = {}
        self.cost = 0
        self.calls = 0

    def query(self, tag, data):
        with LOCK:
            if self.cost >= BUDGET or self.calls >= 1450:
                raise RuntimeError("local budget reached")
            self.calls += 1
        response = evaluate.request(self.key, data)
        if response["status"] != 200:
            raise RuntimeError(f"HTTP {response['status']}")
        row = parse(data, response["data"])
        row.update(tag=tag, ms=response["ms"], request=signature(data))
        with LOCK:
            self.cost += row["cost"]
            if tag in self.rows:
                raise ValueError("repeated trial id")
            self.rows[tag] = row
            with (self.folder / "answers.jsonl").open("a") as output:
                print(json.dumps(row, ensure_ascii=False), file=output)
        return row["answers"]


def signature(data):
    return hashlib.sha256(json.dumps(data, ensure_ascii=False).encode()).hexdigest()


def parse(data, result):
    if result["model"] != "typesafe/jev-1.16-20261216":
        raise ValueError("version changed")
    if set(result["answers"]) != set(data["questions"]):
        raise ValueError("question mismatch")
    out = {}
    for name, q in data["questions"].items():
        answer = result["answers"][name]
        if q["type"] != answer["type"]:
            raise ValueError("question type")
        if q["type"] == "noul":
            out[name] = {"noul": evaluate.scalar(answer["noul"])}
            continue
        ps = answer["probabilities"]
        ids = q["criteria"] if q["type"] == "choice" else map(str, range(len(q["criteria"])))
        if set(ps) != set(ids) or abs(sum(evaluate.scalar(x) for x in ps.values()) - 1) > 0.002:
            raise ValueError("bad probabilities")
        item = dict(confidence=evaluate.scalar(answer["confidence"]), probabilities=ps)
        if q["type"] == "choice":
            if answer["choice"] not in ps:
                raise ValueError("bad id")
            item["choice"] = answer["choice"]
        else:
            item["score"] = evaluate.scalar(answer["score"], len(ps) - 1)
        out[name] = item
    return dict(answers=out, model=result["model"], cost=evaluate.scalar(result["usage"]["cost"]),
                tokens=evaluate.scalar(result["usage"]["input_tokens"], 262144))


class Replay:
    def __init__(self, folder):
        self.folder = Path(folder)
        records = [json.loads(l) for l in (self.folder / "answers.jsonl").read_text().splitlines()]
        self.rows = {r["tag"]: r for r in records}
        if len(records) != len(self.rows):
            raise ValueError("duplicate")
        self.cost = math.fsum(r["cost"] for r in records)
        self.used = set()

    def query(self, tag, data):
        row = self.rows[tag]
        if row["request"] != signature(data):
            raise ValueError("request mismatch: " + tag)
        self.used.add(tag)
        return row["answers"]


def parallel(fn, inputs):
    with ThreadPoolExecutor(3) as pool:
        return list(pool.map(fn, inputs))


def save(session, name, rows):
    path = session.folder / (name + ".json")
    if isinstance(session, Replay):
        if json.loads(path.read_text()) != rows:
            raise ValueError("replay mismatch: " + name)
    else:
        with path.open("x", encoding="utf-8") as out:
            json.dump(rows, out, ensure_ascii=False, indent=1)


def run_phase(session, name):
    stage = importlib.import_module(name)
    stage.run(session)
    print(name, "cumulative", len(session.rows), round(session.cost, 9), flush=True)


if __name__ == "__main__":
    import argparse
    sys.modules["lab"] = sys.modules[__name__]
    ap = argparse.ArgumentParser()
    ap.add_argument("directory", type=Path)
    ap.add_argument("--live", action="store_true")
    args = ap.parse_args()
    obj = Session(os.environ["OPENROUTER_API_KEY"], args.directory) if args.live else Replay(args.directory)
    for stage in STAGES:
        run_phase(obj, stage)
    if isinstance(obj, Replay) and set(obj.rows) != obj.used:
        raise ValueError("extra observation")
