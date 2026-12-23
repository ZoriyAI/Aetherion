#!/usr/bin/env python3
"""Verify only accepted Foundry 2024 habitat records against pinned raw YAML.

Usage: python3 scripts/srd-sources/verify-habitats.py /path/to/actors24
The directory may also be a Foundry repository root. Extra YAML is ignored.
Read-only: no downloads, cache repair, database writes or file deletion.
Exit 0: all 328 accepted records verified. Exit 2: any verification failure.
Requires PyYAML; yaml.safe_load is used for the public source files.
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path, PurePosixPath

COMMIT = '359dd386e39993bcdd79b210155a70355ca0fcf5'
REVIEWED_SHA256 = '7fc7e6c825ae5c55b149abd3e344ca40b4fec4d6649e0966b613649a97cbefd0'
REVIEWED = Path(__file__).resolve().parents[2] / 'data/srd-2024/reviewed/habitats.json'
SOURCE_PREFIX = 'https://raw.githubusercontent.com/foundryvtt/dnd5e/' + COMMIT + '/packs/_source/actors24/'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verify(yaml_directory):
    import yaml

    reviewed_bytes = REVIEWED.read_bytes()
    if digest(reviewed_bytes) != REVIEWED_SHA256:
        raise ValueError('HABITAT_REVIEWED_FILE_CHANGED')
    records = json.loads(reviewed_bytes)
    if not isinstance(records, dict) or len(records) != 328:
        raise ValueError('HABITAT_REVIEWED_COUNT_INVALID')
    root = Path(yaml_directory).resolve(strict=True)
    if not root.is_dir():
        raise ValueError('HABITAT_YAML_DIRECTORY_REQUIRED')
    nested = root / 'packs/_source/actors24'
    if nested.is_dir():
        root = nested.resolve(strict=True)
    errors, verified = [], []
    for slug, expected in sorted(records.items()):
        try:
            relative = PurePosixPath(expected['path'])
            if relative.is_absolute() or '..' in relative.parts or not relative.parts or relative.suffix != '.yml':
                raise ValueError('HABITAT_SOURCE_PATH_INVALID')
            if expected['edition'] != '2024' or expected['license'] != 'CC-BY-4.0':
                raise ValueError('HABITAT_REVIEWED_LICENSE_OR_EDITION_INVALID')
            filename = (root / Path(*relative.parts)).resolve(strict=True)
            if not filename.is_relative_to(root) or not filename.is_file():
                raise ValueError('HABITAT_SOURCE_OUTSIDE_DIRECTORY')
            raw = filename.read_bytes()
            if digest(raw) != expected['sha256']:
                raise ValueError('HABITAT_SOURCE_SHA256_MISMATCH')
            actor = yaml.safe_load(raw)
            if not isinstance(actor, dict) or actor.get('type') != 'npc':
                raise ValueError('HABITAT_SOURCE_ACTOR_INVALID')
            system = actor.get('system', {})
            source, details = system.get('source', {}), system.get('details', {})
            if source.get('rules') != '2024' or source.get('license') != 'CC-BY-4.0':
                raise ValueError('HABITAT_SOURCE_LICENSE_OR_EDITION_MISMATCH')
            if actor.get('name') != expected['name']:
                raise ValueError('HABITAT_SOURCE_NAME_MISMATCH')
            cr = details.get('cr')
            if isinstance(cr, bool) or not isinstance(cr, (int, float)) or cr != expected['cr']:
                raise ValueError('HABITAT_SOURCE_CR_MISMATCH')
            habitat = details.get('habitat', {})
            if not expected['habitat'] or habitat.get('value') != expected['habitat'] or habitat.get('custom', '') != '':
                raise ValueError('HABITAT_SOURCE_RAW_VALUE_MISMATCH')
            verified.append(slug)
        except (OSError, ValueError, TypeError, KeyError, AttributeError, yaml.YAMLError) as error:
            errors.append({'slug': slug, 'error': str(error)})
    return {
        'status': 'pass' if not errors else 'failed',
        'sourceCommit': COMMIT, 'sourceUrlPrefix': SOURCE_PREFIX,
        'reviewedSha256': REVIEWED_SHA256, 'acceptedCount': len(records),
        'verifiedCount': len(verified), 'failureCount': len(errors),
        'errors': errors, 'readOnly': True,
        'scope': 'Accepted explicit Foundry 2024 metadata only; not printed SRD habitat facts.',
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('yaml_directory', help='Local actors24 directory or Foundry repository root')
    args = parser.parse_args()
    try:
        result = verify(args.yaml_directory)
    except (ImportError, OSError, ValueError, TypeError) as error:
        result = {'status': 'failed', 'error': str(error), 'readOnly': True}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['status'] == 'pass' else 2


if __name__ == '__main__':
    sys.exit(main())
