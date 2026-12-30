"""Bounded synthetic NPC scheduling experiment; never reads game state."""
from dataclasses import dataclass, replace
from itertools import product
from pathlib import Path
import json
import platform
import sys
import time
import importlib.metadata
from ortools.sat.python import cp_model

ROOT = Path.cwd()
@dataclass(frozen=True)
class Task:
    key: str
    origin: int
    destination: int
    lo: int = 0
    hi: int = 4
    deadline: int = 6

BASE = (Task('A', 0, 1), Task('B', 1, 0))
MODES = ('FERRY', 'WALK')
DURATION = {'FERRY': 2, 'WALK': 4}


def oracle(tasks, boat=True, walk=False):
    """Independent chronological simulation, with separate NPC walking resources."""
    choices = [[(s, m) for s in range(t.lo, t.hi + 1)
                for m in MODES if (m == 'FERRY' and boat) or (m == 'WALK' and walk)]
               for t in tasks]
    accepted = set()
    for plan in product(*choices):
        if any(s + DURATION[m] > t.deadline for t, (s, m) in zip(tasks, plan)):
            continue
        time_at_bank, bank = 0, 0
        valid = True
        ferry_events = sorted((s, t.key, t) for t, (s, m) in zip(tasks, plan) if m == 'FERRY')
        for start, _, task in ferry_events:
            arrive = time_at_bank + (0 if bank == task.origin else 2)
            if arrive > start:
                valid = False
                break
            time_at_bank, bank = start + 2, task.destination
        if valid:
            accepted.add(tuple((t.key, s, m) for t, (s, m) in zip(tasks, plan)))
    return accepted


def model_for(tasks, boat=True, walk=False, forced=None):
    model = cp_model.CpModel()
    starts, modes, intervals = [], [], []
    for t in tasks:
        s = model.new_int_var(t.lo, t.hi, t.key + '_departure')
        f = model.new_bool_var(t.key + '_ferry')
        if not boat:
            model.add(f == 0)
        if not walk:
            model.add(f == 1)
        model.add(s + 2 <= t.deadline).only_enforce_if(f)
        model.add(s + 4 <= t.deadline).only_enforce_if(f.Not())
        # A ferry must be able to reach this task's origin from its initial west bank.
        model.add(s >= (0 if t.origin == 0 else 2)).only_enforce_if(f)
        intervals.append(model.new_optional_fixed_size_interval_var(s, 2, f, t.key + '_crossing'))
        starts.append(s)
        modes.append(f)
        if forced and t.key in forced:
            fs, fm = forced[t.key]
            model.add(s == fs)
            model.add(f == int(fm == 'FERRY'))
    # Same crossings occupy both the single boat and its single carrier.
    model.add_no_overlap(intervals)
    model.add_no_overlap(intervals)
    for i in range(len(tasks)):
        for j in range(i + 1, len(tasks)):
            before = model.new_bool_var('order_' + tasks[i].key + tasks[j].key)
            # Canonical unused order avoids duplicate projected solutions.
            model.add(before == 0).only_enforce_if(modes[i].Not())
            model.add(before == 0).only_enforce_if(modes[j].Not())
            move_ij = 0 if tasks[i].destination == tasks[j].origin else 2
            move_ji = 0 if tasks[j].destination == tasks[i].origin else 2
            model.add(starts[j] >= starts[i] + 2 + move_ij).only_enforce_if([modes[i], modes[j], before])
            model.add(starts[i] >= starts[j] + 2 + move_ji).only_enforce_if([modes[i], modes[j], before.Not()])
    assert not model.validate(), model.validate()
    return model, starts, modes


class Collector(cp_model.CpSolverSolutionCallback):
    def __init__(self, tasks, starts, modes, stop_after=None):
        super().__init__()
        self.tasks, self.starts, self.modes = tasks, starts, modes
        self.solutions = set()
        self.stop_after = stop_after
        self.cancel_requested = False
    def on_solution_callback(self):
        plan = tuple((t.key, self.value(s), 'FERRY' if self.value(f) else 'WALK')
                     for t, s, f in zip(self.tasks, self.starts, self.modes))
        self.solutions.add(plan)
        if self.stop_after and len(self.solutions) >= self.stop_after:
            self.cancel_requested = True
            self.stop_search()


def solve(tasks=BASE, boat=True, walk=False, forced=None, seconds=1.0, stop_after=None):
    model, starts, modes = model_for(tasks, boat, walk, forced)
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 7
    solver.parameters.enumerate_all_solutions = True
    solver.parameters.max_time_in_seconds = seconds
    callback = Collector(tasks, starts, modes, stop_after)
    begin = time.perf_counter()
    status = solver.solve(model, callback)
    elapsed = time.perf_counter() - begin
    return {'status': solver.status_name(status), 'count': len(callback.solutions),
            'solutions': sorted(callback.solutions), 'wall_seconds': elapsed,
            'cancel_requested': callback.cancel_requested, 'max_time_seconds': seconds}


def checked(name, tasks=BASE, boat=True, walk=False, forced=None):
    expected = oracle(tasks, boat, walk)
    if forced:
        expected = {p for p in expected if all((s, m) == forced[k] for k, s, m in p if k in forced)}
    got = solve(tasks, boat, walk, forced)
    assert set(got['solutions']) == expected, (name, got, expected)
    assert got['status'] == ('OPTIMAL' if expected else 'INFEASIBLE'), (name, got)
    got['independent_oracle_count'] = len(expected)
    return got


def main():
    begin = time.perf_counter()
    results = {}
    results['two_ferry_obligations'] = checked('baseline')
    assert results['two_ferry_obligations']['count'] == 7
    results['choice_A_first'] = checked('A first', forced={'A': (0, 'FERRY'), 'B': (2, 'FERRY')})
    results['choice_B_first'] = checked('B first', forced={'A': (4, 'FERRY'), 'B': (2, 'FERRY')})
    results['incompatible_same_departure'] = checked('overlap', forced={'A': (2, 'FERRY'), 'B': (2, 'FERRY')})
    results['no_teleport_to_east_bank'] = checked('initial travel', tasks=(replace(BASE[1], lo=1, hi=1),))
    results['cancel_B_explicitly'] = checked('cancel B', tasks=(BASE[0],))
    # Adding alternatives must expose options, without an objective that picks a mandatory story route.
    results['before_boat_taken_with_walk'] = checked('routes', walk=True)
    results['after_boat_taken_walk_only'] = checked('boat taken', boat=False, walk=True)
    tight = (BASE[0], replace(BASE[1], lo=2, deadline=4))
    results['tight_B_before_boat_taken'] = checked('tight baseline', tasks=tight, walk=True)
    results['tight_B_after_boat_taken'] = checked('lawful refusal', tasks=tight, boat=False, walk=True)
    # A changed deadline is a proposal requiring acceptance, not a fulfilled original obligation.
    late_proposal = (tight[0], replace(tight[1], deadline=6))
    results['proposed_B_two_units_late'] = checked('late proposal', tasks=late_proposal, boat=False, walk=True)
    results['proposed_B_two_units_late']['B_lateness_units'] = 2
    results['tiny_timeout'] = solve(seconds=1e-9)
    assert results['tiny_timeout']['status'] == 'UNKNOWN' and results['tiny_timeout']['count'] == 0
    results['search_cancel_after_first_candidate'] = solve(stop_after=1)
    assert results['search_cancel_after_first_candidate']['cancel_requested']
    assert results['search_cancel_after_first_candidate']['count'] == 1
    assert results['search_cancel_after_first_candidate']['status'] == 'FEASIBLE'
    windows = [(lo, hi) for lo in range(5) for hi in range(lo, 5)]
    grids = 0
    projected = 0
    for wa, wb, active in product(windows, windows, ('AB', 'A', 'B')):
        tasks = tuple(replace(t, lo=w[0], hi=w[1]) for t, w in zip(BASE, (wa, wb)) if t.key in active)
        got = checked('grid', tasks=tasks)
        projected += got['count']
        grids += 1
    versions = {p: importlib.metadata.version(p) for p in ('ortools', 'numpy', 'pandas', 'protobuf')}
    report = {'boundary': 'synthetic isolated solver proof only; no game, AI GM or human acceptance',
              'units': 'synthetic integer time units, not D&D travel calibration',
              'python': platform.python_version(), 'versions': versions,
              'exhaustive_grid': {'cases': grids, 'window_pairs': len(windows)**2,
                                  'mismatches': 0, 'total_feasible_schedules': projected},
              'cases': results, 'total_seconds': time.perf_counter() - begin}
    output = ROOT / ('results-' + time.strftime('%Y%m%dT%H%M%S') + '-' + str(time.time_ns()) + '.json')
    with output.open('x', encoding='utf-8') as stream:
        json.dump(report, stream, indent=2)
        stream.write('\n')
    print(json.dumps({'result': str(output), 'versions': versions,
                      'grid': report['exhaustive_grid'], 'case_counts': {k: (v['status'], v['count']) for k, v in results.items()},
                      'total_seconds': report['total_seconds']}, indent=2))

if __name__ == '__main__':
    if not __debug__:
        sys.exit('Validation requires assertions. Run without -O.')
    main()
