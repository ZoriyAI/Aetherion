"""Run the packaged CP-SAT selector on a 64-row contract boundary with a proven optimum."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import random
import statistics
import subprocess
import sys
import time
import zipfile


def workload():
    rand = random.Random(16)
    rows = [[rand.randrange(12), rand.randrange(2), rand.randrange(64)] for _ in range(64)]
    # One earliest row per family reaches the upper bound on all three coverage
    # tiers and the preference bound, provided the identities are distinct.
    optimum = sorted(next(i for i, row in enumerate(rows) if row[0] == family) for family in range(12))
    if len({rows[i][2] for i in optimum}) != 12:
        raise ValueError("fixture no longer proves the preference bound")
    return {"rows": rows, "limit": 12, "familyLimit": 6}, optimum


def check(jar, repeats):
    with zipfile.ZipFile(jar) as archive:
        source = archive.read("optimization/select.py")
    problem, expected = workload()
    env = {key: "1" for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS",
                               "NUMEXPR_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")}
    times, statuses = [], []
    for _ in range(repeats):
        start = time.monotonic()
        proc = subprocess.run([sys.executable, "-I", "-B", "-c", source.decode("utf-8")],
                              env=env, capture_output=True, check=True, timeout=6,
                              input=json.dumps(problem).encode())
        times.append(round(1000 * (time.monotonic() - start)))
        result = json.loads(proc.stdout)
        status = result["status"]
        if status == "OPTIMAL":
            if result.get("indexes") != expected:
                raise ValueError("incorrect optimum")
        elif status not in ("UNKNOWN", "FEASIBLE") or "indexes" in result:
            raise ValueError("unexpected response or unproved plan")
        statuses.append(status)
    return dict(sourceSha256=sha256(source).hexdigest(), optimum=expected, statuses=statuses,
                elapsedMs=times, medianMs=statistics.median(times))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("jar", type=Path)
    parser.add_argument("--repeats", type=int, choices=range(1, 21), default=5)
    args = parser.parse_args()
    report = check(args.jar, args.repeats)
    print(json.dumps(report))
    sys.exit(0 if set(report["statuses"]) == {"OPTIMAL"} else 1)
