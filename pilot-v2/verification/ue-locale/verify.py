"""Reconcile native probe receipts, client text, inputs and compiled language packs."""
import argparse
import hashlib
import json
from pathlib import Path

from prepare import CULTURES, ROOT, load_strings


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(condition, context):
    if not condition:
        raise ValueError(context)


def verify(directory):
    receipts, project = directory / 'receipts', directory / 'Aetherion'
    summary = json.loads((receipts / 'summary.json').read_bytes())
    expected = load_strings()
    require(expected == json.loads((project / 'Pilot2Expected.json').read_bytes()), 'Stale campaign labels')
    require(sha(ROOT / 'ops/pilot-2.0/lan/art/hearth-brass.png') == sha(project / 'HearthBrass.png'), 'Changed plate')
    require('UMG data checked' in summary['boundary'], 'Missing native widget scope')
    require(summary['supportedApiStatus'] == 'pass', 'Supported UI API')
    require(summary['status'] in ('pass', 'pass_with_engine_limitation'), 'Incomplete probe')
    commands = {row['label']: row['exit'] for row in summary['commands']}
    for stage in ['build', 'gather', 'import', 'compile', 'probe-LEET', *('probe-' + c for c in CULTURES)]:
        require(commands.get(stage) == 0, stage)
    hashes = summary['sourceHashes']
    require('Content/Localization/Tables/ST_UI_Pilot2.csv' in hashes, 'Missing table')
    for name, digest in hashes.items():
        path = (project / name).resolve()
        require(project.resolve() in path.parents and sha(path) == digest, name)
    for culture in CULTURES:
        pack = project / 'Content/Localization/Game' / culture / 'Game.locres'
        require(pack.stat().st_size > 0 and sha(pack) == summary['resources'][culture]['sha256'], culture)
        record = json.loads((receipts / (culture + '.json')).read_bytes())
        require('UMG button data' in record['boundary'], 'Missing widget evidence')
        require(record['culture'] == culture and record['failures'] == [] and record['pass'] is True, culture)
        require(record['heldFTextRuntimeSwitch'] is True and record['supportedPluralApiPass'] is True, culture)
        require(record['pilotComparisons'] == 3 * len(expected) and record['pilotBrushStates'] == 4, culture)
        for locale in CULTURES:
            label = expected['Format.TargetAction'][locale].format(
                Action=expected['Code.SACRED_FLAME'][locale], Target='Мира QA', Cost=expected['Code.SACRED_FLAMECost'][locale])
            require(record['pilotButton.' + locale] == label, 'Target and cost')
            require(record['pilotReveal.' + locale] == expected['Label.reveal'][locale], 'UMG handoff caption')
        print(culture, record['pilotComparisons'], 'comparisons, four brush states, UMG label OK', sha(pack))
    print('Native commandlet only. Raw engine plural status:', summary['rawEnginePlural']['status'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', type=Path)
    verify(parser.parse_args().directory)
