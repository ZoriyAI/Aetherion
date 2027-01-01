"""Numeric portfolio optimization only; Kotlin retains campaign and rule ownership."""
import json
import sys
import time

MAX_INPUT = 4096
MAX_BUDGET = 1_000_000


def emit(status, indexes=None):
    response = {"status": status}
    if indexes is not None:
        response["indexes"] = indexes
    sys.stdout.write(json.dumps(response, separators=(",", ":")))
    sys.stdout.flush()


def strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("DUPLICATE")
        result[key] = value
    return result


def integer(value, lower, upper):
    return type(value) is int and lower <= value <= upper


def read_problem():
    raw = sys.stdin.buffer.read(MAX_INPUT + 1)
    if len(raw) > MAX_INPUT:
        raise ValueError("INPUT_SIZE")
    problem = json.loads(raw, object_pairs_hook=strict_object)
    plain = {"rows", "limit", "familyLimit"}
    if type(problem) is not dict or set(problem) not in (plain, plain | {"budget", "costs"}):
        raise ValueError("SHAPE")
    rows = problem["rows"]
    if type(rows) is not list or not 1 <= len(rows) <= 64:
        raise ValueError("ROWS")
    if not integer(problem["limit"], 1, 12) or not integer(problem["familyLimit"], 1, 12):
        raise ValueError("LIMIT")
    if any(type(row) is not list or len(row) != 3 or
           any(not integer(value, 0, 63) for value in row) for row in rows):
        raise ValueError("ROW")
    if "budget" in problem:
        costs = problem["costs"]
        if not integer(problem["budget"], 0, MAX_BUDGET) or type(costs) is not list or len(costs) != len(rows):
            raise ValueError("BUDGET")
        if any(not integer(value, 0, MAX_BUDGET) for value in costs):
            raise ValueError("COST")
    return problem


def optimize(problem, cp_model, deadline):
    rows = problem["rows"]
    model = cp_model.CpModel()
    chosen = [model.new_bool_var("x" + str(i)) for i in range(len(rows))]
    model.add(sum(chosen) <= problem["limit"])
    if "budget" in problem:
        model.add(sum(cost * variable for cost, variable in zip(problem["costs"], chosen)) <= problem["budget"])
    families, topics, identities = {}, {}, {}
    for i, (family, topic, identity) in enumerate(rows):
        families.setdefault(family, []).append(chosen[i])
        topics.setdefault((family, topic), []).append(chosen[i])
        identities.setdefault(identity, []).append(chosen[i])
    for variables in families.values():
        model.add(sum(variables) <= problem["familyLimit"])
    for variables in identities.values():
        model.add(sum(variables) <= 1)
    family_used = indicators(model, families.values(), "f")
    topic_used = indicators(model, topics.values(), "t")
    # Redundant cardinality links tighten the relaxation for symmetric label groups.
    model.add(sum(family_used) <= sum(topic_used))
    model.add(sum(topic_used) <= sum(chosen))
    # At most 12 rows: preference <= 12*64 = 768. Each coefficient exceeds
    # all lower tiers combined. Both objective orders stay below 2 million;
    # a capacity sum is at most 64*1_000_000, well below signed int64.
    count_weight = 769
    topic_weight = 13 * count_weight
    family_weight = 13 * topic_weight
    if "budget" in problem:
        # Same bounded mixed-radix objective, count before diversity when packing text.
        topic_weight = 769
        family_weight = 13 * topic_weight
        count_weight = 13 * family_weight
    model.maximize(sum(family_used) * family_weight + sum(topic_used) * topic_weight +
                   sum(chosen) * count_weight +
                   sum((64 - i) * variable for i, variable in enumerate(chosen)))
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 0
    # Strengthen the linear relaxation of the identity and coverage constraints.
    solver.parameters.linearization_level = 2
    solver.parameters.log_search_progress = False
    solver.parameters.max_time_in_seconds = max(0.001, deadline - time.monotonic())
    status = solver.solve(model)
    if status == cp_model.OPTIMAL:
        emit("OPTIMAL", [i for i, variable in enumerate(chosen) if solver.value(variable)])
    else:
        emit({cp_model.UNKNOWN: "UNKNOWN", cp_model.FEASIBLE: "FEASIBLE",
              cp_model.INFEASIBLE: "INFEASIBLE", cp_model.MODEL_INVALID: "MODEL_INVALID"}.get(status, "ERROR"))


def indicators(model, groups, prefix):
    result = []
    for index, variables in enumerate(groups):
        used = model.new_bool_var(prefix + str(index))
        model.add_max_equality(used, variables)
        result.append(used)
    return result


def main():
    deadline = time.monotonic() + 2.0
    try:
        problem = read_problem()
    except (ValueError, TypeError, RecursionError, UnicodeError):
        emit("INVALID_INPUT")
        return
    try:
        import ortools
        from ortools.sat.python import cp_model
        if ortools.__version__ != "9.15.6755":
            emit("UNAVAILABLE")
            return
    except (ImportError, OSError):
        emit("UNAVAILABLE")
        return
    try:
        if time.monotonic() >= deadline:
            emit("UNKNOWN")
            return
        optimize(problem, cp_model, deadline)
    except Exception:
        # Exception messages and tracebacks can expose the interpreter installation.
        emit("ERROR")


if __name__ == "__main__":
    main()
