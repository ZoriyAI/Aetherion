#!/usr/bin/env python3
"""Read-only verifier: DIST OUTPUT. Prints summaries, never player speech."""
import sys
if not __debug__:
    print('{"status":"FAIL","error":"OPTIMIZATION_FORBIDDEN"}')
    raise SystemExit(2)

import argparse
import hashlib
import json
import math
import sqlite3
from pathlib import Path

def verify(dist, folder):
    report = json.loads((folder/'proof.json').read_text())
    assert report['status'] == 'PASS' and report['scope'] == 'PACKAGED_JVM_PROTOCOL'
    assert report['architect'] == report['gm'] == 'SCRIPTED_TEST_PROVIDER'
    assert report['providerFailures'] == [] and 'errorType' not in report
    assert report['humanAcceptance'] is report['physicalPhone'] is report['browser'] is False
    assert report['tmpdir'] == 'tmp' and (folder/'tmp').is_dir() and not (folder/'tmp').is_symlink()
    assert not (folder/'failure.txt').exists() and not (folder/'views.json').exists()
    assert all(p.stat().st_size == 0 for p in folder.glob('jvm-stream-*.stderr'))
    # Independently enumerate actual files, not paths supplied by the report.
    root = Path(__file__).resolve().parent
    scripts = ('campaign-paired-model-players.py', 'verify-paired-model-players.py', 'campaign-table-bots.py', 'campaign-group.py')
    paths = {('distribution/' + str(p.relative_to(dist))): p for p in [dist/'bin/server-app', dist/'data/catalog-v2.sqlite', *sorted((dist/'lib').glob('*.jar'))]}
    assert list((dist/'lib').glob('*.jar'))
    paths.update({('scripts/'+name):root/name for name in scripts})
    actual = {name:hashlib.sha256(path.read_bytes()).hexdigest() for name,path in paths.items()}
    assert actual == report['artifactSha256']
    players = report['players']
    assert isinstance(players, list) and [p['seat'] for p in players] == ['p1', 'p2']
    assert json.loads((folder/'decisions.json').read_text()) == players
    assert len({p['model'] for p in players}) == 2
    assert all(isinstance(p['model'], str) and p['model'].strip() for p in players)
    assert type(report['inferenceRequestsThisRun']) is int
    common = {'seat','model','actor','publicScene','decision','requestCount','acceptedRevision','replayMode'}
    if report['mode'] == 'REPLAY_DATA_ONLY':
        assert report['inferenceRequestsThisRun'] == 0 and report['inferenceEvidence'] == 'NONE_DATA_REPLAY'
        for player in players:
            assert set(player) == common | {'sourceDecisionSha256'}
            assert player['actor'] == 'REPLAY_PLAYER_DATA' and player['replayMode'] is True
            assert type(player['requestCount']) is int and player['requestCount'] == 0
            assert player['sourceDecisionSha256'] == hashlib.sha256(json.dumps(player['decision'],ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    else:
        assert report['mode'] == 'LIVE_MODEL_PLAYERS' and report['inferenceEvidence'] == 'LIVE_RESPONSE_RECEIPTS'
        assert report['inferenceRequestsThisRun'] == 2
        assert len({p['endpoint']['port'] for p in players}) == 2
        for player in players:
            assert set(player) == common | {'elapsedSeconds','finishReason','modelResponseSha256','responseModel','endpoint'}
            assert player['actor'] == 'REAL_MODEL_PLAYER' and player['replayMode'] is False
            assert type(player['requestCount']) is int and player['requestCount'] == 1
            assert player['responseModel'] == player['model']
            assert set(player['endpoint']) == {'host','port'} and player['endpoint']['host'] == '127.0.0.1'
            assert type(player['endpoint']['port']) is int and 1 <= player['endpoint']['port'] <= 65535
            assert type(player['elapsedSeconds']) in (int,float) and math.isfinite(player['elapsedSeconds']) and player['elapsedSeconds'] >= 0
            assert player['finishReason'] == 'stop'
            assert len(player['modelResponseSha256']) == 64 and set(player['modelResponseSha256']) <= set('0123456789abcdef')
    with sqlite3.connect((folder/'campaign.sqlite').as_uri()+'?mode=ro', uri=True) as db:
        assert db.execute('PRAGMA integrity_check').fetchall() == [('ok',)]
        assert db.execute('PRAGMA foreign_key_check').fetchall() == []
        saves = db.execute('SELECT state_version,payload FROM campaign_saves').fetchall()
        assert len(saves) == 1
        snapshot = json.loads(saves[0][1])
        trail = db.execute('SELECT game_id,session_id,revision,operation,seat,verb,world_minute FROM campaign_event_trail ORDER BY revision').fetchall()
        assert [list(row) for row in trail] == report['eventTrail']
        assert len(trail) == report['events'] == db.execute('SELECT COUNT(*) FROM campaign_events').fetchone()[0]
        assert [r[2] for r in trail] == list(range(1,len(trail)+1)) and saves[0][0] == len(trail)
        assert len({r[0] for r in trail}) == 1 and len({r[1] for r in trail}) == report['sessions'] == 2
        assert sum(r[5] == 'PASS' for r in trail) == sum(r[5] == 'REVEAL' for r in trail) == report['handoffs'] == 3
        assert report['jvmProcesses'] == len(list(folder.glob('jvm-stream-*.stderr'))) == 3
        rows = db.execute("SELECT e.revision,s.seat,v.verb,e.input FROM campaign_events e JOIN campaign_seats s USING(seat_pk) JOIN campaign_verbs v USING(verb_pk) WHERE v.verb='SPEAK' ORDER BY e.revision").fetchall()
        assert len(rows) == len(players) == 2
        for row, player in zip(rows, players):
            expected = dict(seat=player['seat'], **player['decision'])
            assert player['publicScene']['seat'] == player['seat']
            assert row[:3] == (player['acceptedRevision'], player['seat'], 'SPEAK')
            assert json.loads(row[3]) == dict(line=expected, confirmed=True)
            assert sum(event['hero'] == expected for event in snapshot['base']['story']['history']) == 1
        logical = hashlib.sha256('\n'.join(db.iterdump()).encode()).hexdigest()
        assert logical == report['sqliteLogicalSha256']
    return dict(status='PASS', mode=report['mode'], inferenceEvidence=report['inferenceEvidence'],
                inferenceRequestsThisRun=report['inferenceRequestsThisRun'], exactConfirmedInputs=True,
                exactSnapshotHistory=True, saves=1, events=len(trail), sessions=2, artifactFiles=len(actual),
                artifactsMatch=True, integrity='ok', foreignKeys='ok', rawDiagnostics=False, logicalSha256=logical)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('distribution', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    try:
        result = verify(args.distribution.resolve(), args.output.resolve())
    except Exception as error:
        result = dict(status='FAIL', errorType=type(error).__name__)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['status'] == 'PASS' else 1

if __name__ == '__main__':
    raise SystemExit(main())
