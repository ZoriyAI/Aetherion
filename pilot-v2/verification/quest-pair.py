#!/usr/bin/env python3
"""SCRIPTED player/provider real campaign-stream+SQLite QA; retained isolated saves.
Usage: JAVA_HOME=/path/to/jdk python3 -B verification/quest-pair.py DIST NEW_OUTPUT
No live inference, GPU, browser, human-player acceptance or published data.
"""
import copy
import hashlib
import json
import os
import runpy
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

PREMISE = 'Город облачных садов живёт над морем тумана. Двое друзей встречаются у стеклянной оранжереи и сами выбирают свои дела.'
DECLINE = 'Отказываюсь искать пропавший аэрофон. Я не беру это поручение.'
FOLLOW = 'Я, второй герой, принимаю приглашение поискать аэрофон. Первый герой не обязан идти со мной.'
AID = 'Я помогаю Таре разложить рассаду у оранжереи, не отправляясь искать аэрофон.'
RECALL = 'После перерыва я осматриваю свой ряд рассады. Кто принял поиск аэрофона, а кто отказался?'
OFFPATH = 'Я зарисовываю цветную тень на стекле, не связывая это с поиском аэрофона.'
QUESTION = 'Напомни мою помощь Таре у оранжереи.'
SKILL = 'Сравниваю следы росы на стекле с узлом верёвки, ничего не передвигая.'

def require(value, message):
    if not value:
        raise AssertionError(message)

def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        schema = request['response_format']['json_schema']
        context = json.loads(request['messages'][1]['content'])
        role = schema['name']
        self.server.calls.append(role)
        try:
            answer = self.answer(role, context, schema)
            props = schema['schema']['properties']
            answer = {key: answer[key] for key in props}
            for key, value in answer.items():
                require('enum' not in props[key] or value in props[key]['enum'], 'Invalid fixture enum '+key)
            data = json.dumps({'choices':[{'finish_reason':'stop','message':{'content':json.dumps(answer)}}]}).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ': ' + str(error))
            data = b'Isolated quest fixture assertion failed'
            self.send_response(500)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def answer(self, role, ctx, schema):
        if role == 'ARCHITECT':
            return dict(personRole='Садовница', secondRole="", thirdRole="",
                        place='Стеклянная оранжерея', person='Тара', need='Разложить рассаду',
                        opening='Тара сортирует рассаду у стеклянной стены.', central='Поиск пропавшего аэрофона',
                        side='Узнать о цветной тени', secondPerson='', secondNeed='', thirdPerson='', thirdNeed='',
                        pastWitness='OPENING', pastHours='12', pastAccount='Ночью со стекла капала роса.')
        if role == 'ACTIVITY':
            kind = 'AID_OPENING' if ctx['current'] == AID else 'NONE'
            require(kind == 'NONE' or kind in ctx['activities'], 'Missing real aid activity')
            return dict(kind=kind, reply='')
        if role == 'CHECK':
            return dict(skill='PERCEPTION', ability='WIS', dc='13',
                        onSuccess='На стекле виден след росы.', onFailure='Стекло запотело.')
        if role == 'ACCOUNT_REVIEW':
            props = schema['schema']['properties']
            if 'source' in props:
                return dict(source='OTHER')
            return {key: ('QUESTION' if ctx.get('clarification') else 'NEW') if key == 'purpose' else 'OTHER' for key in props}
        require(role == 'GM', 'Unexpected model role '+role)
        line = ctx['current']
        self.server.contexts.append(dict(seat=line['seat'], kind=line['kind'], words=line['words'],
                                         world=ctx.get('world'), continuity=ctx.get('continuity'),
                                         lastDecisions=ctx.get('lastDecisions'), recent=ctx.get('recent')))
        if line['words'] == RECALL:
            continuity = ctx['continuity']
            central = continuity['partyDecisions']['CENTRAL']
            require([x['seat'] for x in central['declined']] == ['p1'], 'p1 refusal missing after restart')
            require([x['seat'] for x in central['accepted']] == ['p2'], 'p2 acceptance missing after restart')
            require(not central['undecided'], 'A decided seat became undecided')
            evidence = json.dumps(continuity, ensure_ascii=False)
            recent = json.dumps(ctx.get('recent'), ensure_ascii=False)
            require(DECLINE in evidence + recent and FOLLOW in evidence + recent, 'Missing attributed old decisions')
            require('central' not in ctx['world'], 'Declined hook reintroduced in p1 world context')
            self.server.recovered = True
            return dict(kind='SCENE', reply='Первый герой отказался от поиска, второй принял его сам.',
                        development='Тара сохранила разложенную рассаду; разные решения героев остаются в силе.')
        if line['words'] == SKILL:
            return dict(kind='RULE', reply='Что различимо на стекле?', development='')
        if line['words'] == QUESTION:
            require('MY_AID_AND_PURCHASES' in ctx['memoryTopics'], 'Missing engine aid recall topic')
            return dict(kind='MY_AID_AND_PURCHASES', reply='', development='')
        if line['words'] == DECLINE:
            return dict(kind='SCENE', reply='Тара принимает отказ первого героя и не требует участия.',
                        development='Поиск аэрофона остаётся добровольным; герой свободен выбрать другое дело.')
        if line['words'] == FOLLOW:
            require(ctx['world']['subject'] == 'Поиск пропавшего аэрофона', 'Wrong personal quest subject')
            return dict(kind='SCENE', reply='Второй герой решает искать аэрофон по собственной воле.',
                        development='Тара показывает второму герою место последней находки, не записывая первого в участники.')
        return dict(kind='SCENE', reply='Цветная тень ложится на свободный лист героя.',
                    development='Зарисовка остаётся отдельным делом; поиск аэрофона не становится обязательным.')

def setup(p, stored, sheet):
    heroes = [dict(seat='p1',character='Лис',basis='FIGHTER',skin=None),
              dict(seat='p2',character='Мэй',basis='FIGHTER',skin=None)]
    p.step('CREATE',starter='p1',heroes=heroes,premise=PREMISE)
    p.step('ACCEPT')
    for seat in ('p1','p2'):
        p.seat(seat)
        p.step('SHEET',**sheet)
    p.seat('p1')
    actors = copy.deepcopy(stored(p.folder)[1]['actors'])
    p.say(DECLINE,'DECLINE','CENTRAL')
    p.seat('p2')
    p.say(FOLLOW,'FOLLOW','CENTRAL')
    state = stored(p.folder)[1]
    require(state['actors'] == actors, 'A narrative quest decision spent resources')
    decisions = [e['hero'] for e in state['base']['story']['history'] if e['hero']['thread'] == 'CENTRAL']
    require([(x['seat'],x['kind']) for x in decisions] == [('p1','DECLINE'),('p2','FOLLOW')], 'Independent decisions not persisted')
    p.seat('p1')
    p.say(AID)
    require(p.view['activity']['kind'] == 'AID','Off-path aid not offered')
    p.step('CANCEL')
    p.say(AID)
    p.step('CONFIRM')
    p.say(OFFPATH)
    skill_retry(p, stored)
    return actors

def skill_retry(p, stored):
    before = stored(p.folder)[1]
    p.say(SKILL)
    require(stored(p.folder)[1]['base']['plan']['dc'] == 13, 'Missing proposed skill check')
    p.step('CANCEL')
    cancelled = stored(p.folder)[1]
    require(cancelled['base']['plan'] is None and cancelled['base']['lastRoll'] is None, 'Cancel left a check/roll')
    require(cancelled['base']['story'] == before['base']['story'], 'Cancelled check entered story')
    require(cancelled['actors'] == before['actors'] and cancelled['minute'] == before['minute'], 'Cancel spent resources/time')
    p.say(SKILL)
    pending = stored(p.folder)[1]
    require(pending['base']['plan']['dc'] == 13, 'Retry did not offer a fresh check')
    command = p.step('ROLL')
    rolled = stored(p.folder)
    result = rolled[1]['base']['lastRoll']
    require(1 <= result['roll'] <= 20 and result['dice'] == [result['roll']], 'Invalid natural d20')
    require(result['total'] == result['roll'] + 3 and result['success'] == (result['total'] >= 13), 'Invalid Perception result')
    calls = list(p.model.calls)
    p.restart()
    p.resume(command)
    require(stored(p.folder) == rolled and p.model.calls == calls, 'Recovery/replay rerolled or recalled provider')
    p.model.skill_result = result

def continue_and_finish(p, stored, database, actors):
    before = stored(p.folder)
    p.restart()
    p.resume()
    p.step('CONTINUE')
    p.say(RECALL)
    require(p.model.recovered, 'No provider-level restart continuity proof')
    p.say(QUESTION,'QUESTION')
    reply = p.view['answer']['reply']
    require('Тара' in reply and 'Лис' in reply and 'рассаду' in reply,'Engine personal aid recall not grounded')
    p.seat('p2')
    p.say(QUESTION,'QUESTION')
    require(AID not in p.view['answer']['reply'] and 'Вашей помощи' in p.view['answer']['reply'], 'p1 personal aid attributed to p2')
    p.say(OFFPATH)
    require(p.view['canFinish'] is True,'Finale unavailable after public action')
    p.step('FINALE',decision='PROPOSE')
    p.step('FINALE',decision='SIGN',words='Мэй запомнит собственный выбор.')
    require(p.view['phase'] == 'HANDOFF' and p.view['seat'] == 'p1','Second player signature skipped p1 consent')
    p.step('REVEAL')
    p.step('FINALE',decision='DECLINE')
    require(p.view.get('finale') is None, 'p1 could not refuse proposed ending')
    p.say(OFFPATH)
    p.step('FINALE',decision='PROPOSE')
    p.step('FINALE',decision='SIGN',words='Лис оставляет сад в порядке.')
    p.step('REVEAL')
    p.step('FINALE',decision='SIGN',words='Мэй завершает вечер по своей воле.')
    require(p.view['finale']['stage'] == 'CLOSED','Unanimous finale did not close')
    final = copy.deepcopy(p.response)
    p.reject('CONTINUE')
    p.reject('SPEAK',line=dict(seat='p2',kind='FREE',thread=None,words=OFFPATH),confirmed=True)
    p.restart()
    p.resume()
    require(p.response == final,'Finale changed after fresh JVM readback')
    rows, state = stored(p.folder)
    require(rows[:len(before[0])] == before[0], 'Restart rewrote prior event history')
    require(len({row[0] for row in rows}) == 1 and len({row[1] for row in rows}) == 2,'Lost game identity/evening sessions')
    require(state['actors'] == actors,'Narrative/aid/ending path spent combat resources')
    with database(p.folder) as db:
        aid = db.execute('SELECT helper_key, recipient_key, words FROM campaign_aid_trail').fetchall()
    require(aid == [('hero:p1','resident:opening',AID)],'Cancelled aid committed or accepted aid duplicated')
    return dict(revisions=len(rows),sessions=2,gameId=rows[0][0],aidTrail=aid,finale=state['finale'],
                engineSqliteIntegrity='PASS',sameGameAcrossRestart=True)

def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__ + ' Assertions must be enabled.')
    home, root = [Path(x).resolve() for x in sys.argv[1:]]
    require((home/'bin/server-app').is_file() and (home/'data/catalog-v2.sqlite').is_file(), 'Invalid unpacked distribution')
    root.mkdir(mode=0o700,exist_ok=False)
    bots = runpy.run_path(str(Path(__file__).with_name('campaign-table-bots.py')))
    report = dict(status='IN_PROGRESS',provider='SCRIPTED',playerController='SCRIPTED',
                  scope='REAL_PACKAGED_JVM_STREAM_SQLITE',distribution=str(home),
                  acceptance='Engine contract only; live model, browser, phone and real players unexecuted',
                  jars={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home/'lib').glob('*.jar'))})
    with HTTPServer(('127.0.0.1',0),Provider) as model:
        model.calls, model.failures, model.contexts, model.recovered = [], [], [], False
        threading.Thread(target=model.serve_forever,daemon=True).start()
        env={k:os.environ[k] for k in ('PATH','JAVA_HOME') if k in os.environ}
        env.update(LANG='C.UTF-8',LC_ALL='C.UTF-8',AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL='isolated-quest-pair-scripted',AETHERION_RECALL='0',TABLE_BOTS_STREAM='1')
        p=model.active=bots['Table'](home,root,env,model)
        p.handoffs=0
        try:
            actors=setup(p,bots['stored'],bots['SHEET'])
            report.update(continue_and_finish(p,bots['stored'],bots['shared']['database'],actors))
            require(not model.failures, str(model.failures))
            report.update(status='PASS',independentQuestDecisions=True,offPathAid=True,
                          restartContextChecked=True,personalAidNotReassigned=True,
                          playerCanDeclineEnding=True,unanimousFinale=True,
                          cancelledSkillRetriedAndRestored=True,skillRoll=model.skill_result)
        except Exception as error:
            report.update(status='FAILED',error=type(error).__name__+': '+str(error),traceback=traceback.format_exc())
        finally:
            p.restart()
            model.shutdown()
            report.update(processes=getattr(p,'process_count',0),modelCalls=model.calls,providerFailures=model.failures)
            write(root/'proof.json',report)
            write(root/'views.json',p.views)
            write(root/'provider-context-evidence.json',model.contexts)
    print(json.dumps({k:v for k,v in report.items() if k not in ('jars','traceback')},ensure_ascii=False))
    raise SystemExit(0 if report['status']=='PASS' else 1)

if __name__ == '__main__':
    main()
