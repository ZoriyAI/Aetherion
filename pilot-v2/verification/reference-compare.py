#!/usr/bin/env python3
"""Operator-only fixed public fact comparison, never a rules import.

AETHERION_KNOWLEDGE_CONFIG=/absolute/profile.json python3 -B verification/reference-compare.py --network
No profile or no --network means zero requests. Profile has exactly schemaVersion:1
and boolean gm, architect, operatorMcp, dnd5eApi, open5e. Only the last two enable
providers here. Output is JSON; redirect stdout to an operator-owned evidence file.
Exit 0 disabled; 1 observed sample only; 2 incomplete/rejected/mismatching evidence.
"""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import stat
import sys
import urllib.error
import urllib.request

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
_spec = importlib.util.spec_from_file_location('reference_probe', HERE / 'reference-probe.py')
probe = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(probe)
FIELDS = ('gm', 'architect', 'operatorMcp', 'dnd5eApi', 'open5e')
URLS = {
 'dnd-wolf': 'https://www.dnd5eapi.co/api/2024/monsters/wolf',
 'dnd-dagger': 'https://www.dnd5eapi.co/api/2024/equipment/dagger',
 'dnd-edition': 'https://docs.dnd5eapi.co/2024/introduction',
 'dnd-license': 'https://docs.dnd5eapi.co/2024/faq',
 'open-document': 'https://api.open5e.com/v2/documents/srd-2024/',
 'open-wolf': 'https://api.open5e.com/v2/creatures/?document__key__in=srd-2024&name__iexact=Wolf&limit=2',
 'open-dagger': 'https://api.open5e.com/v2/weapons/?document__key__in=srd-2024&name__iexact=Dagger&limit=2',
}


def strict_object(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise probe.Reject('duplicate_json_key')
        result[k] = v
    return result


def profile(environ=None):
    env = os.environ if environ is None else environ
    value = env.get('AETHERION_KNOWLEDGE_CONFIG')
    if value is None:
        return dict.fromkeys(FIELDS, False)
    path = Path(value)
    if not path.is_absolute() or any(p.is_symlink() for p in (path, *path.parents)):
        raise probe.Reject('profile_requires_absolute_non_symlink_file')
    with path.open('rb') as handle:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > 4096:
            raise probe.Reject('invalid_profile_file')
        data = json.loads(handle.read(4097), object_pairs_hook=strict_object)
    version = data.get('schemaVersion') if isinstance(data, dict) else None
    if type(version) is not int or version not in (1, 2):
        raise probe.Reject('invalid_profile_schema_version')
    required = set(FIELDS)
    if version == 2:
        if 'architectIdeas' in data:
            required.add('architectIdeas')
        required.update(('gmTools', 'architectTools', 'rulesMcp', 'catalogMcp'))
    if set(data) != {'schemaVersion', *required}:
        raise probe.Reject('invalid_profile_fields')
    if any(type(data[k]) is not bool for k in required):
        raise probe.Reject('profile_flags_require_booleans')
    return {k: data[k] for k in FIELDS}


def catalog():
    path = ROOT / 'data/catalog-v2.sqlite'
    before = hashlib.sha256(path.read_bytes()).hexdigest()
    expected = json.loads((ROOT / 'data/verified.json').read_text())['sha256']
    if before != expected:
        raise probe.Reject('catalog_sha256_mismatch')
    with closing(sqlite3.connect(path.as_uri() + '?mode=ro&immutable=1', uri=True)) as db:
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA query_only=ON')
        rows = {}
        for key, table in [('monster:wolf', 'mech_monsters'), ('weapon:dagger', 'mech_equipment')]:
            row = db.execute('SELECT e.*,m.* FROM catalog_entities e JOIN ' + table +
                             ' m USING(entity_id) WHERE e.entity_id=? AND e.admission=?',
                             (key, 'accepted')).fetchone()
            if row is None:
                raise probe.Reject('catalog_sample_missing')
            rows[key] = dict(row)
    if hashlib.sha256(path.read_bytes()).hexdigest() != before:
        raise probe.Reject('catalog_changed_during_read')
    return rows, {'sha256': before, 'pinned_sha256': expected, 'unchanged': True,
                  'read_only': True, 'sample_entities': list(rows)}


def scalar(value):
    if isinstance(value, str):
        return value.lower() if re.fullmatch(r'[A-Za-z0-9 ._+/-]{1,80}', value) else None
    return value if type(value) in (int, float) and math.isfinite(value) else None


def feet(value):
    if type(value) in (int, float):
        return value
    match = re.fullmatch(r'(\d+) ft\.', value or '') if isinstance(value, str) else None
    return int(match[1]) if match else None


def facts(kind, data):
    if not isinstance(data, dict):
        raise probe.Reject('invalid_json_object')
    wolf = kind.endswith('wolf')
    name = 'Wolf' if wolf else 'Dagger'
    if kind.startswith('open-'):
        rows = data.get('results')
        if not isinstance(rows, list) or len(rows) != 1 or data.get('count') != 1:
            raise probe.Reject('ambiguous_or_missing_sample')
        data = rows[0]
        if not isinstance(data, dict) or not isinstance(data.get('document'), dict):
            raise probe.Reject('missing_row_document')
        source = probe.document(data['document'])
    else:
        if data.get('index') != name.lower() or data.get('url') != '/api/2024/' + ('monsters/' if wolf else 'equipment/') + name.lower():
            raise probe.Reject('unexpected_resource_identity')
        source = {'namespace': '/api/2024/', 'declared_srd': None,
                  'source_confirmation': 'PROVIDER_NAMESPACE_ONLY'}
    if data.get('name') != name:
        raise probe.Reject('unexpected_sample_identity')
    if kind.startswith('dnd-'):
        if wolf:
            armor = data.get('armor_class')
            ac = armor[0].get('value') if isinstance(armor, list) and len(armor) == 1 and isinstance(armor[0], dict) else None
            f = dict(cr=data.get('challenge_rating'), ac=ac, hp=data.get('hit_points'),
                     walk_ft=feet(data.get('speed', {}).get('walk')), xp=data.get('xp'),
                     size=scalar(data.get('size')), creature_type=scalar(data.get('type')))
        else:
            damage, mastery = data.get('damage', {}), data.get('mastery', {})
            cost, throw = data.get('cost', {}), data.get('throw_range', {})
            unit = {'cp': 1, 'sp': 10, 'ep': 50, 'gp': 100, 'pp': 1000}.get(cost.get('unit'))
            amount = cost.get('quantity')
            f = dict(weight_lb=data.get('weight'), damage_dice=scalar(damage.get('damage_dice')),
                     damage_type=scalar(damage.get('damage_type', {}).get('index')),
                     mastery=scalar(mastery.get('index')), range_normal_ft=throw.get('normal'),
                     range_long_ft=throw.get('long'),
                     base_cost_cp=amount * unit if type(amount) in (int, float) and unit else None)
    else:
        # Only explicit common scalar fields; absent or changed provider shapes stay unknown.
        if wolf:
            speed = data.get('speed', {})
            f = dict(cr=data.get('challenge_rating'), ac=data.get('armor_class'), hp=data.get('hit_points'),
                     walk_ft=speed.get('walk') if isinstance(speed, dict) and speed.get('unit') == 'feet' else None,
                     xp=data.get('experience_points'))
        else:
            damage = data.get('damage_type', {})
            f = dict(weight_lb=data.get('weight'), damage_dice=data.get('damage_dice'),
                     damage_type=damage.get('key') if isinstance(damage, dict) else None,
                     range_normal_ft=data.get('range') if data.get('distance_unit') == 'feet' else None,
                     range_long_ft=data.get('long_range') if data.get('distance_unit') == 'feet' else None)
    return {'entity_id': 'monster:wolf' if wolf else 'weapon:dagger', 'source': source,
            'facts': {k: scalar(v) for k, v in f.items()}}


def fetch(kind):
    if kind not in URLS:
        raise probe.Reject('non_fixed_request')
    url = URLS[kind]
    result = {'request': kind, 'url': url, 'method': 'GET'}
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), probe.NoRedirect())
    request = urllib.request.Request(url, method='GET', headers={
        'User-Agent': 'Aetherion-operator-reference-compare/1', 'Accept': 'application/json,text/html'})
    try:
        with opener.open(request, timeout=probe.SOCKET_SECONDS) as response:
            probe.required(response.geturl(), url, 'unexpected_response_url')
            probe.required(response.status, 200, 'unexpected_http_status')
            body = response.read(probe.MAX_BYTES + 1)
            if len(body) > probe.MAX_BYTES:
                raise probe.Reject('response_too_large')
            if kind == 'open-document':
                selected = {'source': probe.open5e_metadata('open5e-document', json.loads(body))}
            elif kind.startswith('dnd-') and kind in ('dnd-edition', 'dnd-license'):
                selected = {'source': probe.metadata('5e-bits-docs' if kind == 'dnd-edition' else '5e-bits-license', body)}
            else:
                selected = facts(kind, json.loads(body))
            result.update(status='OBSERVED', http_status=200, response_bytes=len(body),
                          response_sha256=hashlib.sha256(body).hexdigest(), **selected)
    except urllib.error.HTTPError as error:
        result.update(status='INACCESSIBLE', http_status=error.code,
                      reason='redirect_refused' if 300 <= error.code < 400 else 'http_error')
        error.close()
    except (OSError, urllib.error.URLError) as error:
        result.update(status='INACCESSIBLE', reason=type(error).__name__)
    except (ValueError, TypeError, KeyError, AttributeError, IndexError) as error:
        result.update(status='REJECTED', reason=str(error) if isinstance(error, probe.Reject) else type(error).__name__)
    return result


def worker(kind, channel):
    try:
        channel.send(fetch(kind))
    finally:
        channel.close()


def bounded_fetch(kind):
    import multiprocessing
    context = multiprocessing.get_context('spawn')
    reader, writer = context.Pipe(duplex=False)
    process = context.Process(target=worker, args=(kind, writer), daemon=True)
    process.start()
    writer.close()
    result = {'request': kind, 'url': URLS[kind], 'status': 'INACCESSIBLE', 'reason': 'deadline_exceeded'}
    try:
        if reader.poll(probe.REQUEST_SECONDS):
            result = reader.recv()
    except EOFError:
        result['reason'] = 'worker_exited_without_evidence'
    finally:
        reader.close()
        if process.is_alive():
            process.terminate()
        process.join()
    return result


def run(network=False, environ=None, fetcher=bounded_fetch):
    report = {'schema': 'aetherion-reference-compare/v1', 'status': 'DISABLED', 'observations': [],
              'comparisons': [], 'network_enabled': False, 'catalog_imported': False,
              'gameplay_data_sent': False, 'srd_5_2_1_conformance': 'UNVERIFIED',
              'coverage': 'TWO_FIXED_ENTITIES_SELECTED_SCALARS_ONLY',
              'complete_attribution': 'UNVERIFIED'}
    try:
        config = profile(environ)
        report['profile'] = config
        if not network or not (config['dnd5eApi'] or config['open5e']):
            return report
        local, evidence = catalog()
        report.update(network_enabled=True, catalog=evidence, observed_at=datetime.now(timezone.utc).isoformat())
        selected = [k for k in URLS if (config['dnd5eApi'] if k.startswith('dnd-') else config['open5e'])]
        report['observations'] = [fetcher(k) for k in selected]
        for observation in report['observations']:
            for field, remote in observation.get('facts', {}).items():
                value = local[observation['entity_id']].get(field)
                state = 'UNAVAILABLE' if remote is None or value is None else ('MATCH' if value == remote else 'MISMATCH')
                report['comparisons'].append(dict(provider='dnd5eApi' if observation['request'].startswith('dnd-') else 'open5e',
                    entity_id=observation['entity_id'], field=field, local=value, remote=remote, status=state))
        report['status'] = 'HOLD_SAMPLE_ONLY'
        if any(x['status'] != 'OBSERVED' for x in report['observations']) or any(x['status'] != 'MATCH' for x in report['comparisons']):
            report['status'] = 'HOLD_INCOMPLETE_EVIDENCE'
        if hashlib.sha256((ROOT / 'data/catalog-v2.sqlite').read_bytes()).hexdigest() != evidence['sha256']:
            raise probe.Reject('catalog_changed_during_network_check')
    except (OSError, ValueError, sqlite3.Error) as error:
        report.update(status='REJECTED', reason=str(error) if isinstance(error, probe.Reject) else type(error).__name__)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--network', action='store_true', help='allow fixed public GETs for enabled providers')
    report = run(parser.parse_args(argv).network)
    print(json.dumps(report, indent=2, allow_nan=False))
    return 0 if report['status'] == 'DISABLED' else 1 if report['status'] == 'HOLD_SAMPLE_ONLY' else 2


if __name__ == '__main__':
    sys.exit(main())
