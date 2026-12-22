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
parser.add_argument('--catalog', type=pathlib.Path, help='Canonical UI JSON; required explicitly for isolated project copies')
args = parser.parse_args()
project = pathlib.Path(__file__).resolve().parents[1]
catalog_path = (args.catalog or project.parent / 'locales/canonical/ui.json').resolve()
out = args.receipts.resolve()
out.mkdir(parents=True, exist_ok=True)
summary = {'status': 'running', 'started': time.time(), 'commands': [], 'boundary': 'Native localization module/commandlet proof. No game port, UMG, backend integration, cooked package or human acceptance.'}

def run(label, command, timeout=180, require_success=True):
    log = out / (label + '.stdout.log')
    with log.open('x') as stream:
        result = subprocess.run([str(x) for x in command], cwd=project, stdout=stream, stderr=subprocess.STDOUT, timeout=timeout)
    summary['commands'].append({'label': label, 'exit': result.returncode, 'log': str(log), 'argv': [str(x) for x in command]})
    if require_success and result.returncode:
        raise RuntimeError(f'{label} failed: exit {result.returncode}; see {log}')
    return result.returncode

editor = args.engine / 'Engine/Binaries/Linux/UnrealEditor-Cmd'
def commandlet(label, *parameters, require_success=True):
    return run(label, [editor, project / 'Aetherion.uproject', *parameters, '-NullRHI', '-unattended', '-nop4', '-nosplash', '-nosound', '-abslog=' + str(out / (label + '.engine.log'))], require_success=require_success)

def plural_cases(culture):
    catalog = canonical_catalog
    # Independent fixed CLDR test vectors, not the production form-selection code.
    vectors = [(0, 'many'), (1, 'one'), (2, 'few'), (4, 'few'), (5, 'many'),
               (11, 'many'), (14, 'many'), (21, 'one'), (22, 'few'),
               (25, 'many'), (101, 'one'), (111, 'many'), (1.5, 'other')]
    cases = []
    for key, entry in catalog['entries'].items():
        if not entry.get('pluralArg'):
            continue
        if entry['pluralArg'] != 'Count':
            raise RuntimeError('Unsupported native plural argument: ' + key)
        forms = entry['ru-RU' if culture == 'ru-RU' else 'en-US']
        for count, russian_form in vectors:
            category = russian_form if culture == 'ru-RU' else ('one' if count == 1 else 'other')
            if count == 0 and 'zero' in forms:
                category = 'zero'
            pattern = forms[category]
            names = set(re.findall(r'\{([A-Za-z][A-Za-z0-9_]*)\}', pattern)) - {'Count'}
            if names - {'Total'}:
                raise RuntimeError('No native probe input for arguments: ' + repr(names))
            extra = {name: 4 for name in names}
            values = {'Count': count, **extra}
            def render(match):
                value = str(values[match[1]])
                return value.replace('.', ',') if culture == 'ru-RU' else value
            expected = re.sub(r'\{([A-Za-z][A-Za-z0-9_]*)\}', render, pattern)
            cases.append({'tableId': 'ST_UI_' + entry['table'], 'key': key,
                          'count': count, 'arguments': extra, 'pattern': pattern, 'expected': expected})
    if not cases:
        raise RuntimeError('Canonical UI catalog has no plural cases')
    destination = out / (culture + '.cases.json')
    with destination.open('x') as stream:
        json.dump({'catalogSha256': summary['catalog']['sha256'], 'cases': cases}, stream, ensure_ascii=False, indent=2)
    return destination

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
    catalog_data = catalog_path.read_bytes()
    canonical_catalog = json.loads(catalog_data)
    with (out / 'canonical.snapshot.json').open('xb') as stream:
        stream.write(catalog_data)
    summary['catalog'] = {'path': str(catalog_path), 'sha256': hashlib.sha256(catalog_data).hexdigest()}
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
        commandlet('probe-' + culture, '-run=AetherionLocalizationProbe', '-culture=' + culture, '-Cases=' + str(plural_cases(culture)), '-Receipt=' + str(out / (culture + '.json')))
        if not json.loads((out / (culture + '.json')).read_text(encoding='utf-8-sig'))['pass']:
            raise RuntimeError('Native probe failed: ' + culture)
    leet_cases = plural_cases('LEET')
    commandlet('probe-LEET', '-run=AetherionLocalizationProbe', '-LEET', '-Cases=' + str(leet_cases), '-Receipt=' + str(out / 'LEET.json'))
    leet = json.loads((out / 'LEET.json').read_text(encoding='utf-8-sig'))
    if not leet['pass'] or leet['culture'] != 'LEET':
        raise RuntimeError('Installed engine did not prove -LEET support')
    summary['leet'] = {'flagActivated': True, 'dynamicArgumentsPreserved': all(value in leet['turnBanner'] for value in ['PlayerQA', 'HeroQA', 'DiegeticQA']), 'supportedCounterFormattingPass': all(row['pass'] for row in leet['pluralCases'])}
    if not all(summary['leet'].values()) or not leet['supportedPluralApiPass']:
        raise RuntimeError('Actual LEET failed a supported native UI API check')
    raw_exit = commandlet('probe-LEET-raw', '-run=AetherionLocalizationProbe', '-LEET', '-RawPluralGate', '-Cases=' + str(leet_cases), '-Receipt=' + str(out / 'LEET-raw.json'), require_success=False)
    raw = json.loads((out / 'LEET-raw.json').read_text(encoding='utf-8-sig'))
    if raw_exit not in (0, 1) or raw['pass'] != raw['rawEnginePluralPass'] or raw_exit != (0 if raw['pass'] else 1):
        raise RuntimeError('Raw engine gate produced an unexpected failure or inconsistent receipt')
    summary['rawEnginePlural'] = {'status': 'pass' if raw['pass'] else 'failed', 'exit': raw_exit, 'receipt': str(out / 'LEET-raw.json')}
    summary['limitations'] = [] if raw['pass'] else ['Raw UE LEET plural modifier gate FAILED; see LEET-raw.json. Supported counter APIs use generated complete native-language form entries selected with FCulture::GetPluralForm, and real LEET transforms the selected FText. RU/EN retain ICU format history.']
    summary['supportedApiStatus'] = 'pass'
    summary['status'] = 'pass' if raw['pass'] else 'pass_with_engine_limitation'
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
