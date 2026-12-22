#!/usr/bin/env python3
"""Run real UE localization commandlets; retain every run and native receipt."""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess
import time

parser = argparse.ArgumentParser()
parser.add_argument('--engine', type=pathlib.Path, required=True)
parser.add_argument('--receipts', type=pathlib.Path, required=True)
parser.add_argument('--build', action='store_true')
args = parser.parse_args()
project = pathlib.Path(__file__).resolve().parents[1]
out = args.receipts.resolve()
out.mkdir(parents=True, exist_ok=True)
summary = {'status': 'running', 'started': time.time(), 'commands': [], 'boundary': 'Native localization module/commandlet proof. No game port, UMG, backend integration, cooked package or human acceptance.'}

def run(label, command, timeout=180):
    log = out / (label + '.stdout.log')
    with log.open('x') as stream:
        result = subprocess.run([str(x) for x in command], cwd=project, stdout=stream, stderr=subprocess.STDOUT, timeout=timeout)
    summary['commands'].append({'label': label, 'exit': result.returncode, 'log': str(log), 'argv': [str(x) for x in command]})
    if result.returncode:
        raise RuntimeError(f'{label} failed: exit {result.returncode}; see {log}')

editor = args.engine / 'Engine/Binaries/Linux/UnrealEditor-Cmd'
def commandlet(label, *parameters):
    run(label, [editor, project / 'Aetherion.uproject', *parameters, '-NullRHI', '-unattended', '-nop4', '-nosplash', '-nosound', '-abslog=' + str(out / (label + '.engine.log'))])

def translated_po(culture):
    path = project / 'Content/Localization/Game' / culture / 'Game.po'
    translations = json.loads((project / 'Content/Localization/Translations.ru-RU.json').read_text())
    text = path.read_text(encoding='utf-8-sig')
    def replace(block):
        values = {}
        field = None
        for line in block.splitlines():
            match = re.match(r'^(msgctxt|msgid|msgstr) (".*")$', line)
            if match:
                field = match[1]; values[field] = json.loads(match[2])
            elif line.startswith('"') and field:
                values[field] += json.loads(line)
        if not values.get('msgid'):
            return block
        context, source = values.get('msgctxt', ''), values['msgid']
        if culture == 'ru-RU' and context not in translations:
            raise RuntimeError('Missing reviewed Russian translation: ' + context)
        translated = translations[context] if culture == 'ru-RU' else source
        comments = '\n'.join(line for line in block.splitlines() if line.startswith('#'))
        return comments + '\nmsgctxt ' + json.dumps(context, ensure_ascii=False) + '\nmsgid ' + json.dumps(source, ensure_ascii=False) + '\nmsgstr ' + json.dumps(translated, ensure_ascii=False)
    path.write_text('\n\n'.join(replace(block) for block in re.split(r'\r?\n\s*\r?\n', text)) + '\n')

try:
    summary['engine'] = json.loads((args.engine / 'Engine/Build/Build.version').read_text())
    if args.build:
        run('build', [args.engine / 'Engine/Build/BatchFiles/Linux/Build.sh', 'AetherionEditor', 'Linux', 'Development', '-Project=' + str(project / 'Aetherion.uproject'), '-NoEngineChanges', '-NoHotReloadFromIDE', '-MaxParallelActions=3'], timeout=420)
    commandlet('gather', '-run=GatherText', '-config=' + str(project / 'Config/Localization/Game_Gather.ini'))
    for culture in ['en-US', 'ru-RU']:
        translated_po(culture)
    for phase in ['Import', 'Compile']:
        commandlet(phase.lower(), '-run=GatherText', '-config=' + str(project / ('Config/Localization/Game_' + phase + '.ini')))
    summary['resources'] = {}
    for culture in ['en-US', 'ru-RU']:
        resource = project / 'Content/Localization/Game' / culture / 'Game.locres'
        data = resource.read_bytes()
        if len(data) < 20:
            raise RuntimeError('Empty localization resource: ' + str(resource))
        summary['resources'][culture] = {'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'header': data[:16].hex()}
        commandlet('probe-' + culture, '-run=AetherionLocalizationProbe', '-culture=' + culture, '-Receipt=' + str(out / (culture + '.json')))
        if not json.loads((out / (culture + '.json')).read_text(encoding='utf-8-sig'))['pass']:
            raise RuntimeError('Native probe failed: ' + culture)
    commandlet('probe-LEET', '-run=AetherionLocalizationProbe', '-LEET', '-Receipt=' + str(out / 'LEET.json'))
    leet = json.loads((out / 'LEET.json').read_text(encoding='utf-8-sig'))
    if not leet['pass'] or leet['culture'] != 'LEET':
        raise RuntimeError('Installed engine did not prove -LEET support')
    summary['leet'] = {'flagActivated': True, 'dynamicArgumentsPreserved': all(value in leet['turnBanner'] for value in ['PlayerQA', 'HeroQA', 'DiegeticQA']), 'pluralModifierPreserved': all('|' not in value for value in leet['spellSlots'])}
    summary['limitations'] = [] if summary['leet']['pluralModifierPreserved'] else ['Installed UE -LEET also leetifies the plural modifier name; pseudo plural output retains literal modifier syntax. Normal ru-RU/en-US plural checks passed separately.']
    summary['status'] = 'pass'
except Exception as error:
    summary['status'] = 'failed'
    summary['failure'] = str(error)
    raise
finally:
    summary['finished'] = time.time()
    inputs = [path for directory in ['Source', 'Config', 'Content/Localization/Tables', 'Scripts'] for path in sorted((project / directory).rglob('*')) if path.is_file() and '__pycache__' not in path.parts]
    inputs += [project / 'Aetherion.uproject', project / 'architecture.cue', project / 'Content/Localization/Translations.ru-RU.json']
    summary['sourceHashes'] = {str(path.relative_to(project)): hashlib.sha256(path.read_bytes()).hexdigest() for path in inputs}
    (out / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({'status': summary['status'], 'receipts': str(out), 'failure': summary.get('failure')}, ensure_ascii=False))
