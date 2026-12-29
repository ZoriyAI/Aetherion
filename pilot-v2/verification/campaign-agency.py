#!/usr/bin/env python3
"""Three-branch agency protocol proof: JAVA_HOME=<Java21> python3 -B campaign-agency.py DIST NEW_OUTPUT.
Two SCRIPTED players/provider, real packaged JVM/SQLite. One original world and
WAL-safe copies of one checkpoint; no live service, existing save or Gradle.
Retains evidence; does not measure live GM quality, browser or human acceptance.
"""
import hashlib
import json
import os
import runpy
import sqlite3
import subprocess
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

bots = runpy.run_path(str(Path(__file__).with_name('campaign-table-bots.py')))
Table, stored, database = bots['Table'], bots['stored'], bots['shared']['database']
PREMISE = ('Оригинальный мир: поселение в висячих керамических чашах над облаками. '
           'Жители выращивают туман и делят капли между садами; герои сами выбирают, кому и как помогать.')
CHOICES = {
    'help': dict(kind='FOLLOW', words='Помогаю Севе сравнить мерки тумана без обещания награды.',
                 goal='Я хочу сделать распределение тумана понятным всем садовникам.',
                 reply='Сева кладёт рядом две пустые мерки и предлагает сравнить их деления.',
                 development='У стола для сравнения освобождено место; соглашение касается только проверки мерок.'),
    'refuse': dict(kind='DECLINE', words='Отказываюсь проверять мерки; искать другую цель не запрещено.',
                   goal='Я хочу изучить звучание подвесных чаш, не проверяя мерки тумана.',
                   reply='Сева принимает отказ и остаётся со своими мерками, не поручая героям другое такое же дело.',
                   development='Герои свободны уйти от стола; проверка мерок ими не выполнена.'),
    'third': dict(kind='FREE', words='Прошу Севу и садовников по очереди простучать края своих чаш, чтобы сравнить их звучание.',
                  goal='Я хочу вместе с жителями составить карту звучания чаш, не беря на себя проверку мерок тумана.',
                  reply='Сева отодвигает мерки; садовники собираются послушать, как звенят пустые чаши.',
                  development='У перил начинается сравнение звона чаш; мерки тумана остаются нетронутыми.'),
}
SECOND_GOAL = 'Я хочу собрать рисунки облаков для своей карты, не обещая выполнить чужую цель.'
FOLLOWUP = 'Осматриваюсь рядом и продолжаю по своему замыслу.'


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def scene(reply, development):
    return dict(kind='SCENE', reply=reply, development=development)


def choice_line(choice):
    return dict(seat='p1', kind=choice['kind'], thread=None if choice['kind'] == 'FREE' else 'CENTRAL', words=choice['words'])


def choice_decisions(choice):
    return {} if choice['kind'] == 'FREE' else {'p1': {'CENTRAL': choice['kind']}}


def branch_context(context):
    decisions = context['lastDecisions']
    records = list(context['recent']) + [dict(hero=row['intention'], gm=row['outcome'])
                                       for row in context['continuity']['evidence'] if 'outcome' in row]
    matches = [(name, row) for name, row in CHOICES.items() if decisions == choice_decisions(row)
               and any(record['hero'] == choice_line(row) and record['gm'] == scene(row['reply'], row['development'])
                       for record in records)]
    assert len(matches) == 1, 'MISSING_OR_CHANGED_P1_DECISION'
    name, choice = matches[0]
    intentions = {row['seat']: row['words'] for row in context['playerIntentions']}
    assert intentions.get('p1') == choice['goal'], 'MISSING_OR_MISATTRIBUTED_P1_INTENTION'
    assert intentions.get('p2') == SECOND_GOAL, 'MISSING_OR_MISATTRIBUTED_P2_INTENTION'
    expected = choice_line(choice)
    assert any(row['hero'] == expected and row['gm'] == scene(choice['reply'], choice['development'])
               for row in records), 'MISSING_BRANCH_OUTCOME_IN_ACCESSIBLE_HISTORY'
    assert context['group']['premise'] == PREMISE, 'WORLD_PREMISE_LOST'
    return name, choice


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def answer(self, role, context):
        if role == 'ARCHITECT':
            assert context['premise'] == PREMISE
            return dict(personRole='Смотритель паровых садов', secondRole="", thirdRole="",
                        place='Галерея паровых садов', person='Сева', need='Сравнить мерки тумана',
                        opening='Керамические чаши тихо звенят над облаками.', central='Сравнить мерки тумана',
                        side='Осмотреть подвесы садов', secondPerson='', secondNeed='', thirdPerson='', thirdNeed='',
                        pastWitness='OPENING', pastHours='12', pastAccount='Сева поставил пустые мерки на стол.')
        if role == 'ACTIVITY':
            actions = [row['words'] for row in CHOICES.values() if row['kind'] == 'FREE']
            assert context['current'] in actions + [row['goal'] for row in CHOICES.values()] + [SECOND_GOAL, FOLLOWUP]
            return dict(kind='NONE', reply='')
        assert role == 'GM', 'UNEXPECTED_MODEL_ROLE: ' + role
        line = context['current']
        for choice in CHOICES.values():
            if line['words'] == choice['words']:
                assert line == choice_line(choice)
                if choice['kind'] == 'FREE':
                    assert context['lastDecisions'] == {}, 'UNREQUESTED_DECISION_BEFORE_FIRST_CHOICE'
                return scene(choice['reply'], choice['development'])
            if line['words'] == choice['goal']:
                assert line['seat'] == 'p1' and line['kind'] == 'FREE'
                assert context['lastDecisions'] == choice_decisions(choice), 'UNREQUESTED_THREAD_DECISION'
                return scene('Сева слышит выбранный героем замысел.', 'Личная цель героя записана как намерение, а не результат.')
        if line['words'] == SECOND_GOAL:
            assert line['seat'] == 'p2' and line['kind'] == 'FREE'
            assert len(context['playerIntentions']) == 1 and context['playerIntentions'][0]['seat'] == 'p1'
            first = context['playerIntentions'][0]['words']
            choice = next(row for row in CHOICES.values() if row['goal'] == first)
            assert context['lastDecisions'] == choice_decisions(choice), 'P1_CHOICE_ASSIGNED_TO_P2'
            return scene('Второй путник выбирает собственную задачу.', 'Рисунки облаков ещё предстоит собрать; согласия на чужую цель нет.')
        assert line == dict(seat='p2', kind='FREE', thread=None, words=FOLLOWUP)
        name, choice = branch_context(context)
        self.server.observations.append(dict(branch=name, intentions=context['playerIntentions'],
                                             decisions=context['lastDecisions'], historySize=context['continuity']['publicHistorySize']))
        return scene(choice['reply'], choice['development'])

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            schema = request['response_format']['json_schema']
            context = json.loads(request['messages'][1]['content'])
            role = schema['name']
            self.server.calls.append(role)
            answer = self.answer(role, context)
            props = schema['schema']['properties']
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema['schema']['required'])
            assert all('enum' not in props[key] or value in props[key]['enum'] for key, value in answer.items())
            body = json.dumps(dict(choices=[dict(finish_reason='stop', message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ': ' + str(error))
            body = b'Scripted agency provider rejected missing or inconsistent context'
            self.send_response(500)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def logical_hash(folder):
    with database(folder) as db:
        return hashlib.sha256('\n'.join(db.iterdump()).encode()).hexdigest()


def clone(seed, target):
    target.mkdir(mode=0o700, exist_ok=False)
    with database(seed) as source, sqlite3.connect(target / 'campaign.sqlite') as destination:
        source.backup(destination)
    assert logical_hash(target) == logical_hash(seed), 'CHECKPOINT_COPY_DIFFERS'
    assert stored(target) == stored(seed)


def database_bytes(folder):
    return {path.name: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(folder.glob('campaign.sqlite*')) if path.is_file()}


def timeline_cli(p, selector, label, object_key=None, succeeds=True):
    command = [str(p.home / 'bin/server-app'), '--campaign-timeline', str(p.folder / 'campaign.sqlite'), str(selector)]
    if object_key is not None:
        command.append(object_key)
    result = subprocess.run(command, cwd=p.home, env=p.env, capture_output=True, timeout=50)
    (p.folder / ('timeline-' + label + '.stdout.json')).write_bytes(result.stdout)
    (p.folder / ('timeline-' + label + '.stderr.txt')).write_bytes(result.stderr)
    write(p.folder / ('timeline-' + label + '.process.json'), dict(command=command, returncode=result.returncode))
    if not succeeds:
        assert result.returncode != 0 and not result.stdout, 'MISSING_REVISION_WAS_NOT_REJECTED'
        return None
    assert result.returncode == 0, 'TIMELINE_CLI_FAILED: ' + result.stderr.decode(errors='replace')
    return json.loads(result.stdout)


def verify_timeline(p, name):
    rows, state = stored(p.folder)
    digest, calls = logical_hash(p.folder), list(p.model.calls)
    with database(p.folder) as db:
        hero_revisions = {row[0] for row in db.execute(
            "SELECT revision FROM campaign_object_trail WHERE object_key = ? ORDER BY revision", ('hero:p1',))}
    db.close()
    physical = database_bytes(p.folder)
    write(p.folder / 'timeline-database-before.json', physical)
    head_revision, game_id = rows[-1][2], rows[0][0]
    reports = dict(head=timeline_cli(p, 'head', 'head'),
                   through8=timeline_cli(p, 8, 'through8'),
                   hero=timeline_cli(p, 'head', 'hero-p1', 'hero:p1'))
    timeline_cli(p, head_revision + 1, 'missing-revision', succeeds=False)
    physical_after = database_bytes(p.folder)
    write(p.folder / 'timeline-database-after.json', physical_after)
    expected_sessions = {row[1] for row in rows}
    assert len(expected_sessions) == 2, 'EXPECTED_TWO_STORED_SESSIONS'
    for label, report in reports.items():
        through, key = (8 if label == 'through8' else head_revision), ('hero:p1' if label == 'hero' else None)
        expected = [row for row in rows if row[2] <= through]
        if key:
            expected = [row for row in expected if row[2] in hero_revisions]
        assert report['schema'] == 'campaign-timeline/v1' and report['scope'] == 'LOCAL_OPERATOR'
        assert report['gameId'] == game_id and report['through'] == through and report['verifiedThrough'] == head_revision
        assert report['objectKey'] == key
        assert [(stamp['revision'], stamp['sessionId']) for stamp in report['stamps']] == [(row[2], row[1]) for row in expected]
        assert all(stamp['createdAt'] for stamp in report['stamps'])
        assert [(frame['revision'], frame['operation'], frame['seat'], frame['verb'], frame['worldMinute'])
                for frame in report['frames']] == [(row[2], row[3], row[4], row[5], row[6]) for row in expected]
    assert {stamp['sessionId'] for stamp in reports['head']['stamps']} == expected_sessions
    assert reports['through8']['frames'] == reports['head']['frames'][:8], 'TIMELINE_TRUNCATION_DIFFERS'
    assert len(reports['through8']['frames']) == 8 < len(reports['head']['frames'])
    assert all(not frame['publicEvents'] for frame in reports['through8']['frames']), 'EARLIER_TIMELINE_LEAKS_FUTURE'
    public = [entry for frame in reports['head']['frames'] for entry in frame['publicEvents']]
    assert [(entry['position'], entry['reply'], entry['development']) for entry in public] == [
        (index + 1, entry['gm']['reply'], entry['gm']['development']) for index, entry in enumerate(state['base']['story']['history'])]
    changes = [obj for frame in reports['head']['frames'] for obj in frame['objects']]
    if CHOICES[name]['kind'] == 'FREE':
        assert all(entry['threadDecision'] is None for entry in public), 'FREE_BECAME_A_THREAD_DECISION'
        assert not any(obj['kind'] == 'THREAD' and obj['change'] == 'modified' for obj in changes), 'FREE_CHANGED_THREAD'
    else:
        assert public[0]['threadDecision'] == dict(seat='p1', thread='CENTRAL', decision=CHOICES[name]['kind'])
        assert any(obj['key'] == 'thread:CENTRAL' and any(field['path'] == ['decisions', 'p1']
                   and field['after'] == CHOICES[name]['kind'] for field in obj['fields']) for obj in changes)
    hero = reports['hero']['frames']
    assert hero and all(not frame['publicEvents'] and all(obj['key'] == 'hero:p1' for obj in frame['objects']) for frame in hero)
    assert any(obj['change'] == 'modified' and obj['previousRevision'] == 2 and obj['originRevision'] == 2
               and obj['fields'] for frame in hero for obj in frame['objects']), 'HERO_CHANGES_MISSING'
    text = json.dumps(reports, ensure_ascii=False)
    assert all(choice['words'] not in text and choice['goal'] not in text for choice in CHOICES.values())
    assert SECOND_GOAL not in text and FOLLOWUP not in text and 'Сева поставил пустые мерки на стол.' not in text
    assert stored(p.folder) == (rows, state) and logical_hash(p.folder) == digest, 'TIMELINE_MUTATED_DATABASE'
    # SHM is a transient WAL cache/coordination area with reader marks, not stored game content.
    # https://www.sqlite.org/walformat.html : require exact database/WAL bytes and retain SHM evidence separately.
    durable = {key: value for key, value in physical.items() if not key.endswith('-shm')}
    durable_after = {key: value for key, value in physical_after.items() if not key.endswith('-shm')}
    assert durable_after == durable, 'TIMELINE_CHANGED_DATABASE_OR_WAL_BYTES'
    assert p.model.calls == calls, 'TIMELINE_CALLED_MODEL'
    return dict(status='PASS', head=head_revision, through=8, sessions=sorted(expected_sessions),
                gameId=game_id, commands=4, publicEvents=len(public), heroFrames=len(hero),
                logicalSha256=digest, databaseFilesSha256=durable, missingRevisionRejected=True,
                databaseUnchanged=True, databaseAndWalBytesUnchanged=True, modelCallsAdded=0,
                sharedMemoryHashChanged=physical.get('campaign.sqlite-shm') != physical_after.get('campaign.sqlite-shm'),
                sharedMemoryBoundary='Transient SQLite WAL cache/read marks; before and after hashes retained separately')


def new_table(home, folder, env, model):
    table = Table(home, folder, env, model)
    table.handoffs = 0
    return table


def seed_table(p):
    p.step('CREATE', starter='p1', heroes=[dict(seat='p1', character='Садовник следов', basis='FIGHTER', skin=None),
                                       dict(seat='p2', character='Картограф облаков', basis='FIGHTER', skin=None)], premise=PREMISE)
    p.step('ACCEPT')
    for seat in ('p1', 'p2'):
        p.seat(seat)
        p.step('SHEET', **bots['SHEET'])
    p.seat('p1')
    p.resume()
    assert not stored(p.folder)[1]['base']['story']['history']
    p.restart()


def exercise(p, name, seed_rows):
    choice = CHOICES[name]
    checkpoint_hash, initial_calls = logical_hash(p.folder), len(p.model.calls)
    p.response = p.call({})
    assert stored(p.folder)[0] == seed_rows
    command = p.say(choice['words'], choice['kind'], choice_line(choice)['thread'])
    assert p.view['answer'] == scene(choice['reply'], choice['development'])
    p.resume(command)
    p.say(choice['goal'])
    p.seat('p2')
    p.say(SECOND_GOAL)
    assert p.view['decisions'] == choice_decisions(choice)
    before, state = stored(p.folder)
    assert [entry['hero']['words'] for entry in state['base']['story']['history']] == [choice['words'], choice['goal'], SECOND_GOAL]
    # Reopening reads the same revision with no narrative request or player recap.
    expected, calls, digest = p.response, list(p.model.calls), logical_hash(p.folder)
    p.restart()
    p.resume()
    assert p.response == expected and p.model.calls == calls and logical_hash(p.folder) == digest
    assert p.view['recent'] == state['base']['story']['history'], 'PLAYER_HISTORY_MISSING'
    continued = p.step('CONTINUE')
    p.resume(continued)
    assert p.view['decisions'] == choice_decisions(choice), 'RESTART_CHANGED_THREAD_DECISIONS'
    reply = p.say(FOLLOWUP)
    assert p.view['answer'] == scene(choice['reply'], choice['development'])
    p.resume(reply)
    after, final = stored(p.folder)
    assert after[:len(seed_rows)] == seed_rows and after[:len(before)] == before
    assert [row[5] for row in after[len(seed_rows):]] == ['SPEAK', 'SPEAK', 'PASS', 'REVEAL', 'SPEAK', 'CONTINUE', 'SPEAK']
    assert len({row[0] for row in after}) == 1 and len({row[1] for row in after}) == 2
    assert final['actors'] == state['actors'] and final['minute'] == state['minute']
    assert final['base']['story']['history'][:-1] == state['base']['story']['history']
    assert p.view['decisions'] == choice_decisions(choice), 'FOLLOWUP_FORCED_THREAD_DECISION'
    assert not (final.get('growth') or {}).get('gains') and final.get('finale') is None, 'UNREQUESTED_AWARD_OR_ENDING'
    if choice['kind'] == 'FREE':
        assert all(entry['hero']['kind'] == 'FREE' and entry['hero']['thread'] is None
                   for entry in final['base']['story']['history']), 'THIRD_OPTION_REWRITTEN_AS_FOLLOW_OR_DECLINE'
    expected, calls, digest = p.response, list(p.model.calls), logical_hash(p.folder)
    p.restart()
    p.resume(reply)
    assert p.response == expected and p.model.calls == calls and logical_hash(p.folder) == digest
    write(p.folder / 'views.json', p.views)
    return dict(status='PASS', gameId=after[0][0], revision=p.view['revision'], sessions=2,
                finalResponse=p.response, history=final['base']['story']['history'], logicalSha256=digest,
                checkpointSha256=checkpoint_hash, modelCalls=p.model.calls[initial_calls:],
                sameRevisionRestart=True, noRetelling=True, handoffs=p.handoffs, streamProcesses=p.process_count)


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, root = (Path(value).resolve() for value in sys.argv[1:])
    worktree = Path(__file__).resolve().parents[2]
    assert root != worktree and worktree not in root.parents, 'Evidence must be outside the source worktree'
    assert (home / 'bin/server-app').is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status='IN_PROGRESS', provider='SCRIPTED', playerController='SCRIPTED', seats=2,
                  branchEffects='FOLLOW/DECLINE/independent FREE and distinct narrative consequences; no physical aid, rewards or resource changes asserted',
                  distribution=str(home), branches={}, limitation='Protocol/persistence evidence only; no live AI, browser, physical phone or human acceptance',
                  jars={jar.name: hashlib.sha256(jar.read_bytes()).hexdigest() for jar in sorted((home / 'lib').glob('*.jar'))})
    write(root / 'proof.json', report)
    with HTTPServer(('127.0.0.1', 0), Provider) as model:
        model.calls, model.failures, model.observations = [], [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ('PATH', 'JAVA_HOME') if key in os.environ}
        env.update(LANG='C.UTF-8', LC_ALL='C.UTF-8', AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL='scripted-agency', AETHERION_RECALL='0', TABLE_BOTS_STREAM='1')
        seed = root / 'checkpoint'
        seed.mkdir(mode=0o700)
        current = new_table(home, seed, env, model)
        try:
            seed_table(current)
            seed_rows, seed_state = stored(seed)
            report['checkpoint'] = dict(logicalSha256=logical_hash(seed), revision=seed_rows[-1][2], gameId=seed_rows[0][0])
            for name in CHOICES:
                folder = root / name
                clone(seed, folder)
                current = new_table(home, folder, env, model)
                report['branches'][name] = exercise(current, name, seed_rows)
                current.restart()
                report['branches'][name]['timeline'] = verify_timeline(current, name)
                assert logical_hash(seed) == report['checkpoint']['logicalSha256'] and stored(seed)[1] == seed_state
            branches = list(report['branches'].values())
            assert len(branches) == 3 and all(branch['gameId'] == report['checkpoint']['gameId'] for branch in branches)
            assert len({json.dumps(branch['finalResponse']['view']['answer'], sort_keys=True) for branch in branches}) == 3
            assert len({branch['history'][-1]['gm']['development'] for branch in branches}) == 3
            assert [entry['branch'] for entry in model.observations] == list(CHOICES)
            assert not model.failures, model.failures
            report['status'] = 'PASS'
        except Exception as error:
            report.update(status='FAIL', error=type(error).__name__ + ': ' + str(error))
            (root / 'failure.txt').write_text(traceback.format_exc())
            raise
        finally:
            current.restart()
            report.update(modelCalls=model.calls, providerFailures=model.failures, contextObservations=model.observations)
            write(root / 'proof.json', report)
            model.shutdown()
    print(json.dumps(dict(status=report['status'], proof=str(root / 'proof.json'), branches=list(report['branches'])), ensure_ascii=False))


if __name__ == '__main__':
    main()
