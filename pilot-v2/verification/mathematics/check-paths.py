#!/usr/bin/env python3
"""Check packaged DirectedPaths using OR-Tools 9.15.6755 and exact rational enumeration.

Run with the Python interpreter containing OR-Tools, a distribution root with
lib/*.jar, and a new retained work directory. Requires a JDK (java and javac).
Only synthetic graphs are read. No game service, catalog or campaign is opened.
Equal-cost OR-Tools edge differences are reported separately from objective failures.
This checks zero-bound search, not the geometric A* heuristic or live campaign wiring.

Official oracle contract: https://developers.google.com/optimization/flow/mincostflow
"""

import argparse
import hashlib
import json
import logging
import os
import random
import shutil
import subprocess
import sys
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from pathlib import Path


LOG = logging.getLogger("check_paths")
SEED = 310031
OR_TOOLS_VERSION = "9.15.6755"
# Regression fixtures pin existing discovery-order choices, separately from optimality.
EXPECTED_KEYS = {
    "decimal-tie": ("a", "b"),
    "near-double-tie": ("c", "d"),
    "discovery-order-tie": ("c", "d"),
    "reliability-tie": ("c", "d"),
}


class VerificationError(ValueError):
    """A malformed fixture, incomplete response or violated path contract."""


@dataclass(frozen=True)
class Edge:
    key: str
    start: int
    end: int
    weight: str


@dataclass(frozen=True)
class Case:
    key: str
    nodes: int
    mode: str
    edges: tuple[Edge, ...]
    original: str | None = None


@dataclass(frozen=True)
class Result:
    cost: Fraction | None
    keys: tuple[str, ...] | None


def fixtures():
    """Bounded reproducible graphs include ties, parallel edges and unreachable nodes."""
    rng = random.Random(SEED)
    cases = []

    def add(key, nodes, mode, edges):
        cases.append(Case(key, nodes, mode, tuple(Edge(*edge) for edge in edges)))

    add("decimal-tie", 4, "additive", [
        ("a", 0, 1, "0.1"), ("b", 1, 3, "0.2"),
        ("c", 0, 2, "0.3"), ("d", 2, 3, "0.0")])
    add("near-double-tie", 4, "additive", [
        ("a", 0, 1, "0.30000000000000000001"), ("b", 1, 3, "0"),
        ("c", 0, 2, "0.3"), ("d", 2, 3, "0")])
    add("discovery-order-tie", 4, "additive", [
        ("a", 0, 1, "10"), ("b", 1, 3, "0"),
        ("c", 0, 2, "1"), ("d", 2, 3, "9")])
    add("parallel", 2, "additive", [("a", 0, 1, "2"), ("b", 0, 1, "1")])
    add("unreachable", 3, "additive", [("a", 0, 1, "1")])
    add("identity", 1, "additive", [])
    for index in range(300):
        nodes = rng.randrange(4, 35)
        count = rng.randrange(nodes, min(nodes * (nodes - 1), 120))
        pairs = [(u, v) for u in range(nodes) for v in range(nodes) if u != v]
        rng.shuffle(pairs)
        edges = [(f"e{i:04}", u, v, str(Decimal(rng.randrange(500)) / 100))
                 for i, (u, v) in enumerate(pairs[:count])]
        rng.shuffle(edges)
        add(f"additive-{index}", nodes, "additive", edges)
    for index in range(100):
        edges = [(f"r{u}-{v}", u, v, str(Decimal(rng.randrange(1, 1001)) / 1000))
                 for u in range(6) for v in range(6) if u != v and rng.random() < .3]
        add(f"reliability-{index}", 6, "reliability", edges)
    add("reliability-tie", 4, "reliability", [
        ("a", 0, 1, ".800"), ("b", 1, 3, ".900"),
        ("c", 0, 2, ".900"), ("d", 2, 3, ".800")])
    add("reliability-cycle", 4, "reliability", [
        ("a", 0, 1, "1.000"), ("b", 1, 2, "1.000"),
        ("c", 2, 1, "1.000"), ("d", 2, 3, ".999")])
    for case in tuple(cases):
        edges = list(case.edges)
        rng.shuffle(edges)
        cases.append(Case(case.key + "-shuffled", case.nodes, case.mode, tuple(edges), case.key))
    return cases


def validate_cases(cases):
    seen = set()
    for case in cases:
        if case.key in seen:
            raise VerificationError(f"Duplicate case: {case.key}")
        seen.add(case.key)
        if not 1 <= case.nodes <= 2048 or len(case.edges) > 4096:
            raise VerificationError(f"Graph bounds: {case.key}")
        keys = set()
        for edge in case.edges:
            if edge.key in keys:
                raise VerificationError(f"Duplicate edge key: {case.key}/{edge.key}")
            keys.add(edge.key)
            weight = Fraction(edge.weight)
            if not 0 <= edge.start < case.nodes or not 0 <= edge.end < case.nodes:
                raise VerificationError(f"Edge endpoint: {case.key}/{edge.key}")
            if edge.start == edge.end or weight < 0 or (case.mode == "reliability" and weight > 1):
                raise VerificationError(f"Edge bounds: {case.key}/{edge.key}")


def parse_results(text, cases):
    expected = {case.key for case in cases}
    results = {}
    for line in text.splitlines():
        fields = line.split("\t")
        if len(fields) != 3 or fields[0] not in expected:
            raise VerificationError("Malformed or unknown response case")
        key, cost, path = fields
        if key in results:
            raise VerificationError(f"Duplicate response case: {key}")
        if cost == "NULL":
            if path != "NULL":
                raise VerificationError(f"Inconsistent unreachable result: {key}")
            result = Result(None, None)
        else:
            value = Decimal(cost)
            if not value.is_finite() or value < 0 or path == "NULL":
                raise VerificationError(f"Invalid objective or path: {key}")
            result = Result(Fraction(value), () if path == "-" else tuple(path.split(",")))
        results[key] = result
    missing = expected - results.keys()
    if missing:
        raise VerificationError(f"Missing response cases: {sorted(missing)}")
    return results


def validate_path(case, result):
    """Recompute returned edge continuity and objective with exact rational arithmetic."""
    if result.keys is None:
        if result.cost is not None:
            raise VerificationError(f"Unreachable objective: {case.key}")
        return
    by_key = {edge.key: edge for edge in case.edges}
    node, cost = 0, Fraction(0)
    visited = {node}
    for key in result.keys:
        edge = by_key.get(key)
        if edge is None or edge.start != node or edge.end in visited:
            raise VerificationError(f"Broken edge continuity or cycle: {case.key}/{key}")
        node = edge.end
        visited.add(node)
        weight = Fraction(edge.weight)
        cost = cost + weight if case.mode == "additive" else 1 - (1 - cost) * weight
    if node != case.nodes - 1:
        raise VerificationError(f"Path does not reach destination: {case.key}")
    if cost != result.cost:
        raise VerificationError(f"Returned objective disagrees with edges: {case.key}")


def exhaustive(case):
    """Small-graph independent oracle: enumerate simple paths, using exact products/sums."""
    outgoing = {node: [] for node in range(case.nodes)}
    for edge in case.edges:
        outgoing[edge.start].append(edge)
    best = None

    def visit(node, seen, value):
        nonlocal best
        if node == case.nodes - 1:
            if best is None or value < best:
                best = value
            return
        for edge in outgoing[node]:
            if edge.end not in seen:
                weight = Fraction(edge.weight)
                next_value = value + weight if case.mode == "additive" else 1 - (1 - value) * weight
                visit(edge.end, seen | {edge.end}, next_value)

    visit(0, {0}, Fraction(0))
    return best


def flow_oracle(case, min_cost_flow):
    """One-unit flow verifies additive objective; ties have no edge-identity promise."""
    if case.nodes == 1:
        return Fraction(0), None
    decimals = [Decimal(edge.weight) for edge in case.edges]
    scale = 10 ** max([max(0, -value.as_tuple().exponent) for value in decimals] + [0])
    costs = [Fraction(value) * scale for value in decimals]
    # OR-Tools internally scales costs by node count; use a conservative checked bound.
    if any(cost.denominator != 1 or abs(cost) * (case.nodes + 1) >= 2 ** 62 for cost in costs):
        if case.nodes > 8:
            raise VerificationError(f"Integer oracle bounds exceeded: {case.key}")
        return exhaustive(case), None
    solver = min_cost_flow.SimpleMinCostFlow()
    for edge, cost in zip(case.edges, costs):
        solver.add_arc_with_capacity_and_unit_cost(edge.start, edge.end, 1, int(cost))
    solver.set_node_supply(0, 1)
    solver.set_node_supply(case.nodes - 1, -1)
    status = solver.solve()
    if status == solver.INFEASIBLE:
        return None, set()
    if status != solver.OPTIMAL:
        raise VerificationError(f"OR-Tools non-optimal status: {case.key}/{status}")
    return Fraction(solver.optimal_cost(), scale), {
        edge.key for index, edge in enumerate(case.edges) if solver.flow(index)}


def compare(cases, results, min_cost_flow):
    ties = []
    counts = {"ortools_additive": 0, "exact_additive": 0, "exact_reliability": 0}
    for case in cases:
        result = results[case.key]
        validate_path(case, result)
        if case.mode == "additive":
            expected, oracle_keys = flow_oracle(case, min_cost_flow)
            counts["exact_additive" if oracle_keys is None else "ortools_additive"] += 1
            if expected == result.cost and result.keys is not None and oracle_keys is not None:
                if set(result.keys) != oracle_keys:
                    ties.append(case.key)
        else:
            expected = exhaustive(case)
            counts["exact_reliability"] += 1
        if result.cost != expected:
            raise VerificationError(f"Objective or reachability mismatch: {case.key}")
        if case.original and result != results[case.original]:
            raise VerificationError(f"Input order instability: {case.key}")
        if case.key in EXPECTED_KEYS and result.keys != EXPECTED_KEYS[case.key]:
            raise VerificationError(f"Discovery-order tie policy changed: {case.key}")
    return {"status": "pass", "seed": SEED, "cases": len(cases), **counts,
            "objective_mismatches": 0, "input_order_mismatches": 0,
            "equal_objective_different_oracle_edges": ties,
            "scope": "Packaged zero-bound DirectedPaths; synthetic graphs; no product acceptance"}


def run_probe(dist, work, cases_file):
    source = Path(__file__).with_name("GraphProbe.java")
    classes = work / "classes"
    classes.mkdir()
    classpath = str(dist / "lib" / "*")
    commands = [
        ["javac", "-cp", classpath, "-d", str(classes), str(source)],
        ["java", "-cp", os.pathsep.join([str(classes), classpath]),
         "ai.aetherion.server.GraphProbe", str(cases_file)],
    ]
    (work / "commands.json").write_text(json.dumps(commands, indent=2) + "\n")
    response = ""
    for name, command in zip(["compile", "probe"], commands):
        run = subprocess.run(command, capture_output=True, text=True, timeout=120, check=False)
        (work / f"{name}.stdout").write_text(run.stdout)
        (work / f"{name}.stderr").write_text(run.stderr)
        if run.returncode:
            raise VerificationError(f"{name} exited {run.returncode}; see retained stderr")
        response = run.stdout
    return response


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist-dir", required=True, type=Path)
    parser.add_argument("--work-dir", required=True, type=Path,
                        help="New directory; existing evidence is never overwritten")
    args = parser.parse_args()
    dist, work = args.dist_dir.resolve(), args.work_dir.resolve()
    if not list((dist / "lib").glob("*.jar")):
        raise VerificationError("--dist-dir must contain lib/*.jar")
    if not shutil.which("javac") or not shutil.which("java"):
        raise VerificationError("A JDK with java and javac on PATH is required")
    import ortools
    from ortools.graph.python import min_cost_flow

    if ortools.__version__ != OR_TOOLS_VERSION:
        raise VerificationError(f"Expected OR-Tools {OR_TOOLS_VERSION}, got {ortools.__version__}")
    work.mkdir(parents=True, exist_ok=False)
    cases = fixtures()
    validate_cases(cases)
    cases_file = work / "cases.tsv"
    cases_file.write_text("".join(
        "\t".join([case.key, str(case.nodes), case.mode,
                    ";".join(f"{e.key},{e.start},{e.end},{e.weight}" for e in case.edges)]) + "\n"
        for case in cases))
    try:
        results = parse_results(run_probe(dist, work, cases_file), cases)
        summary = compare(cases, results, min_cost_flow)
        summary["ortools_version"] = ortools.__version__
        summary["jar_sha256"] = {jar.name: hashlib.sha256(jar.read_bytes()).hexdigest()
                                  for jar in sorted((dist / "lib").glob("*.jar"))}
        (work / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
        LOG.info("stage=compare outcome=pass cases=%d tie_differences=%d", len(cases),
                 len(summary["equal_objective_different_oracle_edges"]))
        print(json.dumps(summary, indent=2))
    except (VerificationError, OSError, subprocess.SubprocessError, InvalidOperation) as error:
        (work / "failure.json").write_text(json.dumps({"status": "failed", "reason": str(error)}) + "\n")
        raise


def entrypoint():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s component=path_verification %(message)s")
    try:
        main()
        return 0
    except (VerificationError, OSError, subprocess.SubprocessError, InvalidOperation, ImportError) as error:
        LOG.error("stage=verification outcome=failed reason=%s", error)
        return 1


if __name__ == "__main__":
    sys.exit(entrypoint())
