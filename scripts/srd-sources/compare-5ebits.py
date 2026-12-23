#!/usr/bin/env python3
"""Pinned read-only 5e-bits comparator. Python stdlib only; no database access.
Usage: python3 compare-5ebits.py CANONICAL_DIR CACHE_DIR RESULT_JSON
Existing cached bytes MUST match pins; corrupt caches fail closed, never overwritten.
Exit 0: comparison completed (differences may exist). Exit 2: verification failed.
Only fixed public GitHub source URLs are requested; canonical content stays local.
"""
import collections
import os
import datetime
import hashlib
import json
import re
import sys
import unicodedata
import urllib.request
from decimal import Decimal
from pathlib import Path

COMMIT = 'a6212beb4b278917c2cff41c2b04c4ef4f3e0d6f'
PREFIX = 'https://raw.githubusercontent.com/5e-bits/5e-database/' + COMMIT + '/src/2024/en/'
PINS = {
 '5e-SRD-Monsters.json': '34ec39f2b384a5e1ed11ac6d9e17601a19579ed67fd1775d21588d186714346f',
 '5e-SRD-Spells.json': '16aa8e47a84c6b21ccc101c1ee7ab5b8a026da940985bc826b6b58aa1fe0b6bc',
 '5e-SRD-Equipment.json': '4219c83f945f2c1a9a0029ee1bd8ff492d70d1eefd8d42546630ef6b5eef4f22',
 '5e-SRD-Weapon-Mastery-Properties.json': '0932ec552adfc63fdf87d8e5c3fad4035a728092c78e1c8a32a8712c4ce6d969',
 '5e-SRD-Weapon-Properties.json': 'a881e9fd8de5e332483871aa9a4e66756cef305582f96a5ff26198477a833db2',
}
MAX_BYTES = 20_000_000
MISSING = object()


def digest(data):
 return hashlib.sha256(data).hexdigest()


def norm(value):
 if isinstance(value, str):
  value = unicodedata.normalize('NFKC', value).translate(str.maketrans({'’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-'}))
  return ' '.join(value.casefold().split())
 return value


def names(values):
 return sorted(norm(v.get('index', v.get('name'))) if isinstance(v, dict) else norm(v) for v in (values or []))


def number(value):
 if value is None:
  return None
 match = re.search(r'-?\d+(?:\.\d+)?', str(value))
 return float(match.group()) if match else None


def cost(value):
 if value is None:
  return None
 units = {'cp': 1, 'sp': 10, 'ep': 50, 'gp': 100, 'pp': 1000}
 unit = value.get('unit')
 if unit not in units:
  raise ValueError('Unknown source currency: ' + str(unit))
 return float(Decimal(str(value['quantity'])) * units[unit])


def categories(row):
 return {v['index'] for v in row.get('equipment_categories', [])}


def canonical_fields(kind, row):
 omit = {'kind', 'license', 'provenance', 'sourceDocument', 'srdVersion', 'slug', 'nameEn'}
 return {k: v for k, v in row.items() if k not in omit}


def source_fields(kind, row):
 if kind == 'monsters':
  ac = row.get('armor_class', [])
  result = {'hp': row.get('hit_points'), 'ac': ac[0].get('value') if len(ac) == 1 else MISSING,
    'cr': row.get('challenge_rating'), 'xp': row.get('xp'), 'creatureType': row.get('type'),
    'size': row.get('size'), 'alignment': row.get('alignment'),
    'abilities': {k: row.get(v) for k, v in {'str':'strength','dex':'dexterity','con':'constitution','int':'intelligence','wis':'wisdom','cha':'charisma'}.items()},
    'speeds': {k: number(v) for k,v in row.get('speed', {}).items() if k != 'hover'},
    'damageResistances': row.get('damage_resistances', []), 'damageImmunities': row.get('damage_immunities', []),
    'conditionImmunities': names(row.get('condition_immunities', []))}
  if row.get('hit_points_roll'):
   result['hitDice'] = row['hit_points_roll']
  for target, source in [('actions','actions'),('bonusActions','bonus_actions'),('reactions','reactions')]:
   result[target] = row.get(source, [])
  return result
 if kind == 'spells':
  return {'level': row.get('level'), 'school': row.get('school', {}).get('index'), 'classes': names(row.get('classes')),
   'castingTime': row.get('casting_time'), 'ritual': row.get('ritual'), 'range': row.get('range'),
   'components': row.get('components', []), 'duration': row.get('duration'), 'concentration': row.get('concentration'),
   'materialComponent': row.get('material'), 'descriptionEn': row.get('description'), 'higherLevelEn': row.get('higher_level')}
 cats = categories(row)
 result = {'costCp': cost(row.get('cost')), 'weightLb': row.get('weight')}
 if kind == 'armor':
  ac = row.get('armor_class', {})
  result.update({'baseAc': ac.get('base'), 'addsDexMod': ac.get('dex_bonus'), 'dexModCap': ac.get('max_bonus') if ac.get('dex_bonus') else None,
   'isBonusAc': 'shields' in cats, 'stealthDisadvantage': row.get('stealth_disadvantage'), 'strMinimum': row.get('str_minimum') or None,
   'donTime': row.get('don_time'), 'doffTime': row.get('doff_time')})
  result['category'] = 'shield' if 'shields' in cats else next((v for v in ['light','medium','heavy'] if v+'-armor' in cats), MISSING)
 else:
  result.update({'damageDice': row.get('damage', {}).get('damage_dice'), 'damageType': row.get('damage', {}).get('damage_type', {}).get('index'),
   'properties': names(row.get('properties')), 'mastery': row.get('mastery', {}).get('index'),
   'versatileDice': row.get('two_handed_damage', {}).get('damage_dice')})
  result['category'] = next((a+'_'+b for a in ['simple','martial'] for b in ['melee','ranged'] if a+'-'+b+'-weapons' in cats), MISSING)
  # Source range.normal=5 on melee encodes reach, not ranged/thrown distance.
  ranged = 'ranged-weapons' in cats
  r = row.get('throw_range', row.get('range', {}) if ranged else {})
  result['rangeNormalFt'], result['rangeLongFt'] = r.get('normal'), r.get('long')
 return result


def normalized(field, value):
 if value is None or value is MISSING:
  return value
 if field in {'classes','components','properties','damageResistances','damageImmunities','conditionImmunities'}:
  return names(value)
 if field in {'actions','bonusActions','reactions'}:
  # Only compare independently represented name/description; source-specific attack trees remain outside scope.
  return sorted([(norm(v.get('name', '')), norm(v.get('desc', ''))) for v in value])
 if field == 'castingTime':
  return re.sub(r'[\s-]+', '', norm(value))
 if field == 'hitDice':
  return re.sub(r'\s+', '', str(value)).lower()
 if isinstance(value, dict):
  return {k: normalized(k,v) for k,v in value.items()}
 return norm(value)


def index(rows, label):
 result = {}
 for row in rows:
  name = norm(row.get('nameEn', row.get('name')))
  # Explicit publisher spelling alias, never fuzzy matching or form merging.
  if label == 'armor source' and name == 'half-plate armor':
   name = 'half plate armor'
  if not name or name in result:
   raise ValueError('Missing/duplicate normalized name in ' + label + ': ' + str(name))
  result[name] = row
 return result


def load_source(cache):
 sources, receipts = {}, []
 cache.mkdir(parents=True, exist_ok=True)
 for filename, expected in PINS.items():
  path = cache / filename
  origin = 'cache'
  if path.exists():
   if path.stat().st_size > MAX_BYTES:
    raise ValueError('Cached source exceeds size limit: '+filename)
   data = path.read_bytes()
  else:
   origin = 'download'
   with urllib.request.urlopen(urllib.request.Request(PREFIX + filename, headers={'User-Agent':'Aetherion-pinned-public-srd-check/1'}), timeout=45) as response:
    if response.geturl() != PREFIX + filename:
     raise ValueError('Unexpected source redirect')
    data = response.read(MAX_BYTES + 1)
  if len(data) > MAX_BYTES or digest(data) != expected:
   raise ValueError('SHA256/size verification failed before parsing: ' + filename)
  # Exclusive creation never replaces existing retained bytes.
  if origin == 'download':
   with path.open('xb') as stream:
    stream.write(data)
  value = json.loads(data)
  if not isinstance(value, list):
   raise ValueError('Expected source JSON array: '+filename)
  sources[filename] = value
  receipts.append({'file': filename, 'sha256': expected, 'bytes':len(data), 'records':len(value), 'origin':origin, 'url':PREFIX+filename})
 return sources, receipts


def official_evidence(differences):
 path = Path(os.environ.get("AETHERION_SRD_OFFICIAL_TEXT", "official.txt"))
 if not path.is_file():
  return {'status':'unavailable', 'reason':'Official extracted PDF text unavailable; no PDF verification claimed'}
 data = path.read_bytes()
 pdf = path.with_suffix('.pdf')
 pdf_hash = digest(pdf.read_bytes()) if pdf.is_file() else None
 expected_pdf = '8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87'
 expected_text = '4456eaa81743ed341c13f19d1d7ced344a6adcbb15367941875ee45cd3f2e562'
 if pdf_hash != expected_pdf or digest(data) != expected_text:
  return {'status':'unverified_official_bytes', 'pdfSha256':pdf_hash, 'textSha256':digest(data), 'reason':'Official PDF/text must match the manually inspected 5.2.1 pair; no adjudications emitted'}
 pages = data.decode('utf-8').split('\f')
 evidence = []
 # Local excerpts are leads, never automatic adjudication. At most 12 names keeps report bounded.
 seen = set()
 for difference in differences:
  name = difference['name']
  if name in seen or len(seen) >= 12:
   continue
  seen.add(name)
  hits = []
  pattern = re.compile(r'(?im)^\s*' + re.escape(name) + r'\b')
  for page_num, page in enumerate(pages, 1):
   match = pattern.search(page)
   if match:
    hits.append({'pdfPage':page_num, 'excerpt':page[max(0,match.start()-100):match.start()+1900]})
  evidence.append({'name':name, 'hits':hits[:3], 'adjudication':'requires_human_or_targeted_review'})
 # These bounded adjudications were manually read against official PDF text;
 # validate exact evidence substrings each run, and never adjudicate absent diffs.
 verified = [
  ('weapons','Dart','costCp',5,91,'5 CP'),
  ('weapons','Hand Crossbow','costCp',7500,91,'75 GP'),
  ('weapons','Hand Crossbow','weightLb',3,91,'3 lb.'),
  ('weapons','Javelin','costCp',50,91,'5 SP'),
  ('weapons','Longbow','costCp',5000,91,'50 GP'),
  ('weapons','Mace','weightLb',4,91,'4 lb.'),
  ('weapons','Pike','weightLb',18,91,'18 lb.'),
  ('weapons','Sling','damageType','bludgeoning',91,'1d4 Bludgeoning'),
  ('weapons','Spear','costCp',100,91,'1 GP'),
  ('weapons','Spear','weightLb',3,91,'3 lb.'),
  ('weapons','Trident','damageDice','1d8',91,'1d8 Piercing'),
  ('weapons','Trident','versatileDice','1d10',91,'Versatile (1d10)'),
  ('armor','Chain Shirt','weightLb',20,92,'20 lb.'),
  ('armor','Hide Armor','category','medium',92,'Medium Armor (5 Minutes to Don and 1 Minute to Doff)'),
  ('monsters','Archmage','xp',8000,305,'CR 12 (XP 8,000; PB +4)'),
  ('spells','Protection from Evil and Good','concentration',True,157,'Duration: Concentration up to 10 minutes'),
 ]
 adjudications = []
 for domain,name,field,expected,page_no,token in verified:
  candidates = [d for d in differences if d['domain']==domain and d['name']==name and d['field']==field]
  if not candidates:
   continue
  page = pages[page_no-1]
  row_lines = [line for line in page.splitlines() if re.match(r'^\s*'+re.escape(name)+r'\s',line)]
  # Monster/spell blocks and section header evidence span several lines.
  block = page[page.find(name):page.find(name)+2300] if name in page else ''
  excerpt = next((line for line in row_lines if token in line), '')
  if not excerpt and token in block:
   excerpt = block
  if domain == 'armor' and name == 'Hide Armor' and token in page:
   pos = page.find(token)
   excerpt = page[pos:pos+350]
  if not excerpt:
   continue
  d = candidates[0]
  supports = 'canonical' if normalized(field,d['canonical'])==normalized(field,expected) else 'source' if normalized(field,d['source'])==normalized(field,expected) else 'neither'
  adjudications.append({'domain':domain,'name':name,'field':field,'officialValue':expected,'supports':supports,'pdfPage':page_no,'excerpt':excerpt})
 return {'status':'partial_targeted_adjudication', 'pdfSha256':pdf_hash, 'textSha256':digest(data), 'textPath':str(path), 'pageNumberMeaning':'PDF physical pages from form-feed; observed printed pages agree for cited cases', 'adjudications':adjudications, 'evidence':evidence}


def main():
 if len(sys.argv) != 4:
  raise ValueError(__doc__)
 canonical, cache, output = map(Path, sys.argv[1:])
 if output.exists():
  raise ValueError('Result already exists; choose a new result path to preserve it')
 sources, receipts = load_source(cache)
 equip = sources['5e-SRD-Equipment.json']
 upstream = {'monsters':sources['5e-SRD-Monsters.json'], 'spells':sources['5e-SRD-Spells.json'],
  'armor':[x for x in equip if 'armor' in categories(x)], 'weapons':[x for x in equip if 'weapons' in categories(x)]}
 differences, coverage, canonical_receipts = [], {}, []
 for kind, remote_rows in upstream.items():
  path = canonical / (kind+'.json')
  data = path.read_bytes()
  rows = json.loads(data)
  if not isinstance(rows, list):
   raise ValueError('Canonical must be JSON array: '+kind)
  local, remote = index(rows,kind+' canonical'), index(remote_rows,kind+' source')
  canonical_receipts.append({'file':str(path), 'sha256':digest(data), 'records':len(rows)})
  common = sorted(local.keys() & remote.keys())
  checks, matches, conflicts, unavailable = collections.Counter(), collections.Counter(), collections.Counter(), collections.Counter()
  missing_values = []
  for key in common:
   row = local[key]
   fields = source_fields(kind,remote[key])
   for field, source_value in fields.items():
    local_value = row.get(field, MISSING)
    if source_value is MISSING or local_value is MISSING:
     unavailable[field] += 1
     continue
    if local_value is None or source_value is None:
     if local_value is not source_value:
      missing_values.append({'name':row['nameEn'], 'field':field, 'canonical':local_value, 'source':source_value,
       'classification':'missing_canonical_value' if local_value is None else 'missing_source_value'})
     continue
    checks[field] += 1
    if normalized(field,local_value) != normalized(field,source_value):
     conflicts[field] += 1
     differences.append({'domain':kind, 'name':row['nameEn'], 'slug':row.get('slug'), 'field':field,
      'canonical':local_value, 'source':source_value, 'classification':'difference_not_adjudicated'})
    else:
     matches[field] += 1
  coverage[kind] = {'canonicalRecords':len(local), 'sourceRecords':len(remote), 'matchedNames':len(common),
   'canonicalOnly':[local[k]['nameEn'] for k in sorted(local.keys()-remote.keys())],
   'sourceOnly':[remote[k]['name'] for k in sorted(remote.keys()-local.keys())],
   'fieldChecks':dict(checks),'fieldMatches':dict(matches),'fieldDifferences':dict(conflicts),
   'unavailableFields':dict(unavailable),'missingValues':missing_values,
   'canonicalUncomparedFields':sorted(set().union(*(set(canonical_fields(kind,x)) for x in rows))-set().union(*(set(source_fields(kind,x)) for x in remote_rows)))}
 report = {'schemaVersion':'aetherion-independent-5ebits-comparison/v1','observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),
  'status':'comparison_completed_with_differences' if differences or any(x['canonicalOnly'] or x['sourceOnly'] or x['missingValues'] for x in coverage.values()) else 'scoped_fields_match',
  'source':{'repository':'https://github.com/5e-bits/5e-database','commit':COMMIT,'path':'src/2024/en','declaredSrdVersion':'5.2','licenseCaveat':'Package README mentions MIT code/OGL material; code license does not automatically license all data; official CC-BY SRD attribution remains required.'},
  'sourceReceipts':receipts, 'canonicalReceipts':canonical_receipts, 'coverage':coverage, 'differenceCount':len(differences),
  'differences':differences, 'officialPdfEvidence':official_evidence(differences),
  'normalizations':['Unicode NFKC, case, quotes, whitespace; sorted set-like fields; casting time whitespace/hyphen formatting.', 'Explicit armor spelling alias Half-Plate Armor -> Half Plate Armor; no monster-form aliases.', 'Melee reach source range.normal=5 is not treated as ranged distance; str_minimum=0 becomes no requirement.'],
  'limits':['Read-only comparison, no database access or canonical mutation.', 'Unknown values are not zero; missing values reported separately.',
   'Normalized identity uses Unicode/case/whitespace only, no fuzzy merges.', 'Same upstream ancestry may exist; a second provider is not an independent official authority.',
   'Text/action differences are not mechanically adjudicated.', 'No full rules-engine or product acceptance claimed.']}
 output.parent.mkdir(parents=True,exist_ok=True)
 with output.open('x',encoding='utf-8') as stream:
  json.dump(report,stream,ensure_ascii=False,indent=2)
  stream.write('\n')
 print(json.dumps({'result':str(output),'status':report['status'],'differenceCount':len(differences),
  'coverage':{k:{x:v[x] for x in ['canonicalRecords','sourceRecords','matchedNames','fieldDifferences']} for k,v in coverage.items()}},ensure_ascii=False))


if __name__ == '__main__':
 try:
  main()
 except Exception as error:
  print(json.dumps({'status':'failed','error':str(error)},ensure_ascii=False),file=sys.stderr)
  sys.exit(2)
