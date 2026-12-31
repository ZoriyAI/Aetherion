#!/usr/bin/env python3
"""Compare packaged Kotlin point membership against an independent exact rational oracle."""
import sys

if not __debug__:
    raise SystemExit("ERROR: Python optimization (-O/-OO) is unsupported; run python3 -B.")

import argparse
from collections import Counter
from dataclasses import dataclass
from fractions import Fraction
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import time

EXPECTED_COUNTS = {"Line": 7164, "Cone": 7488, "Sphere": 10854, "Cylinder": 5814}
EXPECTED_TOTAL = 31320


@dataclass(frozen=True)
class Case:
    identity: int
    shape: str
    size: int
    secondary: int
    center: tuple
    point: tuple
    direction: tuple
    include_origin: bool
    path_clear: bool
    label: str

    def tsv(self):
        values = (self.identity, self.shape, self.size, self.secondary,
                  *self.center, *self.point, *self.direction,
                  str(self.include_origin).lower(), str(self.path_clear).lower())
        return "\t".join(map(str, values))


def generate_cases():
    cases = []

    def add(shape, size, secondary, center, point, direction=(1, 0, 0), label="boundary"):
        choices = (False, True) if shape in ("Line", "Cone") and point == center else (False,)
        for include_origin in choices:
            for path_clear in (True, False):
                cases.append(Case(len(cases), shape, size, secondary, center, point,
                                  direction, include_origin, path_clear, label))

    def neighbors(shape, size, secondary, center, point, direction=(1, 0, 0), label="boundary"):
        add(shape, size, secondary, center, point, direction, label)
        for coordinate in range(3):
            for destination in (-math.inf, math.inf):
                adjacent = list(point)
                adjacent[coordinate] = math.nextafter(float(adjacent[coordinate]), destination)
                add(shape, size, secondary, center, tuple(adjacent), direction, label + "-neighbor")

    centers = [(0., 0., 0.), (7., -11., 13.), (.125, 1.5, -2.25)]
    frames = [((3, 4, 0), (-4, 3, 0), 5),
              ((1, 2, 2), (2, 1, -2), 3),
              ((0, 0, 1), (1, 0, 0), 1)]
    for axis, tangent, norm in frames:
        for signs in [(1, 1, 1), (-1, 1, -1), (1, -1, -1)]:
            forward = tuple(axis[i] * signs[i] for i in range(3))
            sideways = tuple(tangent[i] * signs[i] for i in range(3))
            for scale in ("1e-200", "1", "1e200"):
                direction = tuple(float(Fraction(value) * Fraction(scale)) for value in forward)
                for center in centers:
                    for shape, width in [("Line", 12), ("Cone", 0)]:
                        for depth in (0, 12, 60):
                            radius = Fraction(width if shape == "Line" else depth, 2)
                            for sign in (-1, 1):
                                point = tuple(float(Fraction(str(center[i]))
                                                    + Fraction(depth * forward[i], norm)
                                                    + sign * radius * Fraction(sideways[i], norm))
                                              for i in range(3))
                                label = "side-end-intersection" if depth == 60 else "side"
                                neighbors(shape, 60, width, center, point, direction, label)
                        add(shape, 60, width, center, center, direction, "origin-choice")

    for radius in (5, 13, 25):
        surface = []
        for x in range(-radius, radius + 1):
            for y in range(-radius, radius + 1):
                remainder = radius * radius - x * x - y * y
                if remainder >= 0 and math.isqrt(remainder) ** 2 == remainder:
                    z = math.isqrt(remainder)
                    surface.append((x, y, z))
                    if z:
                        surface.append((x, y, -z))
        for center in centers:
            for offset in surface:
                point = tuple(center[i] + offset[i] for i in range(3))
                neighbors("Sphere", radius, 0, center, point, label="sphere-surface")
                if offset[2] == 0:
                    for height in (0., 5., 10.):
                        point = (center[0] + offset[0], center[1] + offset[1], center[2] + height)
                        neighbors("Cylinder", radius, 10, center, point, label="cylinder-side-height")
            for height in (0., 10.):
                neighbors("Cylinder", radius, 10, center,
                          (center[0], center[1], center[2] + height), label="cylinder-cap")
            add("Sphere", radius, 0, center, center, label="sphere-center")
            add("Cylinder", radius, 10, center, center, label="cylinder-center")

    for center in centers:
        for shape, width in [("Line", 12), ("Cone", 0)]:
            for offset in [(-1, 0, 0), (61, 0, 0), (30, 0, 0), (30, 40, 0), (0, 0, 0)]:
                add(shape, 60, width, center, tuple(center[i] + offset[i] for i in range(3)),
                    label="interior-exterior")
    if len(cases) != EXPECTED_TOTAL or dict(Counter(case.shape for case in cases)) != EXPECTED_COUNTS:
        raise ValueError("generator sample count changed")
    return cases


def dot(left, right):
    return sum(x * y for x, y in zip(left, right, strict=True))


def cross(left, right):
    return (left[1] * right[2] - left[2] * right[1],
            left[2] * right[0] - left[0] * right[2],
            left[0] * right[1] - left[1] * right[0])


def oracle(case, coordinates):
    offset = tuple(coordinates[i + 3] - coordinates[i] for i in range(3))
    axis = coordinates[6:9]
    if case.shape == "Sphere":
        return dot(offset, offset) <= case.size ** 2
    if case.shape == "Cylinder":
        return (0 <= offset[2] <= case.secondary
                and dot(offset[:2], offset[:2]) <= case.size ** 2)
    if case.shape not in ("Line", "Cone"):
        raise ValueError("oracle received unknown shape")
    axis_squared = dot(axis, axis)
    projection = dot(offset, axis)
    perpendicular = cross(offset, axis)
    side_limit = (case.secondary ** 2 * axis_squared if case.shape == "Line" else projection ** 2)
    return bool((case.include_origin or any(offset)) and projection >= 0
                and projection ** 2 <= case.size ** 2 * axis_squared
                and 4 * dot(perpendicular, perpendicular) <= side_limit)


def parse_flag(text):
    if text not in ("true", "false"):
        raise ValueError("invalid probe boolean flag")
    return text == "true"


def parse_row(row, case):
    fields = row.split("\t")
    if len(fields) != 13:
        raise ValueError(f"row {case.identity}: expected 13 output fields")
    if not fields[0].isdigit() or int(fields[0]) != case.identity:
        raise ValueError(f"row {case.identity}: missing, duplicate or reordered id")
    if fields[1] != "ok":
        raise ValueError(f"row {case.identity}: non-success probe status")
    hit = parse_flag(fields[2])
    if fields[3] not in ("0", "1"):
        raise ValueError(f"row {case.identity}: invalid callback count")
    supplied = (*case.center, *case.point, *case.direction)
    coordinates = []
    for token, original in zip(fields[4:], supplied, strict=True):
        parsed = float(token)
        if not math.isfinite(parsed) or parsed != float(original):
            raise ValueError(f"row {case.identity}: altered or nonfinite coordinate")
        if not re.fullmatch(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?", token):
            raise ValueError(f"row {case.identity}: invalid decimal coordinate")
        coordinates.append(Fraction(token))
    return hit, int(fields[3]), coordinates


def run_process(command, **kwargs):
    result = subprocess.run(command, text=True, capture_output=True, timeout=60, **kwargs)
    if result.returncode != 0:
        raise RuntimeError(f"{Path(command[0]).name} exited {result.returncode}: {result.stderr[:1500]}")
    return result


def verify(distribution, results):
    started = time.monotonic()
    library = distribution / "lib"
    if not library.is_dir() or not list(library.glob("*.jar")):
        raise ValueError("distribution must contain lib/*.jar")
    java, javac = shutil.which("java"), shutil.which("javac")
    if not java or not javac:
        raise ValueError("JDK 21 java and javac must be on PATH")
    java_version = run_process([java, "-version"])
    javac_version = run_process([javac, "-version"])
    if not re.search(r'version "21(?:[.\-+\"]|$)', java_version.stderr + java_version.stdout):
        raise ValueError("java on PATH is not JDK 21")
    if not re.search(r"javac 21(?:[.\-+\s]|$)", javac_version.stdout + javac_version.stderr):
        raise ValueError("javac on PATH is not JDK 21")
    source = Path(__file__).resolve().with_name("AreaProbe.java")
    classes = results / "classes"
    classes.mkdir()
    classpath = str(library / "*")
    run_process([javac, "-J-Xmx192m", "-encoding", "UTF-8", "-cp", classpath,
                 "-d", str(classes), str(source)])
    cases = generate_cases()
    input_text = "\n".join(case.tsv() for case in cases) + "\n"
    response = run_process([java, "-Xmx192m", "-cp", str(classes) + os.pathsep + classpath,
                            "AreaProbe"], input=input_text)
    (results / "actual.tsv").write_text(response.stdout, encoding="utf-8")
    rows = response.stdout.splitlines()
    if len(rows) != len(cases):
        raise ValueError(f"probe row count {len(rows)} differs from {len(cases)}")
    mismatches, examples, truth, callbacks = 0, [], Counter(), Counter()
    for case, row in zip(cases, rows, strict=True):
        actual, path_calls, coordinates = parse_row(row, case)
        inside = oracle(case, coordinates)
        expected = inside and case.path_clear
        truth[str(expected).lower()] += 1
        callbacks[str(path_calls)] += 1
        if actual != expected or path_calls != int(inside):
            mismatches += 1
            if len(examples) < 20:
                examples.append({"input": case.tsv(), "label": case.label, "actual": actual,
                                 "expected": expected, "pathCalls": path_calls,
                                 "expectedPathCalls": int(inside), "canonical": row})
    jars = {path.name: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(library.glob("*.jar"))}
    unique = {(c.shape, c.size, c.secondary, c.center, c.point, c.direction, c.include_origin) for c in cases}
    return {"uniqueGeometryInputs": len(unique), "status": "pass" if mismatches == 0 else "failed", "count": len(cases),
            "byShape": dict(Counter(case.shape for case in cases)), "truth": dict(truth),
            "pathCalls": dict(callbacks), "mismatches": mismatches, "examples": examples,
            "inputSha256": hashlib.sha256(input_text.encode()).hexdigest(),
            "probeSha256": hashlib.sha256(source.read_bytes()).hexdigest(), "jarSha256": jars,
            "elapsedSeconds": round(time.monotonic() - started, 3),
            "acceptanceScope": "deterministic packaged geometry and path callback only"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("distribution", type=Path, help="server-app-2.0.0-dev directory")
    parser.add_argument("results", type=Path, help="new result directory; must not exist")
    arguments = parser.parse_args()
    results = arguments.results.resolve()
    try:
        results.mkdir(parents=True, exist_ok=False)
    except OSError as failure:
        parser.error(f"cannot create fresh results directory: {failure}")
    try:
        summary = verify(arguments.distribution.resolve(), results)
        exit_code = 0 if summary["status"] == "pass" else 1
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as failure:
        summary = {"status": "error", "error": str(failure)}
        exit_code = 2
    (results / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: value for key, value in summary.items()
                      if key not in ("jarSha256", "examples")}, indent=2))
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
