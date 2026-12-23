#!/usr/bin/env python3
"""Pair OmnisGM class/subclass headings with official SRD PDF; no network or DB.
Usage: python3 features.py PATH_TO_OMNI_REPO OFFICIAL_PDF RESULT_JSON
Uses only Python stdlib and the already installed pdftotext executable (-raw).
Writes RESULT_JSON and RESULT-review.json in the selected directory. Existing identical
outputs are read back unchanged; differing existing outputs are never overwritten.
Descriptions are short sourced first-sentence annotations, not complete rule text.
"""
import collections
import hashlib
import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

CLASS_IDS = ('barbarian','bard','cleric','druid','fighter','monk','paladin','ranger','rogue','sorcerer','warlock','wizard')
HEADINGS = re.compile(r'(?m)^#{2,6}\s+(.+)$')
EN_LEVEL = re.compile(r'^Level (\d+):\s*(.+)$')
RU_LEVEL = re.compile(r'^Уровень (\d+):\s*(.+)$')


def sha(data):
 return hashlib.sha256(data).hexdigest()


def compact(text):
 # Whitespace, punctuation, typographic quotes and PDF line-end hyphens are
 # presentation only for heading/sentence verification. Do not fuzzy-match words.
 return ''.join(c.casefold() for c in unicodedata.normalize('NFKC',text) if c.isalnum())


def plain(text):
 text = re.sub(r'!\[([^\]]*)\]\([^)]*\)',r'\1',text)
 text = re.sub(r'\[([^\]]+)\]\([^)]*\)',r'\1',text)
 text = re.sub(r'<https?://[^>]+>','',text)
 text = re.sub(r'https?://\S+','',text)
 text = re.sub(r'(?m)^\s*[-+•]\s+','',text)
 text = text.replace('**','').replace('__','').replace('`','').replace('*','')
 return ' '.join(text.split()).strip()


def annotation(body):
 paragraphs = re.split(r'\n\s*\n',body.strip())
 usable = []
 for paragraph in paragraphs:
  stripped = paragraph.strip()
  # Subclass marketing/tagline is an italic-only paragraph, not rules prose.
  if not stripped or re.fullmatch(r'\*[^\n]+\*',stripped) or stripped.startswith(('|','#','Table:','Таблица:')):
   continue
  usable.append(plain(stripped))
 if not usable:
  raise ValueError('Missing prose paragraph')
 paragraph = usable[0]
 if paragraph.endswith(':'):
  original_index = next(i for i,value in enumerate(paragraphs) if plain(value)==paragraph)
  following = paragraphs[original_index+1] if original_index+1<len(paragraphs) else ''
  lines = [line.strip() for line in following.splitlines() if line.strip()]
  if not lines or any(not re.match(r'^[-+•]\s+',line) for line in lines):
   raise ValueError('Introductory colon lacks a complete immediately following list')
  # Preserve every item of the first sentence; render list punctuation as prose.
  paragraph += ' '+ '; '.join(plain(line).rstrip('.;') for line in lines)+'.'
 abbreviations = ('e.g.','i.e.','ft.','lb.','lbs.','см.','т.е.','т.д.','т.п.')
 for match in re.finditer(r'[.!?][”"»\']*\s+(?=[A-ZА-ЯЁ])',paragraph):
  end = match.start()+1
  before = paragraph[:end]
  if any(before.casefold().endswith(x) for x in abbreviations):
   continue
  if before.count('(') > before.count(')'):
   continue
  return paragraph[:match.end()].strip()
 return paragraph


def parse(path,language):
 text = path.read_text(encoding='utf-8')
 headers = list(HEADINGS.finditer(text))
 if not headers:
  raise ValueError('No headings: '+str(path))
 class_name = plain(headers[0][1])
 result = []
 subclass = None
 for i,heading in enumerate(headers):
  title = plain(heading[1])
  level_match = (EN_LEVEL if language=='en' else RU_LEVEL).match(title)
  is_subclass = (' Subclass:' in title) if language=='en' else title.startswith('Подкласс ')
  if not level_match and not is_subclass:
   continue
  body = text[heading.end():headers[i+1].start() if i+1<len(headers) else len(text)].strip()
  if is_subclass:
   name = title.split(':',1)[1].strip()
   subclass = name
   category,level = 'subclass',3
  else:
   name = level_match[2].strip()
   category,level = ('subclass-feature' if subclass else 'class-feature'),int(level_match[1])
  result.append({'category':category,'level':level,'name':name,'heading':title,
   'firstSentence':annotation(body),'subclassName':subclass})
 return class_name,result


def sentence_proof(sentence,following_pdf):
 needle = compact(sentence)
 if not needle:
  return None
 position = following_pdf.find(needle)
 if position >= 0:
  return {'method':'exact_normalized_sentence','offset':position}
 # PDF raw order can insert one table or page footer inside a sentence.
 # Require BOTH exact sentence fragments, in order, with no substituted words.
 # Only a bounded intervening layout insertion is allowed and reported.
 for split in range(25,len(needle)-25):
  start = following_pdf.find(needle[:split])
  if start < 0:
   continue
  suffix_start = start+split
  suffix = following_pdf.find(needle[split:],suffix_start)
  if suffix >= suffix_start and suffix-suffix_start <= 3500:
   return {'method':'exact_sentence_with_one_pdf_layout_insertion','offset':start,'insertionNormalizedChars':suffix-suffix_start,'splitNormalizedChar':split}
 return None


def build(repo,pdf):
 source = repo/'src/dnd/srd-5.2'
 expected = [f'{i:02d}_{class_id.capitalize()}.md' for i,class_id in enumerate(CLASS_IDS,1)]
 for lang in ('en','ru'):
  actual = {p.name for p in (source/lang/'03_Classes').glob('*.md') if not p.name.startswith('00_')}
  if actual != set(expected):
   raise ValueError('Unexpected '+lang+' class file set: '+str(sorted(actual)))
 pdf_bytes = pdf.read_bytes()
 process = subprocess.run(['pdftotext','-raw',str(pdf),'-'],capture_output=True,check=True)
 raw = process.stdout.decode('utf-8')
 pages = raw.split('\f')
 normalized_pages = [compact(p) for p in pages]
 starts = []
 for class_id in CLASS_IDS:
  marker = 'Core '+class_id.capitalize()+' Traits'
  hits = [i for i,page in enumerate(pages) if marker in page]
  if len(hits)!=1:
   raise ValueError('Official class boundary not unique: '+marker)
  starts.append(hits[0])
 if starts!=sorted(starts):
  raise ValueError('Official class order mismatch')
 # Wizard ends at the next actual chapter heading, not a fixed PDF page.
 after_wizard = [i for i in range(starts[-1]+1,len(pages)) if re.search(r'(?m)^Character Origins\s*$',pages[i])]
 if not after_wizard:
  raise ValueError('Cannot find official Character Origins boundary')
 ends = starts[1:]+[after_wizard[0]]
 records,review,evidence,receipts = [],[],[],[]
 paired_counts = collections.Counter()
 for filename,class_id,start,end in zip(expected,CLASS_IDS,starts,ends):
  en_path,ru_path = [source/lang/'03_Classes'/filename for lang in ('en','ru')]
  class_en,en = parse(en_path,'en')
  class_ru,ru = parse(ru_path,'ru')
  receipts.append({'sourceFile':'03_Classes/'+filename,'enSha256':sha(en_path.read_bytes()),'ruSha256':sha(ru_path.read_bytes()),'enFeatures':sum(r['category']!='subclass' for r in en),'ruFeatures':sum(r['category']!='subclass' for r in ru)})
  if len(en)!=len(ru) or [(r['category'],r['level']) for r in en]!=[(r['category'],r['level']) for r in ru]:
   review.append({'classId':class_id,'reason':'EN/RU heading category/level sequence mismatch','en':en,'ru':ru})
   continue
  subclass_entries = [r for r in en if r['category']=='subclass']
  if len(subclass_entries)!=1:
   review.append({'classId':class_id,'reason':'Expected exactly one subclass'})
   continue
  # Subclass availability level is explicitly backed by the parent level 3 feature.
  parent_selector = [r for r in en if r['category']=='class-feature' and r['level']==3 and 'Subclass' in r['name']]
  if len(parent_selector)!=1:
   review.append({'classId':class_id,'reason':'Missing parent level 3 subclass selector'})
   continue
  # A PDF page may contain the end of one class and the start of the next.
  # Clip by exact Core ... Traits marker within the shared page, not page alone.
  scope_pages = {i: normalized_pages[i] for i in range(start,end+1)}
  start_marker = compact('Core '+class_en+' Traits')
  scope_pages[start] = scope_pages[start][scope_pages[start].index(start_marker):]
  next_index = CLASS_IDS.index(class_id)+1
  end_marker = compact('Core '+CLASS_IDS[next_index].capitalize()+' Traits') if next_index<len(CLASS_IDS) else compact('Character Origins')
  boundary = scope_pages[end].find(end_marker)
  if boundary<0:
   raise ValueError('Class end marker unavailable: '+class_id)
  scope_pages[end] = scope_pages[end][:boundary]
  scoped_pdf = ''.join(scope_pages.values())
  for english,russian in zip(en,ru):
   category,level = english['category'],english['level']
   paired_counts[category]+=1
   needle = compact(english['heading'])
   hits = [i for i in range(start,end+1) if needle in scope_pages[i]]
   candidate = {'category':category,'slug':class_id+'-level-'+str(level)+'-'+re.sub(r'[^a-z0-9]+','-',unicodedata.normalize('NFKD',english['name']).encode('ascii','ignore').decode().lower()).strip('-'),
    'nameEn':english['name'],'nameRu':russian['name'],'sourceFile':'03_Classes/'+filename,'level':level,'classId':class_id}
   if len(hits)!=1:
    review.append({'record':candidate,'reason':'Official heading+level missing or not unique in class scope','pdfPages':[i+1 for i in hits]})
    continue
   page = hits[0]+1
   heading_offset = scoped_pdf.find(needle)
   proof = sentence_proof(english['firstSentence'],scoped_pdf[heading_offset+len(needle):heading_offset+len(needle)+20000])
   if not proof:
    review.append({'record':candidate,'reason':'English annotation sentence not confirmed against PDF after matching heading','sentenceEn':english['firstSentence'],'page':page})
    continue
   if category=='subclass':
    en_prefix=f'This {class_en} subclass is available from level {level}.'
    ru_prefix=f'Это подкласс класса «{class_ru}», доступный с {level}-го уровня.'
   elif category=='subclass-feature':
    en_prefix=f'This is a level {level} feature of the {english["subclassName"]} subclass for {class_en}.'
    ru_prefix=f'Это умение подкласса «{russian["subclassName"]}» класса «{class_ru}» {level}-го уровня.'
   else:
    en_prefix=f'This is a level {level} {class_en} class feature.'
    ru_prefix=f'Это умение класса «{class_ru}» {level}-го уровня.'
   candidate['descriptionEn']=en_prefix+' '+english['firstSentence']
   candidate['descriptionRu']=ru_prefix+' '+russian['firstSentence']
   candidate['page']=page
   # Required strict record key order, no metadata/provenance extra fields.
   record={k:candidate[k] for k in ['category','slug','nameEn','nameRu','descriptionEn','descriptionRu','sourceFile','page','level','classId']}
   # Preserve the paired source heading in evidence. Only the public title
   # distinguishes the two class features from the Dodge action.
   if record['slug'] in ('monk-level-7-evasion','rogue-level-7-evasion'):
    if (record['nameEn'],record['nameRu']) != ('Evasion','Уклонение'):
     raise ValueError('Unexpected source heading for Evasion')
    record['nameRu']='Увёртливость'
   if any('http://' in record[k] or 'https://' in record[k] or re.search(r'\[[^]]+\]\(|[*`]|<[^>]+>',record[k]) for k in ['nameEn','nameRu','descriptionEn','descriptionRu']):
    review.append({'record':record,'reason':'Markup/link remains after normalization'})
    continue
   records.append(record)
   evidence.append({'slug':record['slug'],'page':page,'headingEn':english['heading'],'headingRu':russian['heading'],
    'pairing':'same class file, ordinal heading, category and explicit level; RU remains community translation',
    'headingProof':'exact normalized heading+level within unique official class range', 'annotationEnProof':proof,
    'annotationRuProof':'complete first sentence from paired RU source; no official RU translation claimed'})
 if len({r['slug'] for r in records})!=len(records):
  raise ValueError('Duplicate generated slug')
 counts=dict(collections.Counter(r['category'] for r in records))
 report={'schemaVersion':'aetherion-omnisgm-features-review/v1','officialPdf':{'sha256':sha(pdf_bytes),'pages':len(pages)-(1 if not pages[-1].strip() else 0),'extraction':'pdftotext -raw PDF -; stdout only','rawTextSha256':sha(process.stdout)},
  'sourceRoot':'src/dnd/srd-5.2/{en,ru}/03_Classes','sourceFiles':receipts,'pairedHeadingCounts':dict(paired_counts),
  'acceptedCounts':counts,'acceptedRecords':len(records),'reviewCount':len(review),'review':review,'evidence':evidence,
  'limits':['Only explicit Level/Уровень headings: repeated later-level improvements mentioned only in body/tables are not invented as new records.',
   'Main classes, spells, Metamagic options, invocations and nested option catalogs are outside this assignment.',
   'PDF proof covers English heading, level, class scope and the selected complete annotation sentence, not every rule paragraph.',
   'RU labels/annotations are sourced from aligned OmnisGM translation; official Russian translation or full semantic translation acceptance is not claimed.',
   'Descriptions are short sourced annotations with class/level context, not complete executable mechanics.', 'An introductory sentence ending in a colon includes its entire immediately following bullet list; semicolons render that list as plain prose.']}
 return records,report


def serialize(value):
 return (json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode('utf-8')


def main():
 if len(sys.argv)!=4:
  raise ValueError(__doc__)
 repo,pdf,result=map(Path,sys.argv[1:])
 if not result.parent.is_dir() or result.is_symlink():
  raise ValueError('Choose a regular output in an existing directory')
 records,report=build(repo,pdf)
 review=result.with_name(result.stem+'-review.json')
 outputs=[(result,serialize(records)),(review,serialize(report))]
 # Validate both existing destinations before any write; preserve every artifact.
 for path,data in outputs:
  if path.exists() and path.read_bytes()!=data:
   raise ValueError('Existing result differs; retained without overwrite: '+str(path))
 for path,data in outputs:
  if not path.exists():
   with path.open('xb') as stream:stream.write(data)
  if path.read_bytes()!=data:
   raise ValueError('Readback mismatch: '+str(path))
 print(json.dumps({'records':len(records),'categories':report['acceptedCounts'],'reviewCount':report['reviewCount'],'result':str(result),'resultSha256':sha(result.read_bytes()),'review':str(review)},ensure_ascii=False))


if __name__=='__main__':
 try:main()
 except Exception as error:
  print(json.dumps({'status':'failed','error':str(error)},ensure_ascii=False),file=sys.stderr)
  sys.exit(2)
