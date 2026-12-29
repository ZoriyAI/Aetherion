#!/usr/bin/env python3
"""Isolated two-seat WARLOCK protocol proof; scripted players and provider only.
Usage: JAVA_HOME=<Java21> python3 -B campaign-pact.py DIST NEW_OUTPUT
Never opens existing saves, starts Gradle, or touches an active table.
"""
import hashlib
import json
import os
import runpy
import subprocess
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

bots = runpy.run_path(str(Path(__file__).with_name('campaign-table-bots.py')))
Table, stored = bots['Table'], bots['stored']
PREMISE = 'Синтетический мир: поселение в полости ледника обменивает свет на тепло. Два путника ищут свой путь без обязательного боя.'
WARLOCK = dict(strength=8, dexterity=14, constitution=13, intelligence=13, wisdom=10, charisma=17,
               classSkills=['ARCANA', 'HISTORY'], background='ACOLYTE', expertise=[],
               armor=None, shield=False, defense='STANDARD', order='NONE')

class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            schema = request['response_format']['json_schema']
            role = schema['name']
            context = json.loads(request['messages'][1]['content'])
            self.server.calls.append(role)
            if role == 'ARCHITECT':
                answer = dict(personRole='Смотритель тепловой заслонки', secondRole="", thirdRole="",
                              place='Световой колодец', person='Тэль', need='Проверить заслонку тепла',
                              opening='Под прозрачным льдом горят фонари.', central='Изучить трещину', side='Найти источник света',
                              secondPerson='', secondNeed='', thirdPerson='', thirdNeed='',
                              pastWitness='OPENING', pastHours='12', pastAccount='Вчера заслонка свободно открывалась.')
            elif role == 'ACTIVITY':
                answer = dict(kind='NONE', reply='')
            elif role == 'GM':
                answer = dict(kind='SCENE', reply='Тэль показывает холодную стену, оставляя решение путникам.',
                              development='Путники самостоятельно сравнили отражения фонарей во льду.')
            elif role == 'ADVANCEMENT':
                assert context['events']
                answer = dict(event=1)
            else:
                raise AssertionError('Unexpected scripted role: ' + role)
            props = schema['schema']['properties']
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema['schema']['required'])
            assert all('enum' not in props[key] or value in props[key]['enum'] for key, value in answer.items())
            body = json.dumps(dict(choices=[dict(finish_reason='stop', message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ': ' + str(error))
            body = b'Scripted pact provider failed'
            self.send_response(500)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')

def resources(p):
    assert p.view['phase'] == 'PLAY' and p.view['seat'] == 'p1'
    runtime = p.view['runtime']
    assert isinstance(runtime, dict) and isinstance(runtime['slots'], list) and isinstance(runtime['resources'], list)
    return dict(runtime=runtime, selectedSpells=p.view['selectedSpells'], growth=p.view['growth'])

def campaign(p, report):
    p.handoffs = 0
    p.step('CREATE', starter='p1', heroes=[dict(seat='p1', character='Хранитель отблеска', basis='WARLOCK', skin=None),
                                       dict(seat='p2', character='Проводник по льду', basis='FIGHTER', skin=None)], premise=PREMISE)
    p.step('ACCEPT')
    options = p.view['spellOptions']
    assert 'spell:eldritch-blast' in options and 'spell:poison-spray' in options
    p.step('SHEET', **WARLOCK, spells=['spell:eldritch-blast', 'spell:poison-spray'])
    first = resources(p)
    assert first['growth']['level'] == 1
    assert first['runtime']['slots'] == [dict(circle=1, used=0, maximum=1, shortRestRecovery=1)]
    report['level1'] = first
    p.resume()
    p.seat('p2')
    p.step('SHEET', **bots['SHEET'])
    second = p.view['runtime']
    p.seat('p1')
    assert resources(p) == first
    p.say('Я сравниваю отражения фонарей в прозрачном льду и выбираю собственный путь.')
    assert p.view['growth']['mode'] == 'REVIEW'
    p.step('GROWTH', decision='REVIEW')
    assert p.view['growth']['mode'] == 'CHOOSE'
    gain = p.step('GROWTH', decision='FIXED')
    p.resume(gain)
    level2 = resources(p)
    assert level2['growth']['level'] == 2
    assert level2['runtime']['slots'] == [dict(circle=1, used=0, maximum=2, shortRestRecovery=2)]
    assert level2['selectedSpells'] == first['selectedSpells']
    report['level2'] = level2
    p.seat('p2')
    assert p.view['runtime'] == second
    p.seat('p1')
    before, payload = stored(p.folder)
    p.restart()
    p.resume()
    continued = p.step('CONTINUE')
    p.resume(continued)
    after, current = stored(p.folder)
    assert after[:-1] == before and len({r[0] for r in after}) == 1 and len({r[1] for r in after}) == 2
    assert current['actors'] == payload['actors'] and current['minute'] == payload['minute']
    assert resources(p) == level2
    p.restart()
    p.resume()
    assert resources(p) == level2
    p.restart()
    rows, final = stored(p.folder)
    assert [r[2:6] for r in rows] == p.events
    assert final['base']['story']['group']['premise'] == PREMISE
    report.update(status='PASS', gameId=rows[0][0], revisions=len(rows), sessions=len({r[1] for r in rows}),
                  handoffs=p.handoffs, streamProcesses=p.process_count, restartReadback=True,
                  slotSpending='UNPROVEN: selected current WARLOCK spells are cantrips', modelCalls=p.model.calls)
    save(p.folder / 'views.json', p.views)

def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit('Usage: JAVA_HOME=<Java21> python3 -B campaign-pact.py DIST NEW_OUTPUT (assertions required)')
    home, root = (Path(s).resolve() for s in sys.argv[1:])
    assert (home / 'bin/server-app').is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status='IN_PROGRESS', provider='SCRIPTED', playerController='SCRIPTED', seats=2,
                  distribution=str(home), jars={x.name: hashlib.sha256(x.read_bytes()).hexdigest() for x in sorted((home / 'lib').glob('*.jar'))},
                  limitation='No live AI, browser rendering, physical phone or human acceptance')
    save(root / 'proof.json', report)
    with HTTPServer(('127.0.0.1', 0), Provider) as model:
        model.calls, model.failures = [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ('PATH', 'JAVA_HOME') if key in os.environ}
        env.update(LANG='C.UTF-8', LC_ALL='C.UTF-8', AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL='scripted-pact-bot', AETHERION_RECALL='0', TABLE_BOTS_STREAM='1')
        folder = root / 'synthetic-save'
        folder.mkdir(mode=0o700)
        p = Table(home, folder, env, model)
        try:
            campaign(p, report)
            assert not model.failures, model.failures
        except Exception as error:
            report.update(status='FAIL', error=type(error).__name__ + ': ' + str(error))
            (root / 'failure.txt').write_text(traceback.format_exc())
            raise
        finally:
            p.restart()
            report['providerFailures'] = model.failures
            save(folder / 'views.json', p.views)
            save(root / 'proof.json', report)
            model.shutdown()
    print(json.dumps(report, ensure_ascii=False))

if __name__ == '__main__':
    main()
