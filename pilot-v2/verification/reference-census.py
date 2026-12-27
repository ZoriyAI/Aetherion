#!/usr/bin/env python3
"""Operator-only index census. Strict AETHERION_KNOWLEDGE_CONFIG and --network required.

python3 -B verification/reference-census.py --network > /operator/evidence/census.json
Fixed GETs only; no pagination links, text import, campaign reads or writes.
Exit 0 disabled, 1 bounded census HOLD, 2 incomplete/rejected evidence.
"""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
import multiprocessing
from pathlib import Path
import re
import sqlite3
import sys
import urllib.error
import urllib.request

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('reference_compare', HERE / 'reference-compare.py')
compare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(compare)
probe = compare.probe
# Protocol endpoint vocabulary, deliberately not discovered from untrusted responses.
DOMAINS = {
    'monsters': ('monsters', 'creatures', ('monster',)),
    'spells': ('spells', 'spells', ('spell',)),
    'conditions': ('conditions', 'conditions', ()),
    'equipment': ('equipment', 'weapons', ('weapon', 'armor', 'gear')),
    'classes': ('classes', 'classes', ()),
}
PAGE_LIMIT = 20
URLS = {}
for domain, (dnd, opened, _) in DOMAINS.items():
    URLS['dnd-' + domain] = 'https://www.dnd5eapi.co/api/2024/' + dnd
    URLS['open-' + domain] = ('https://api.open5e.com/v2/' + opened +
        '/?document__key__in=srd-2024&fields=key,document&limit=' + str(PAGE_LIMIT))
KEY = re.compile(r'[a-z0-9][a-z0-9_-]{0,159}')


def select(kind, data):
    if kind not in URLS or not isinstance(data, dict):
        raise probe.Reject('invalid_index')
    count, rows = data.get('count'), data.get('results')
    if type(count) is not int or not 0 <= count <= 100000 or not isinstance(rows, list):
        raise probe.Reject('invalid_count_or_rows')
    if len(rows) > count or len(rows) > (PAGE_LIMIT if kind.startswith('open-') else 2000):
        raise probe.Reject('invalid_index_size')
    keys, editions = [], set()
    domain = kind.split('-', 1)[1]
    for row in rows:
        if not isinstance(row, dict):
            raise probe.Reject('invalid_index_row')
        key = row.get('key' if kind.startswith('open-') else 'index')
        if not isinstance(key, str) or not KEY.fullmatch(key):
            raise probe.Reject('invalid_stable_key')
        if kind.startswith('open-'):
            document = row.get('document')
            if not isinstance(document, dict):
                raise probe.Reject('missing_row_document')
            editions.add(probe.document(document)['declared_srd'])
        elif row.get('url') != '/api/2024/' + DOMAINS[domain][0] + '/' + key:
            raise probe.Reject('unexpected_resource_identity')
        keys.append(key)
    if len(keys) != len(set(keys)):
        raise probe.Reject('duplicate_stable_key')
    complete = len(keys) == count
    if kind.startswith('dnd-') and not complete:
        raise probe.Reject('incomplete_dnd_index')
    return dict(total_count=count, observed_count=len(keys), stable_keys=sorted(keys),
                coverage='COMPLETE_INDEX' if complete else 'BOUNDED_FIRST_PAGE',
                next_link_followed=False, declared_srd=sorted(editions) or None)


def fetch(kind):
    if kind not in URLS:
        raise probe.Reject('non_fixed_request')
    url = URLS[kind]
    result = dict(request=kind, url=url, method='GET')
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), probe.NoRedirect())
    request = urllib.request.Request(url, method='GET', headers={
        'User-Agent': 'Aetherion-operator-reference-census/1', 'Accept': 'application/json'})
    try:
        with opener.open(request, timeout=probe.SOCKET_SECONDS) as response:
            probe.required(response.geturl(), url, 'unexpected_response_url')
            probe.required(response.status, 200, 'unexpected_http_status')
            body = response.read(probe.MAX_BYTES + 1)
            if len(body) > probe.MAX_BYTES:
                raise probe.Reject('response_too_large')
            data = json.loads(body, object_pairs_hook=compare.strict_object,
                              parse_constant=lambda _: (_ for _ in ()).throw(probe.Reject('nonfinite_json')))
            result.update(select(kind, data), status='OBSERVED', http_status=200,
                response_bytes=len(body), response_sha256=hashlib.sha256(body).hexdigest())
    except urllib.error.HTTPError as error:
        result.update(status='INACCESSIBLE', http_status=error.code,
            reason='redirect_refused' if 300 <= error.code < 400 else 'http_error')
        error.close()
    except (OSError, urllib.error.URLError) as error:
        result.update(status='INACCESSIBLE', reason=type(error).__name__)
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        result.update(status='REJECTED', reason=str(error) if isinstance(error, probe.Reject) else type(error).__name__)
    return result


def worker(kind, channel):
    try:
        channel.send(fetch(kind))
    finally:
        channel.close()


def bounded_fetch(kind):
    if kind not in URLS:
        raise probe.Reject('non_fixed_request')
    context = multiprocessing.get_context('spawn')
    reader, writer = context.Pipe(duplex=False)
    process = context.Process(target=worker, args=(kind, writer), daemon=True)
    process.start()
    writer.close()
    result = dict(request=kind, url=URLS[kind], status='INACCESSIBLE', reason='deadline_exceeded')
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


def catalog():
    _, evidence = compare.catalog()  # Existing strict pin and readonly contract.
    path = compare.ROOT / 'data/catalog-v2.sqlite'
    with closing(sqlite3.connect(path.as_uri() + '?mode=ro&immutable=1', uri=True)) as db:
        db.execute('PRAGMA query_only=ON')
        rows = db.execute('SELECT entity_id,domain,admission FROM catalog_entities').fetchall()
    if hashlib.sha256(path.read_bytes()).hexdigest() != evidence['sha256']:
        raise probe.Reject('catalog_changed_during_read')
    result = {}
    for domain, (_, _, local_domains) in DOMAINS.items():
        subset = [r for r in rows if r[1] in local_domains]
        result[domain] = dict(total_count=len(subset) if local_domains else None,
            accepted_count=sum(r[2] == 'accepted' for r in subset) if local_domains else None,
            reference_count=sum(r[2] == 'reference' for r in subset) if local_domains else None,
            stable_keys=sorted(r[0].split(':', 1)[1] for r in subset),
            entity_ids=sorted(r[0] for r in subset),
            mapping='DIRECT_DOMAIN_ID' if local_domains else 'UNMAPPED_TAXONOMY')
    return result, evidence


def run(network=False, environ=None, fetcher=bounded_fetch):
    report = dict(schema='aetherion-reference-census/v1', status='DISABLED', network_enabled=False,
        observations=[], comparisons=[], catalog_imported=False, gameplay_data_sent=False,
        rule_text_imported=False, srd_5_2_1_conformance='UNVERIFIED',
        complete_attribution='UNVERIFIED', coverage='FIXED_INDICES_AND_BOUNDED_FIRST_PAGES')
    try:
        config = compare.profile(environ)
        report['profile'] = config
        if not network or not (config['dnd5eApi'] or config['open5e']):
            return report
        local, evidence = catalog()
        report.update(network_enabled=True, local_domains=local, catalog=evidence,
            observed_at=datetime.now(timezone.utc).isoformat())
        for kind in URLS:
            if config['dnd5eApi' if kind.startswith('dnd-') else 'open5e']:
                report['observations'].append(fetcher(kind))
        for row in report['observations']:
            domain = row['request'].split('-', 1)[1]
            if row['status'] != 'OBSERVED':
                continue
            same = row['request'].startswith('dnd-') and domain in ('monsters', 'spells', 'equipment')
            keys, ours = set(row['stable_keys']), set(local[domain]['stable_keys'])
            report['comparisons'].append(dict(request=row['request'], local_domain=domain,
                comparable=same, rationale='SHARED_SLUG_IDENTITY_CANDIDATES_NOT_SEMANTIC_PROOF' if same else
                    'NO_VERIFIED_CROSS_PROVIDER_OR_TAXONOMY_KEY_MAPPING',
                overlap_count=len(keys & ours) if same else None,
                matched_local_entity_ids=sorted(entity_id for entity_id in local[domain]['entity_ids']
                    if entity_id.split(':', 1)[1] in keys) if same else None,
                provider_only_keys=sorted(keys - ours) if same else None,
                local_only_keys=sorted(ours - keys) if same and row['coverage'] == 'COMPLETE_INDEX' else None,
                scope_note='Open5e equipment is weapons only' if domain == 'equipment' and not same else None))
        report['status'] = 'HOLD_CENSUS_ONLY'
        if any(x['status'] != 'OBSERVED' for x in report['observations']):
            report['status'] = 'HOLD_INCOMPLETE_EVIDENCE'
        if hashlib.sha256((compare.ROOT / 'data/catalog-v2.sqlite').read_bytes()).hexdigest() != evidence['sha256']:
            raise probe.Reject('catalog_changed_during_network_check')
    except (OSError, ValueError, sqlite3.Error) as error:
        report.update(status='REJECTED', reason=str(error) if isinstance(error, probe.Reject) else type(error).__name__)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--network', action='store_true')
    report = run(parser.parse_args(argv).network)
    print(json.dumps(report, indent=2, allow_nan=False))
    return 0 if report['status'] == 'DISABLED' else 1 if report['status'] == 'HOLD_CENSUS_ONLY' else 2


if __name__ == '__main__':
    sys.exit(main())
