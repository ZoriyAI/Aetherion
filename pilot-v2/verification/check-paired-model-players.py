#!/usr/bin/env python3
"""Negative controls for a paired replay. Outputs go next to the replay and no inference service is contacted."""
import argparse
import copy
import io
import json
import os
import runpy
import shutil
import subprocess
import sys
from pathlib import Path

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('distribution', type=Path)
    parser.add_argument('result', type=Path)
    args = parser.parse_args()
    if not __debug__:
        parser.error('Assertions must be enabled')
    root = Path(__file__).resolve().parent
    baseline = json.loads((args.result/'proof.json').read_text())
    controls = args.result.resolve().parent/('negative-controls-'+args.result.name)
    controls.mkdir(mode=0o700)
    verifier = root/'verify-paired-model-players.py'
    checks = []
    def invoke(folder, optimized=False):
        command = [sys.executable, '-B', *(['-O'] if optimized else []), str(verifier), str(args.distribution), str(folder)]
        result = subprocess.run(command, capture_output=True, text=True, timeout=20)
        assert all(p['decision']['words'] not in result.stdout+result.stderr for p in baseline['players'])
        assert 'SYNTHETIC_RAW_ERROR' not in result.stdout+result.stderr
        return result
    result = invoke(args.result, optimized=True)
    assert result.returncode == 2 and json.loads(result.stdout)['error'] == 'OPTIMIZATION_FORBIDDEN'
    checks.append('optimized_verifier_refused_before_asserts')
    mutations = {
        'replay_claims_calls': lambda p:p.update(inferenceRequestsThisRun=2),
        'replay_claims_live_actor': lambda p:p['players'][0].update(actor='REAL_MODEL_PLAYER'),
        'replay_claims_player_request': lambda p:p['players'][0].update(requestCount=1),
        'wrong_seat_order': lambda p:p.update(players=list(reversed(p['players']))),
        'wrong_event_count': lambda p:p.update(events=p['events']+1),
        'wrong_launcher_digest': lambda p:p['artifactSha256'].update({'distribution/bin/server-app':'0'*64}),
        'raw_error_receipt': lambda p:p.update(providerFailures=['SYNTHETIC_RAW_ERROR']),
    }
    for name, mutate in mutations.items():
        folder = controls/name
        shutil.copytree(args.result, folder)
        report = copy.deepcopy(baseline)
        mutate(report)
        (folder/'proof.json').write_text(json.dumps(report))
        (folder/'decisions.json').write_text(json.dumps(report['players']))
        result = invoke(folder)
        assert result.returncode == 1 and json.loads(result.stdout)['status'] == 'FAIL'
        checks.append(name+'_refused')
    # Exercise reply.model binding without any network, key file or live server.
    namespace = runpy.run_path(str(root/'campaign-paired-model-players.py'))
    class FakeReply:
        def open(self, request, timeout):
            assert request.full_url == 'http://127.0.0.1:12345/v1/chat/completions'
            return io.BytesIO(json.dumps(dict(model='wrong-model', choices=[])).encode())
    namespace['model_choice'].__globals__['OPENER'] = FakeReply()
    try:
        namespace['model_choice']('p1', dict(port=12345, model='expected-model', key=None), {}, controls)
    except ValueError:
        checks.append('actual_reply_model_mismatch_refused_without_network')
    else:
        raise AssertionError('Response model mismatch accepted')
    for name, ports, models in (('same_endpoint',('12345','12345'),('first','second')), ('same_model',('12345','12346'),('same','same'))):
        env = {key:os.environ[key] for key in ('PATH','JAVA_HOME')}
        for prefix,port,model in zip(('PAIRED_LOCAL_AI','PAIRED_CLUSTER_AI'),ports,models):
            env[prefix+'_PORT'],env[prefix+'_MODEL']=port,model
        output = controls/name
        result = subprocess.run([sys.executable,'-B',str(root/'campaign-paired-model-players.py'),str(args.distribution),str(output),'--live'],env=env,capture_output=True,text=True,timeout=20)
        assert result.returncode == 2 and not output.exists()
        checks.append(name+'_refused_before_jvm_or_network')
    assert not (controls/'p1-decision.json').exists()
    receipt = dict(status='PASS', controls=checks, realInferenceRequests=0,
                   stdoutContainsPlayerSpeech=False, rawErrorsEchoed=False,
                   simulatedReplyOnly=True)
    controls.with_suffix('.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps(receipt,indent=2))

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(json.dumps(dict(status='FAIL',errorType=type(error).__name__)))
        raise SystemExit(1) from None
