#!/usr/bin/env python3
"""Synthetic proof adapter. Real model players, explicitly scripted world provider.

python3 -B campaign-paired-model-players.py DIST NEW_OUTPUT (--live | --replay DECISIONS_JSON)
Live configuration: PAIRED_LOCAL_AI_PORT/MODEL and PAIRED_CLUSTER_AI_PORT/MODEL.
Optional credentials: PAIRED_LOCAL_AI_KEY_FILE and PAIRED_CLUSTER_AI_KEY_FILE.
Only literal 127.0.0.1 is used; redirects and environment HTTP proxies are disabled.
Replay uses retained synthetic player decisions without any inference requests.
"""
import argparse
import hashlib
import json
import os
import re
import runpy
import shlex
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BOTS = runpy.run_path(str(ROOT / 'campaign-table-bots.py'))
PREMISE = 'Синтетическая партия: город на высоких мостах готовится к дождю. Во дворе водомера встречаются два героя. У каждого свой выбор, обязательного маршрута нет.'

def artifact_digests(dist):
    """Bind the proof to actual packaged entry point, catalog, JARs and verifier."""
    scripts = ('campaign-paired-model-players.py', 'verify-paired-model-players.py', 'campaign-table-bots.py', 'campaign-group.py')
    paths = {('distribution/' + str(p.relative_to(dist))): p for p in [dist/'bin/server-app', dist/'data/catalog-v2.sqlite', *sorted((dist/'lib').glob('*.jar'))]}
    paths.update({('scripts/' + name): ROOT/name for name in scripts})
    return {name:hashlib.sha256(path.read_bytes()).hexdigest() for name,path in paths.items()}

class ModelResponseError(ValueError):
    """Only fixed diagnostic codes from this adapter may appear in a report."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError('Redirect refused')

OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

def live_config(prefix):
    """Read a bounded loopback target; never include credentials in diagnostics."""
    raw = os.environ.get(prefix + '_PORT', '')
    if not raw.isascii() or not raw.isdecimal() or not 1 <= int(raw) <= 65535:
        raise ValueError(prefix + '_PORT must be an integer from 1 to 65535')
    name = os.environ.get(prefix + '_MODEL', '').strip()
    if not name or len(name) > 200 or any(ord(ch) < 32 for ch in name):
        raise ValueError(prefix + '_MODEL must be a nonempty model identifier')
    key_path = os.environ.get(prefix + '_KEY_FILE')
    key = None
    if key_path:
        try:
            key = Path(key_path).read_text(encoding='utf-8').strip()
        except OSError:
            raise ValueError(prefix + '_KEY_FILE could not be read') from None
        if not key or any(ord(ch) < 32 for ch in key):
            raise ValueError(prefix + '_KEY_FILE must contain a nonempty single-line key')
    api = os.environ.get(prefix + '_API', 'openai')
    if api not in ('openai', 'ollama'):
        raise ValueError(prefix + '_API must be openai or ollama')
    return dict(port=int(raw), model=name, key=key, api=api)

def validate_decision(decision):
    if not isinstance(decision, dict) or set(decision) != {'kind', 'thread', 'words'}:
        raise ValueError('Expected a decision object with kind, thread, words')
    if decision['kind'] not in ('FOLLOW', 'DECLINE', 'FREE'):
        raise ValueError('Invalid decision kind')
    if (decision['thread'] is not None if decision['kind'] == 'FREE' else decision['thread'] not in ('CENTRAL', 'SIDE')):
        raise ValueError('Invalid decision thread')
    if not isinstance(decision['words'], str) or not 5 <= len(decision['words']) <= 800:
        raise ValueError('Expected 5 to 800 synthetic player characters')

def replay_receipts(path):
    try:
        rows = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        raise ValueError('Replay must be a readable JSON file') from None
    if not isinstance(rows, list) or len(rows) != 2:
        raise ValueError('Replay must contain exactly two synthetic player decisions')
    for row, seat in zip(rows, ('p1', 'p2')):
        if not isinstance(row, dict) or row.get('seat') != seat or not isinstance(row.get('model'), str) or not row['model'].strip():
            raise ValueError('Replay player identities must be p1 then p2 with model identifiers')
        validate_decision(row.get('decision'))
        if not isinstance(row.get('publicScene'), dict):
            raise ValueError('Replay requires original public synthetic scene evidence')
    return rows

def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

class ScriptedServer(HTTPServer):
    """Keep transport failures attributable without emitting raw traceback/input."""
    def handle_error(self, request, client_address):
        self.failures.append('SCRIPTED_PROVIDER_TRANSPORT_FAILURE')

class ScriptedWorld(BaseHTTPRequestHandler):
    """Test-only deterministic narrator. Never impersonates a live AI GM."""
    def log_message(self, *args):
        return

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            schema = request['response_format']['json_schema']
            context = json.loads(request['messages'][1]['content'])
            role = schema['name']
            self.server.calls.append(role)
            if role == 'ARCHITECT':
                answer = dict(personRole='Смотритель водомера', secondRole='', thirdRole='', place='Двор водомера', person='Эрн', need='Сверить отметки воды', opening='У водомера лежат мокрые верёвки. Герои могут выбирать свои дела.', central='Найти лодку до дождя', side='Осмотреть старую мельницу', secondPerson='', secondNeed='', thirdPerson='', thirdNeed='', pastWitness='OPENING', pastHours='12', pastAccount='Вода поднялась на одну отметку.')
            elif role == 'ACTIVITY':
                answer = dict(kind='NONE', reply='')
            elif role == 'GM':
                current = context['current']
                assert current['kind'] in ('FREE', 'FOLLOW', 'DECLINE')
                answer = dict(kind='SCENE', reply='Эрн выслушал решение героя: ' + current['words'], development='Во дворе продолжают укрывать инструменты от дождя. Другой герой по-прежнему решает за себя.')
            else:
                raise RuntimeError('Unexpected scripted provider role: ' + role)
            fields = schema['schema']['properties']
            answer = {k: answer[k] for k in fields}
            assert set(answer) == set(schema['schema']['required'])
            body = json.dumps(dict(choices=[dict(finish_reason='stop', message=dict(content=json.dumps(answer, ensure_ascii=False)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__)
            body = b'Scripted provider failed'
            self.send_response(500)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

def model_choice(seat, config, public_scene, output):
    """Send only explicitly public synthetic scene and player instructions."""
    header = {'Content-Type': 'application/json'}
    if config['key']:
        header['Authorization'] = 'Bearer ' + config['key']
    port, model_name = config['port'], config['model']
    prompt = ('Ты ИГРОК, не ведущий, в новой полностью синтетической партии. Управляешь только своим героем ' + seat + '. '
              'Твоя открытая сцена: ' + json.dumps(public_scene, ensure_ascii=False) + '. '
              'Прими одно осмысленное личное решение, учитывая предстоящий дождь и свободу второго героя. '
              'Выбирай самостоятельно: FOLLOW или DECLINE для CENTRAL (лодка) либо SIDE (мельница), либо FREE для собственного мирного действия. '
              'Не назначай исход, действия других героев или NPC и не бросай кости. '
              'Верни только JSON с полями kind (FOLLOW/DECLINE/FREE), thread (CENTRAL/SIDE или null для FREE), words (одна короткая фраза от первого лица по-русски с решением и причиной).')
    native = config.get('api') == 'ollama'
    messages = [dict(role='user', content=prompt)]
    if native:
        path = '/api/chat'
        body = dict(model=model_name, messages=messages, stream=False, think=False, format='json',
                    options=dict(temperature=0.1, num_predict=350))
    else:
        path = '/v1/chat/completions'
        body = dict(model=model_name, messages=messages, temperature=0.1, max_tokens=350,
                    chat_template_kwargs={'enable_thinking': False})
    started = time.monotonic()
    request = urllib.request.Request(f'http://127.0.0.1:{port}{path}', json.dumps(body).encode(), headers=header)
    try:
        with OPENER.open(request, timeout=160) as response:
            data = json.load(response)
    except urllib.error.HTTPError as error:
        # Error bodies may contain sensitive provider details; retain only status.
        if error.code == 503 and seat == 'p1' and not native:
            try:
                with OPENER.open(f'http://127.0.0.1:{port}/health', timeout=10) as health:
                    health.read(4096)
            except (OSError, ValueError):
                raise RuntimeError('Local inference unavailable; health check failed') from None
        raise RuntimeError(f'Inference HTTP status {error.code}') from None
    if data.get('model') != model_name:
        raise ModelResponseError('MODEL_MISMATCH')
    choice = data if native else data['choices'][0]
    reason = choice.get('done_reason' if native else 'finish_reason')
    if reason != 'stop' or (native and data.get('done') is not True):
        raise ModelResponseError('INCOMPLETE_RESPONSE')
    text = choice['message']['content']
    cleaned = re.sub(r'^```(?:json)?\s*|\s*```$', '', text.strip())
    try:
        decision = json.loads(cleaned)
    except ValueError:
        raise ModelResponseError('INVALID_RESPONSE_JSON') from None
    try:
        validate_decision(decision)
    except ValueError:
        raise ModelResponseError('INVALID_PLAYER_DECISION') from None
    receipt = dict(seat=seat, model=model_name, actor='REAL_MODEL_PLAYER', publicScene=public_scene, decision=decision,
                   requestCount=1, elapsedSeconds=round(time.monotonic()-started, 3), finishReason=reason,
                   modelResponseSha256=hashlib.sha256(text.encode()).hexdigest(), responseModel=data['model'],
                   endpoint=dict(host='127.0.0.1', port=port))
    write(output / (seat + '-decision.json'), receipt)
    return receipt

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('distribution', type=Path)
    parser.add_argument('output', type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--live', action='store_true')
    mode.add_argument('--replay', type=Path, metavar='SYNTHETIC_DECISIONS_JSON')
    args = parser.parse_args()
    if not __debug__:
        parser.error('Assertions must be enabled')
    dist, out = args.distribution.resolve(), args.output.resolve()
    if not (dist/'bin/server-app').is_file() or not (dist/'data/catalog-v2.sqlite').is_file():
        parser.error('Distribution requires bin/server-app and data/catalog-v2.sqlite')
    if not os.environ.get('JAVA_HOME'):
        parser.error('Set JAVA_HOME to JDK 21')
    try:
        replay = replay_receipts(args.replay) if args.replay else None
        configs = [live_config(prefix) for prefix in ('PAIRED_LOCAL_AI', 'PAIRED_CLUSTER_AI')] if args.live else None
        if configs and (configs[0]['port'] == configs[1]['port'] or configs[0]['model'] == configs[1]['model']):
            raise ValueError('Live players require distinct loopback ports and model identifiers')
    except ValueError as error:
        parser.error(str(error))
    out.mkdir(mode=0o700)
    tmp = out/'tmp'
    tmp.mkdir(mode=0o700)
    artifacts = artifact_digests(dist)
    report = dict(status='IN_PROGRESS', architect='SCRIPTED_TEST_PROVIDER', gm='SCRIPTED_TEST_PROVIDER', players=[],
                  scope='PACKAGED_JVM_PROTOCOL', physicalPhone=False, browser=False, humanAcceptance=False,
                  mode='LIVE_MODEL_PLAYERS' if args.live else 'REPLAY_DATA_ONLY', inferenceRequestsThisRun=0,
                  inferenceEvidence='LIVE_RESPONSE_RECEIPTS' if args.live else 'NONE_DATA_REPLAY',
                  artifactSha256=artifacts, tmpdir='tmp')
    write(out/'proof.json', report)
    with ScriptedServer(('127.0.0.1', 0), ScriptedWorld) as model:
        model.calls, model.failures = [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ('PATH', 'JAVA_HOME')}
        env.update(TMPDIR=str(tmp), JAVA_OPTS=shlex.quote('-Djava.io.tmpdir='+str(tmp)), TABLE_BOTS_NO_RAW_DIAGNOSTICS='1')
        env.update(LANG='C.UTF-8', LC_ALL='C.UTF-8', TABLE_BOTS_STREAM='1', AETHERION_AI_MODEL='explicitly-scripted-paired-world', AETHERION_AI_PORT=str(model.server_port), AETHERION_RECALL='0')
        p = BOTS['Table'](dist, out, env, model, stream_timeout_seconds=180)
        p.handoffs = 0
        try:
            heroes = [dict(seat='p1', character='Мира', basis='FIGHTER', skin=None), dict(seat='p2', character='Олег', basis='FIGHTER', skin=None)]
            p.step('CREATE', starter='p1', heroes=heroes, premise=PREMISE)
            p.step('ACCEPT')
            for hero in heroes:
                p.seat(hero['seat'])
                p.step('SHEET', **BOTS['SHEET'])
            for i, seat in enumerate(('p1', 'p2')):
                p.seat(seat)
                assert p.view['phase'] == 'PLAY'
                public = dict(seat=seat, world=p.view['world'], decisions=p.view['decisions'], answer=p.view.get('answer'))
                if replay is not None:
                    original = replay[i]
                    assert original['publicScene'] == public, 'Replay public scene mismatch'
                    receipt = dict(seat=seat, model=original['model'], actor='REPLAY_PLAYER_DATA',
                                   publicScene=public, decision=original['decision'], requestCount=0,
                                   sourceDecisionSha256=hashlib.sha256(json.dumps(original['decision'], ensure_ascii=False, sort_keys=True).encode()).hexdigest())
                else:
                    report['inferenceRequestsThisRun'] += 1
                    receipt = model_choice(seat, configs[i], public, out)
                decision = receipt['decision']
                command = p.say(decision['words'], decision['kind'], decision['thread'])
                assert not p.view.get('plan') and not p.view.get('pending') and not p.view.get('activity')
                p.resume(command)
                receipt = dict(receipt, acceptedRevision=p.view['revision'], replayMode=replay is not None)
                report['players'].append(receipt)
                write(out/'decisions.json', report['players'])
                write(out/'proof.json', report)
            rows, payload = BOTS['stored'](out)
            history = payload['base']['story']['history']
            for actor in report['players']:
                expected = dict(seat=actor['seat'], **actor['decision'])
                assert sum(item['hero'] == expected for item in history) == 1
            before = BOTS['stored'](out)
            calls = list(model.calls)
            p.restart()
            p.resume(command)
            assert BOTS['stored'](out) == before and model.calls == calls
            p.step('CONTINUE')
            p.resume()
            p.restart()
            p.resume()
            p.restart()
            rows, payload = BOTS['stored'](out)
            assert len({r[0] for r in rows}) == 1 and len({r[1] for r in rows}) == 2
            assert [r[2:6] for r in rows] == p.events
            assert not model.failures
            assert artifact_digests(dist) == artifacts, 'Artifact files changed during proof'
            with sqlite3.connect((out/'campaign.sqlite').as_uri()+'?mode=ro', uri=True) as db:
                schema = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
                logical_hash = hashlib.sha256('\n'.join(db.iterdump()).encode()).hexdigest()
            report.update(status='PASS', sessions=2, events=len(rows), handoffs=p.handoffs, jvmProcesses=p.process_count,
                          exactPlayerHistory=True, restartReadback=True, receiptReplayNoNewProviderCalls=True,
                          sqliteIntegrity='ok', sqliteForeignKeys='ok', sqliteLogicalSha256=logical_hash,
                          eventTrail=rows, modelProviderCalls=model.calls, providerFailures=model.failures, sqliteTables=schema,
                          limitations='Scripted Architect/GM. Inference players only. Protocol handoff, no physical phone, browser rendering, live AI GM or human acceptance.')
        except ModelResponseError as error:
            report.update(status='FAIL', errorType=type(error).__name__, errorCode=str(error))
        except Exception as error:
            # Do not persist exception text, request bodies, keys or raw provider output.
            report.update(status='FAIL', errorType=type(error).__name__)
        finally:
            try:
                p.restart()
            except Exception as error:
                report.update(status='FAIL', errorType=type(error).__name__)
            model.shutdown()
            write(out/'proof.json', report)
    print(json.dumps({k:report[k] for k in ('status','mode','inferenceRequestsThisRun','sessions','events','handoffs','jvmProcesses','limitations','errorType','errorCode') if k in report}, ensure_ascii=False))
    return 0 if report['status'] == 'PASS' else 1

if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except Exception as error:
        print(json.dumps(dict(status='FAIL', errorType=type(error).__name__)))
        raise SystemExit(1) from None
