"""Check packaged DistanceMetric with exact stored-decimal Fraction arithmetic.

All compiled classes and results go into a fresh, explicit output directory.
The optional rounded-feet negative control replaces only within (operation W).
"""

import argparse
import collections
from dataclasses import dataclass
from fractions import Fraction
import itertools
import json
import math
import os
from pathlib import Path
import random
import subprocess
import sys

EUCLIDEAN = "EUCLIDEAN_3D"
GRID = "TACTICAL_GRID_5FT"
NEGATIVE_CONTROL = "--negative-control-rounded-feet-within"
EXPECTED_CASE_COUNT = 18_940


@dataclass(frozen=True)
class Case:
    operation: str
    metric: str
    coordinates: tuple
    budget: float
    multiplier: int
    tag: str

    def wire_line(self):
        values = (self.operation, self.metric, *self.coordinates,
                  self.budget, self.multiplier)
        return "\t".join(map(str, values)) + "\n"


def build_cases():
    """Preserve the original dev.20.32 case order, values and random sequence."""
    cases = []

    def add(operation, metric, origin, before, after=(0, 0, 0),
            budget=5, multiplier=1, tag="boundary"):
        coordinates = tuple(origin) + tuple(before) + tuple(after)
        if not all(math.isfinite(value) for value in (*coordinates, budget)):
            raise ValueError("Non-finite generated input")
        cases.append(Case(operation, metric, coordinates, budget, multiplier, tag))

    for base in [0, 0.1, -0.3, 1e6, -1e12]:
        for radius in [1, 5, 10, 30, 1000]:
            for sign in [-1, 1]:
                target = base + sign * radius
                neighbors = [math.nextafter(target, -math.inf), target,
                             math.nextafter(target, math.inf)]
                for x in neighbors:
                    for height in [0, 1e-12, 1e-100, 5e-324]:
                        origin = (base, base, base)
                        before = (x, base, base + height)
                        add("W", EUCLIDEAN, origin, before, budget=radius)
                        for multiplier in [1, 2, 3, 7]:
                            balance = float(radius * multiplier)
                            budgets = [math.nextafter(balance, -math.inf),
                                       radius * multiplier,
                                       math.nextafter(balance, math.inf)]
                            for budget in budgets:
                                add("S", EUCLIDEAN, origin, before,
                                    budget=budget, multiplier=multiplier)
                        add("N", EUCLIDEAN, origin, (target, base, base), before)
            add("W", EUCLIDEAN, (base, base, base),
                (base + 3 * radius, base + 4 * radius, base),
                budget=5 * radius, tag="translated345")

    decimal_cases = [
        ((.1, .2, .3), (.4, .6, .3), (-.2, -.2, .3)),
        ((.1, 0, 0), (.3, 0, 0), (-.1, 0, 0)),
        ((.1, .1, .1), (3.1, 4.1, .1), (3.1, 4.1, .1000000000001)),
    ]
    for origin, before, after in decimal_cases:
        add("N", EUCLIDEAN, origin, before, after, tag="stored_decimal")
        add("W", EUCLIDEAN, origin, before, tag="stored_decimal")
        for multiplier in [1, 2, 3]:
            add("S", EUCLIDEAN, origin, before, multiplier=multiplier,
                tag="stored_decimal")

    for origin in [(0, 0, 0), (.1, .2, .3), (1e6, -1e6, 0)]:
        for delta in itertools.product(range(-2, 3), repeat=3):
            before = tuple(x + 5 * d for x, d in zip(origin, delta))
            after = tuple(x - 5 * d for x, d in zip(origin, delta))
            for metric in [EUCLIDEAN, GRID]:
                for radius in [0, 5, 10, 15]:
                    add("W", metric, origin, before, budget=radius, tag="grid")
                for multiplier in [1, 2, 3]:
                    add("S", metric, origin, before, budget=15,
                        multiplier=multiplier, tag="grid")
                add("N", metric, origin, before, after, tag="grid")

    rng = random.Random(2032)
    for _ in range(1500):
        origin = tuple(rng.randint(-1000, 1000) / 10 for _ in range(3))
        before = tuple(rng.randint(-1000, 1000) / 10 for _ in range(3))
        after = tuple(rng.randint(-1000, 1000) / 10 for _ in range(3))
        add("W", EUCLIDEAN, origin, before, budget=rng.randint(0, 300),
            tag="random_decimal")
        add("N", EUCLIDEAN, origin, before, after, tag="random_decimal")
        add("S", EUCLIDEAN, origin, before, budget=rng.randint(0, 600) / 10,
            multiplier=rng.randint(1, 10), tag="random_decimal")
    if len(cases) != EXPECTED_CASE_COUNT:
        raise ValueError(f"Case count changed: {len(cases)}")
    return cases


def squared_distance(left, right):
    return sum((x - y) ** 2 for x, y in zip(left, right))


def grid_distance(left, right):
    """Snap valid lattice differences using Fraction's exact half-even rounding."""
    maximum = max(abs(x - y) for x, y in zip(left, right))
    return round(maximum / 5) * 5


def expected_result(case, fields):
    # Java emits the actual Double.toString values used by AreaOffset.
    if len(fields) != 11:
        raise ValueError(f"Expected 11 output columns, got {len(fields)}")
    for text in fields[1:]:
        if not math.isfinite(float(text)):
            raise ValueError("Non-finite packaged output")
    values = list(map(Fraction, fields[1:10]))
    origin, before, after = values[:3], values[3:6], values[6:]
    budget = Fraction(fields[10])
    distance = squared_distance if case.metric == EUCLIDEAN else grid_distance
    initial = distance(origin, before)
    if case.operation == "N":
        return distance(origin, after) >= initial
    if case.metric == EUCLIDEAN:
        factor = 1 if case.operation == "W" else case.multiplier ** 2
        return initial * factor <= budget ** 2
    factor = 1 if case.operation == "W" else case.multiplier
    return initial * factor <= budget


def run(args):
    jdk = args.jdk.resolve(strict=True)
    library = args.packaged_lib.resolve(strict=True)
    output = args.output_dir.absolute()
    # exist_ok=False prevents accidental reuse or overwrite of earlier evidence.
    output.mkdir(parents=True, exist_ok=False)
    source = Path(__file__).resolve().with_name("Probe.java")
    environment = dict(os.environ, TMPDIR=str(output))
    subprocess.run(
        [str(jdk / "bin/javac"), "--release", "21",
         "-J-Djava.io.tmpdir=" + str(output), "-J-XX:-UsePerfData",
         "-d", str(output), "-cp", str(library / "*"), str(source)],
        check=True, env=environment,
    )
    cases = build_cases()
    command = [str(jdk / "bin/java"), "-XX:-UsePerfData",
               "-Djava.io.tmpdir=" + str(output), "-cp",
               str(output) + os.pathsep + str(library / "*"), "Probe"]
    if args.negative_control_rounded_feet_within:
        command.append(NEGATIVE_CONTROL)
    completed = subprocess.run(
        command, input="".join(case.wire_line() for case in cases),
        text=True, encoding="utf-8", capture_output=True, check=True,
        env=environment,
    )
    rows = completed.stdout.splitlines()
    if len(rows) != len(cases):
        raise ValueError(f"Expected {len(cases)} rows, got {len(rows)}; "
                         f"JVM stderr: {completed.stderr}")
    counts = collections.Counter()
    mismatches = []
    for index, (case, row) in enumerate(zip(cases, rows)):
        fields = row.split("\t")
        expected = expected_result(case, fields)
        counts[case.operation + "." + case.metric] += 1
        counts["tag." + case.tag] += 1
        if fields[0] != str(expected).lower():
            mismatches.append({"index": index, "operation": case.operation,
                               "metric": case.metric, "tag": case.tag,
                               "actual": fields[0], "expected": expected,
                               "canonical": fields[1:]})
    result = {
        "total": len(cases), "counts": dict(counts),
        "mismatch_count": len(mismatches), "first_mismatches": mismatches[:10],
        "negative_control": args.negative_control_rounded_feet_within,
        "oracle": "Fraction of Java Double.toString stored decimal coordinates; "
                  "exact squared inequalities; valid grid cells",
        "scope": "packaged JVM methods only; no game/UI or human acceptance",
    }
    rendered = json.dumps(result, indent=2) + "\n"
    (output / "summary.json").write_text(rendered, encoding="utf-8")
    print(rendered, end="")
    return int(bool(mismatches))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("jdk", type=Path, help="JDK 21 installation directory")
    parser.add_argument("packaged_lib", type=Path, help="Unpacked server lib directory")
    parser.add_argument("output_dir", type=Path, help="Fresh external output directory")
    parser.add_argument(NEGATIVE_CONTROL, action="store_true",
                        help="Replace W only with rounded metric.feet <= radius; "
                             "expected to fail against the exact oracle")
    try:
        return run(parser.parse_args())
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(f"ERROR: distance verification failed: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
