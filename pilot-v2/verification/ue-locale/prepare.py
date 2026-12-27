"""Build Pilot 2 String Tables in a new isolated copy of the UE localization probe."""
import argparse
import csv
import json
from pathlib import Path
import re
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
TABLE = 'ST_UI_Pilot2'
NS = 'Aetherion.Pilot2'
CULTURES = {'en-US': 'EN', 'ru-RU': 'RU'}


def load_strings():
    script = """import {words} from './pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
    process.stdout.write(JSON.stringify(words));"""
    raw = subprocess.check_output(['node', '--input-type=module', '-e', script], cwd=ROOT)
    words = json.loads(raw)
    if not words['RU'] or words['EN'].keys() != words['RU'].keys():
        raise ValueError('Pilot 2 language keys differ')
    result = {}
    folded = set()
    for key in sorted(words['EN']):
        # Stable ID disambiguates weapon vs WEAPON even in case-insensitive tooling.
        if not re.fullmatch('[A-Za-z0-9_:-]+', key):
            raise ValueError(key)
        ue = ('Code.' if key[0].isupper() else 'Label.') + key
        values = {culture: words[language][key] for culture, language in CULTURES.items()}
        if ue.casefold() in folded or not all(isinstance(s, str) and s.strip() for s in values.values()):
            raise ValueError('Ambiguous key or empty translation: ' + key)
        folded.add(ue.casefold())
        result[ue] = dict(values, client=key)
    result['Format.TargetAction'] = {
        'en-US': '{Action} · Target: {Target} · {Cost}',
        'ru-RU': '{Action} · Цель: {Target} · {Cost}',
    }
    return result


def replace_once(path, old, new):
    text = path.read_text()
    if text.count(old) != 1:
        raise ValueError('Localization probe source changed: ' + path.name)
    path.write_text(text.replace(old, new))


def prepare(out):
    entries = load_strings()
    project = out / 'Aetherion'
    out.mkdir(parents=True, exist_ok=False)
    for rel in subprocess.check_output(['git', 'ls-files', '-z', '--', 'unreal/'], cwd=ROOT).decode().split('\0'):
        if not rel:
            continue
        target = project / Path(rel).relative_to('unreal')
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / rel, target)
    content = project / 'Content/Localization'
    with (content / 'Tables' / (TABLE + '.csv')).open('x', newline='') as f:
        writer = csv.writer(f, lineterminator='\n')
        writer.writerow(['Key', 'SourceString'])
        writer.writerows([key, entry['en-US']] for key, entry in entries.items())
    ru = content / 'Translations.ru-RU.json'
    translations = json.loads(ru.read_text())
    translations.update({NS + ',' + key: entry['ru-RU'] for key, entry in entries.items()})
    ru.write_text(json.dumps(translations, ensure_ascii=False, indent=2) + '\n')
    (project / 'Pilot2Expected.json').write_text(json.dumps(entries, ensure_ascii=False, indent=2) + '\n')
    module = project / 'Source/AetherionLocalization/Private/AetherionLocalizationModule.cpp'
    anchor = '  LOCTABLE_FROMFILE_GAME("ST_UI_Common"'
    replace_once(module, anchor, '  LOCTABLE_FROMFILE_GAME("ST_UI_Pilot2", "Aetherion.Pilot2", "Localization/Tables/ST_UI_Pilot2.csv");\n' + anchor)
    replace_once(module, '{TEXT("ST_UI_Common"),', '{TEXT("ST_UI_Pilot2"), TEXT("ST_UI_Common"),')
    probe = project / 'Source/AetherionLocalizationEditor/Private/AetherionLocalizationProbeCommandlet.cpp'
    build = probe.parents[1] / 'AetherionLocalizationEditor.Build.cs'
    replace_once(build, '"Json", "AetherionLocalization"', '"Json", "AetherionLocalization", "UMG", "SlateCore"')
    replace_once(probe, '#include "AetherionUiLibrary.h"', '\n'.join([
        '#include "AetherionUiLibrary.h"', '#include "Components/Button.h"',
        '#include "Components/TextBlock.h"', '#include "Engine/Texture2D.h"', '#include "ImageUtils.h"',
    ]))
    shutil.copyfile(ROOT / 'ops/pilot-2.0/lan/art/hearth-brass.png', project / 'HearthBrass.png')
    replace_once(probe, 'formatting and subsystem. No UMG, network,',
                 'formatting, subsystem and UMG button data. No rendering, input, network,')
    replace_once(project / 'Scripts/localize.py', 'No game port, UMG, backend integration,',
                 'UMG data checked. No rendering, input, game port, backend integration,')
    anchor = '  const bool English = Locale->SetLanguage'
    replace_once(probe, anchor, (HERE / 'probe.inl').read_text() + '\n' + anchor)
    print(f'{len(entries)-1} client labels plus one target format in {project}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('new_output', type=Path)
    prepare(parser.parse_args().new_output.resolve())
