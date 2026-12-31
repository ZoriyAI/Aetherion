#!/usr/bin/env python3
"""Offline exhaustive oracle for the actual optimization/select.py in a release JAR."""
import argparse
from collections import Counter
import contextlib
import hashlib
import io
import itertools
import json
import os
from pathlib import Path
import random
import subprocess
import sys
import time
import zipfile


def score(rows, indexes):
    picked = [rows[i] for i in indexes]
    return (len({r[0] for r in picked}), len({(r[0], r[1]) for r in picked}),
            len(picked), -sum(indexes))


def legal(problem, indexes):
    rows = problem['rows']
    if not isinstance(indexes, list) or not 1 <= len(indexes) <= problem['limit']:
        return False
    if any(type(i) is not int or not 0 <= i < len(rows) for i in indexes):
        return False
    if indexes != sorted(set(indexes)):
        return False
    picked = [rows[i] for i in indexes]
    return len({r[2] for r in picked}) == len(picked) and all(
        n <= problem['familyLimit'] for n in Counter(r[0] for r in picked).values())


def exhaustive(problem):
    best, witnesses, masks = None, [], {}
    for size in range(1, min(len(problem['rows']), problem['limit']) + 1):
        for combination in itertools.combinations(range(len(problem['rows'])), size):
            indexes = list(combination)
            if not legal(problem, indexes):
                continue
            value = score(problem['rows'], indexes)
            masks[str(sum(1 << i for i in indexes))] = value
            if best is None or value > best:
                best, witnesses = value, [indexes]
            elif value == best:
                witnesses.append(indexes)
    assert best is not None
    return best, witnesses, masks


def samples(total):
    # Explicit ties, conflicting identities across families, shared topic labels,
    # family caps, full duplicates, and limits exceeding the population.
    fixed = [
        {'rows': [[0,0,0]], 'limit': 12, 'familyLimit':12},
        {'rows': [[0,0,0]] * 8, 'limit': 8, 'familyLimit':8},
        {'rows': [[0,0,0],[0,1,1],[1,0,0],[1,1,1]], 'limit':2,'familyLimit':1},
        {'rows': [[0,0,0],[1,0,1],[0,1,2],[1,1,3]], 'limit':3,'familyLimit':2},
        {'rows': [[0,i,i] for i in range(8)], 'limit':8,'familyLimit':1},
        {'rows': [[i,0,0] for i in range(8)], 'limit':8,'familyLimit':8},
    ]
    yield from fixed
    rng = random.Random(31006755)
    for index in range(total - len(fixed)):
        n = rng.randint(1, 10)
        mode = index % 8
        rows = []
        for i in range(n):
            if mode == 0:
                row = [rng.randrange(4), 0, i]
            elif mode == 1:
                row = [0, rng.randrange(4), rng.randrange(4)]
            elif mode == 2:
                row = [rng.randrange(4), rng.randrange(4), 0]
            elif mode == 3:
                row = [rng.randrange(2), rng.randrange(2), rng.randrange(3)]
            elif mode == 4:
                row = [i % 4, i % 3, i]
            elif mode == 5:
                row = [rng.randrange(4), rng.randrange(3), rng.randrange(n)]
            elif mode == 6 and rows:
                row = list(rng.choice(rows))
            else:
                row = [rng.randrange(4), rng.randrange(3), i]
            rows.append(row)
        yield {'rows': rows, 'limit':rng.choice([1,2,3,4,8,12]),
               'familyLimit':rng.choice([1,2,3,8,12])}


def namespace(source):
    result = {'__name__':'packaged_portfolio_verification'}
    exec(compile(source, 'optimization/select.py', 'exec'), result)
    return result


def solve(ns, problem, cp_model):
    stream = io.StringIO()
    with contextlib.redirect_stdout(stream):
        ns['optimize'](problem, cp_model, time.monotonic()+1.6)
    return json.loads(stream.getvalue())


def check(problem, response, optimum):
    indexes = response.get('indexes')
    return response.get('status') == 'OPTIMAL' and legal(problem, indexes) and score(problem['rows'], indexes) == optimum


def main():
    if not __debug__:
        raise SystemExit('Run without -O or -OO, verification requires assertions')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jar', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    # Restrict all inherited threads and children to one available CPU.
    if hasattr(os, 'sched_getaffinity'):
        os.sched_setaffinity(0, {min(os.sched_getaffinity(0))})
    for key in ('OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','NUMEXPR_NUM_THREADS'):
        os.environ[key] = '1'
    import ortools
    from ortools.sat.python import cp_model
    if ortools.__version__ != '9.15.6755':
        raise SystemExit('Required installed offline package: ortools==9.15.6755')
    args.out.mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(args.jar) as jar:
        source_bytes = jar.read('optimization/select.py')
    # This release-specific check executes only the audited optimizer resource from the release.
    if hashlib.sha256(source_bytes).hexdigest() != '50a71d8e0e2ec0e7ed9bb8580324a0bc7222726bdc4080a4e33924259c5f75f5':
        raise SystemExit('Expected the dev.20.31 optimization/select.py digest')
    source = source_bytes.decode('utf-8')
    (args.out/'select-packaged.py').write_bytes(source_bytes)
    ns = namespace(source)
    problems = list(samples(1024))
    evidence = []
    started = time.monotonic()
    optimum_sets, ties, improved = 0, 0, 0
    for i, problem in enumerate(problems):
        optimum, witnesses, masks = exhaustive(problem)
        checked = len(masks)
        response = solve(ns, problem, cp_model)
        if not check(problem, response, optimum):
            raise AssertionError({'case':i,'problem':problem,'response':response,'optimum':optimum})
        optimum_sets += checked
        ties += len(witnesses) > 1
        baseline = []
        for j in range(len(problem['rows'])):
            if legal(problem, baseline+[j]):
                baseline.append(j)
        improved += score(problem['rows'], baseline) < optimum
        evidence.append({'case':i,'problem':problem,'response':response,
                         'oracle':optimum,'equally_optimal_sets':len(witnesses),
                         'legal_subsets_examined':checked,'legal_masks':masks})
    # Mutate only an in-memory copy; oracle remains unchanged.
    controls = {}
    mutations = {
        'global_topic_instead_of_family_topic':
            ('topics.setdefault((family, topic), []).append(chosen[i])',
             'topics.setdefault(topic, []).append(chosen[i])'),
        'identity_constraint_disabled':
            ('model.add(sum(variables) <= 1)', 'model.add(sum(variables) <= 64)'),
        'family_constraint_disabled':
            ('model.add(sum(variables) <= problem["familyLimit"])', 'model.add(sum(variables) <= 64)'),
    }
    for name, (old, new) in mutations.items():
        assert source.count(old) == 1, name
        mutant = namespace(source.replace(old, new))
        for item in evidence:
            response = solve(mutant, item['problem'], cp_model)
            if not check(item['problem'], response, tuple(item['oracle'])):
                controls[name] = {'detected':True,'case':item['case'],'response':response}
                break
        assert name in controls, 'Undetected negative control: '+name
    # Also exercise real entry point in fresh interpreter, not just direct optimize().
    cold = []
    for case in range(6):
        result = subprocess.run([sys.executable, '-B', '-c', source],
            input=json.dumps(problems[case]), text=True, capture_output=True, timeout=6,
            env={key: '1' for key in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS')})
        assert result.returncode == 0 and not result.stderr, result.stderr
        response = json.loads(result.stdout)
        assert check(problems[case], response, tuple(evidence[case]['oracle']))
        cold.append({'case':case,'response':response})
    (args.out/'cases.jsonl').write_text(''.join(json.dumps(x,separators=(',',':'))+'\n' for x in evidence))
    report = {'status':'PASS', 'scope':'packaged Python selection function and six fresh Python entry points; not Kotlin/JVM/game acceptance',
        'cases':len(evidence),'seed':31006755,'rows_range':[1,10],
        'ortools_version':ortools.__version__,'cpu_count':1,
        'select_sha256':hashlib.sha256(source_bytes).hexdigest(),
        'jar_sha256':hashlib.sha256(args.jar.read_bytes()).hexdigest(),
        'legal_subsets_examined':optimum_sets,'cases_with_equally_optimal_sets':ties,
        'improvements_over_first_legal':improved,'negative_controls':controls,
        'cold_entrypoints':cold,'elapsed_seconds':round(time.monotonic()-started,3),
    }
    (args.out/'summary.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2))

if __name__ == '__main__':
    main()
