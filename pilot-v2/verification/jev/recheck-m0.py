#!/usr/bin/env python3
"""Audit public M0 judgment aggregate locally. No SDK, account, HTTP or campaign data."""
import argparse
import hashlib
import json
import math
from pathlib import Path
from statistics import mean, correlation, median
from collections import Counter, defaultdict


def ranks(xs):
    return [sum(y < x for y in xs) + (xs.count(x) + 1) / 2 for x in xs]


def spread(d):
    return -sum(p * math.log(p) for p in d.values() if p) / math.log(len(d))


def dist(d, archived=False):
    assert len(d) > 1 and all(0 <= p <= 1 and math.isfinite(p) for p in d.values())
    # Reproduce published decimals as stored. Never use rounded samples for gameplay.
    assert math.isclose(sum(d.values()), 1, abs_tol=.010001 if archived else 1e-6)
    return d


def average(series, archived=False):
    assert series and all(set(row) == set(series[0]) for row in series)
    return dist({k: sum(d[k] / len(series) for d in series) for k in series[0]}, archived)


def review(base):
    folder = base / 'spikes/m0-jev'
    log = (folder / 'results/run-20260917T190755.json').read_bytes()
    labels = (folder / 'labels/labels-20260917T190749.json').read_bytes()
    run = json.loads(log)
    limits = run['criteria']
    assert limits['version'] == 2 and run['requestedModel'] == 'jev-1.13.0'
    by_id = {r['probeId']: r for r in json.loads(labels)['items']}
    results = defaultdict(list)
    calls = run['calls']
    for c in calls:
        assert c['ok'] and c['model'] == run['requestedModel']
        results[c['probeId']].append(c)
    assert len({(r['probeId'], r['rep']) for r in calls}) == len(calls)
    ref_spread, actual_spread, distances = [], [], []
    clear, agreement = 0, 0
    rounded = 0
    for p in run['probes']:
        if p['meta']['test'] != 'judgment':
            continue
        k = p['id']
        panel = by_id[k]
        ref = average([dist(x['probabilities']) for x in panel['samples']])
        assert all(math.isclose(panel['mean'][key], val, abs_tol=1e-8) for key, val in ref.items())
        values = []
        for c in results[k]:
            item = c['answers'][p['meta']['question']]
            data = item['probabilities'] if item['type'] == 'choice' else {'yes': item['noul'], 'no': 1-item['noul']}
            rounded += not math.isclose(sum(data.values()), 1, abs_tol=1e-6)
            values.append(dist(data, archived=True))
        actual = average(values, archived=True)
        assert set(actual) == set(ref)
        distances.append(sum(abs(ref[key] - actual[key]) for key in ref) / 2)
        ref_spread.append(spread(ref))
        actual_spread.append(spread(actual))
        if max(ref.values()) >= limits['referenceClearCut']:
            clear += 1
            agreement += max(ref, key=ref.get) == max(actual, key=actual.get)
    assert len(distances) == len(by_id) == 27
    rho = correlation(ranks(ref_spread), ranks(actual_spread))
    durations = sorted(c['latencyMs'] for c in calls)
    return dict(evidence='OFFLINE_RECOUNT_OF_PUBLISHED_DATA', model=run['requestedModel'],
                runSha256=hashlib.sha256(log).hexdigest(), panelSha256=hashlib.sha256(labels).hexdigest(),
                storedCalls=len(calls), storedProbes=len(run['probes']), newCalls=0, humans=0,
                questions=len(distances), roundedJudgmentRows=rounded, panel=dict(Counter(s['model'] for i in by_id.values() for s in i['samples'])),
                tv=mean(distances), rho=rho, clear=clear, agree=agreement,
                referenceCheck=dict(distance=mean(distances) <= limits['referenceMeanTv'],
                                    spread=rho >= limits['referenceSpreadCorrelation'],
                                    top=agreement/clear >= limits['referenceTopAgreement']),
                recordedMedianMs=median(durations), recordedNearestRankP95Ms=durations[math.ceil(.95*len(durations))-1])


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('repo', type=Path, help='lmvdz/rpg-jev at 173cdf85ed410e53b696634acddfbd5180626daa')
    print(json.dumps(review(p.parse_args().repo), indent=2))
