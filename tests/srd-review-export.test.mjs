import test, {before} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
import {exportSrdReview,stableJson,csvCell,publicMechanics,compactSources} from '../scripts/export-srd-review.mjs';
import {replaceUnifiedProjection,entityFromUnifiedRow} from '../scripts/merge-unified-srd.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const directory = fs.mkdtempSync(path.join(tmpdir(),'aetherion-srd-review-test-'));
let seed;
const jsonl = filename => fs.readFileSync(filename,'utf8').split('\n').filter(Boolean).map(JSON.parse);
before(() => {
  const seedDir = path.join(directory,'seed');
  execFileSync(process.execPath,['scripts/sync-srd-2024.mjs','--source=seed',`--out=${seedDir}`],{cwd:root,stdio:'pipe'});
  seed = path.join(seedDir,'aetherion-srd-2024.sqlite');
});

test('real seed CLI export is deterministic, read-only, indexed and hash-verifiable', () => {
  const before = sha(fs.readFileSync(seed));
  const first = path.join(directory,'first'), second = path.join(directory,'second');
  const run = output => JSON.parse(execFileSync(process.execPath,[path.join(root,'scripts/export-srd-review.mjs'),seed,output],{cwd:tmpdir(),encoding:'utf8'}));
  const receipt = run(first);run(second);
  assert.equal(receipt.status,'ok');assert.equal(sha(fs.readFileSync(seed)),before);
  const names = fs.readdirSync(first).sort();
  assert.deepEqual(names,fs.readdirSync(second).sort());
  for (const filename of names) assert.deepEqual(fs.readFileSync(path.join(first,filename)),fs.readFileSync(path.join(second,filename)),filename);
  const manifest = JSON.parse(fs.readFileSync(path.join(first,'manifest.json'),'utf8'));
  assert.equal(manifest.counts.canonicalReference,110);
  assert.deepEqual(manifest.integrity,{catalog:true,unified:true,canonicalReferences:true});
  for (const [filename,entry] of Object.entries(manifest.files)) {
    const bytes = fs.readFileSync(path.join(first,filename));
    assert.equal(sha(bytes),entry.sha256);assert.equal(bytes.length,entry.bytes);
  }
  for (const line of fs.readFileSync(path.join(first,'SHA256SUMS'),'utf8').trim().split('\n')) {
    const [digest,filename] = line.split('  ');assert.equal(sha(fs.readFileSync(path.join(first,filename))),digest);
  }
  let count = 0;
  for (const filename of names.filter(name=>/^entities\..*\.jsonl$/.test(name))) {
    for (const row of jsonl(path.join(first,filename))) {
      count++;
      const {content_sha256,...content} = row;assert.equal(content_sha256,sha(stableJson(content)));
      for (const key of ['nameEn','nameRu','descriptionEn','descriptionRu','category','subcategory','mechanics','provenance','admission']) assert.ok(Object.hasOwn(row,key),key);
      assert.ok(['accepted','reference','rejected'].includes(row.admission.status));
    }
  }
  assert.equal(count,manifest.counts.entities);
  const books = jsonl(path.join(first,'canonical-reference.jsonl'));
  assert.equal(books.length,110);
  for (const row of books) {
    assert.deepEqual(Object.keys(row).sort(),['entityKey','domain','slug','nameEn','nameRu','descriptionEn','descriptionRu','taxonomy','admission','source_content_sha256','content_sha256'].sort());
    assert.equal(row.admission.status,'reference');
  }
  const all = names.map(name=>fs.readFileSync(path.join(first,name),'utf8')).join('\n');
  assert.match(all,/Щит/u);assert.doesNotMatch(all,/PHB_2024_RUS\.pdf|aetherion_native_json|book_citation|\/home\/|\/tmp\//);
  assert.match(fs.readFileSync(path.join(first,'ATTRIBUTION.md'),'utf8'),/Petr Radilov \(OmnisGM\)/);
  assert.equal(fs.readFileSync(path.join(first,'index.csv'),'utf8')[0],'\ufeff');
  assert.equal(fs.readFileSync(path.join(first,'index.csv'),'utf8').trim().split('\r\n').length,count+1);
  assert.throws(()=>exportSrdReview(seed,first),/NEW_DIRECTORY_REQUIRED/);
  assert.equal(sha(fs.readFileSync(seed)),before);
});

test('recursive mechanics and compact provenance preserve rule values while discarding private envelopes', () => {
  const result = publicMechanics({savingThrows:{dex:4},damageDice:'2d8 + 3',nested:{rangeFt:60,
    raw:{text:'PRIVATE_CANARY'},upstream:'PRIVATE_CANARY',logs:['PRIVATE_CANARY'],commands:['PRIVATE_CANARY'],
    sourcePath:'/home/private/book.pdf',api_key:'PRIVATE_CANARY',privateData:'PRIVATE_CANARY'}});
  assert.deepEqual(result,{savingThrows:{dex:4},damageDice:'2d8 + 3',nested:{rangeFt:60}});
  for (const value of ['/home/private/book.pdf','file:///tmp/book','https://private.invalid/book','C:\\Users\\private\\book.pdf','api_key=private'])
    assert.throws(()=>publicMechanics({unexpected:value}),/UNSAFE_TEXT/);
  const provenance = compactSources({_sources:{x:{sourceId:'wotc-srd-5.2.1',sourceDocument:'srd-5.2.1',license:'CC-BY-4.0',
    evidence:{sourcePage:92,sourcePdfSha256:'a'.repeat(64),revision:'b'.repeat(40),raw:{text:'PRIVATE_CANARY'},upstream:{sourcePage:999},sourceUrl:'file:///home/private.pdf'}}},
    details:{sourceId:'local-ru-glossary',sourceDocument:'srd-5.2.1',page:92,path:'/tmp/private'}});
  assert.ok(provenance.some(row=>row.page===92&&row.pdfSha256==='a'.repeat(64)));
  assert.ok(provenance.some(row=>row.commit==='b'.repeat(40)));
  assert.ok(!provenance.some(row=>row.page===999));
  assert.doesNotMatch(JSON.stringify(provenance),/PRIVATE_CANARY|private|file:|\/tmp/);
});

test('isolated retained fixture proves native-only quarantine, new taxonomy reference and CSV formula safety', () => {
  const copy = path.join(directory,'membership-fixture.sqlite');fs.copyFileSync(seed,copy);
  const db = new Database(copy);
  db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');
  let omitted;
  try {
    const entities = db.prepare('SELECT * FROM entities WHERE active=1 ORDER BY entity_key').all().map(entityFromUnifiedRow);
    omitted = entities.shift();
    entities.push({entityKey:'rule_taxonomy:review-class',domain:'rule_taxonomy',slug:'review-class',
      nameEn:'=1+1',nameRu:'  =СУММ(1;1)',descEn:'A deliberately isolated public class reference.',descRu:'Изолированная справочная карточка класса для проверки экспорта.',
      category:'class',subcategory:'general',tags:[],costCp:null,weightLb:null,cr:null,rarity:null,environments:[],
      license:'CC-BY-4.0',rulesetTier:'RAW_SRD_5_2_1',mechanics:{level:1,raw:{text:'PRIVATE_CANARY'},upstream:{text:'PRIVATE_CANARY'}},
      provenance:{_sources:{review:{sourceId:'wotc-srd-5.2.1',sourceDocument:'srd-5.2.1',license:'CC-BY-4.0',evidence:{sourcePage:28,sourcePath:'/tmp/private-book',raw:'PRIVATE_CANARY'}}}}});
    replaceUnifiedProjection(db,entities);
    db.exec('CREATE TABLE retained_private_saves (payload TEXT)');
    db.prepare('INSERT INTO retained_private_saves VALUES (?)').run('PRIVATE_CANARY');
  } finally { db.close(); }
  const before = sha(fs.readFileSync(copy)), output = path.join(directory,'membership-export');
  exportSrdReview(copy,output);assert.equal(sha(fs.readFileSync(copy)),before);
  const row = jsonl(path.join(output,'entities.rule_taxonomy.jsonl')).find(row=>row.slug==='review-class');
  assert.equal(row.category,'class');assert.deepEqual(row.mechanics,{level:1});
  assert.deepEqual(row.admission,{status:'reference',issues:['NO_NATIVE_CONTRACT'],nativeIndexPresent:false});
  const quarantine = jsonl(path.join(output,'native-quarantine.jsonl'));
  assert.ok(quarantine.some(row=>row.slug===omitted.slug&&row.membership==='native_only'&&row.reasons.includes('NOT_IN_PUBLIC_ENTITIES')));
  assert.ok(quarantine.some(row=>row.slug==='review-class'&&row.membership==='entity_only'));
  const csv = fs.readFileSync(path.join(output,'index.csv'),'utf8');
  assert.match(csv,/"'=1\+1"/);assert.match(csv,/"'  =СУММ\(1;1\)"/u);
  const text = fs.readdirSync(output).map(name=>fs.readFileSync(path.join(output,name),'utf8')).join('\n');
  assert.doesNotMatch(text,/PRIVATE_CANARY|private-book|retained_private_saves/);
  for (const value of ['=2+2','+cmd','-1','@SUM(A1)',' \t=1','\n=1','\ttext','\ufeff@A']) assert.ok(csvCell(value).startsWith('"\''));
  assert.equal(csvCell('Щит, "обычный"'),'"Щит, ""обычный"""');
});

test('corrupt snapshot or unsafe public text fails before creating an output directory', () => {
  const corrupt = path.join(directory,'corrupt-fixture.sqlite');fs.copyFileSync(seed,corrupt);
  const db = new Database(corrupt);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');
  try {db.prepare("UPDATE entities SET desc_en='unhashed modification' WHERE entity_key=(SELECT min(entity_key) FROM entities)").run();} finally {db.close();}
  const output = path.join(directory,'corrupt-export');
  assert.throws(()=>exportSrdReview(corrupt,output),/digest mismatch/);
  assert.equal(fs.existsSync(output),false);
  const unsafe = path.join(directory,'unsafe-public-text-fixture.sqlite');fs.copyFileSync(seed,unsafe);
  const unsafeDb = new Database(unsafe);unsafeDb.pragma('journal_mode=PERSIST');unsafeDb.pragma('temp_store=MEMORY');
  try {
    const entities = unsafeDb.prepare('SELECT * FROM entities WHERE active=1 ORDER BY entity_key').all().map(entityFromUnifiedRow);
    entities[0].descEn='Private debug document: /home/private/book.pdf';
    replaceUnifiedProjection(unsafeDb,entities);
  } finally {unsafeDb.close();}
  const unsafeOutput = path.join(directory,'unsafe-public-text-export');
  assert.throws(()=>exportSrdReview(unsafe,unsafeOutput),/PUBLIC_EXPORT_UNSAFE_TEXT/);
  assert.equal(fs.existsSync(unsafeOutput),false);
  const missing = path.join(directory,'missing.sqlite');
  const result = spawnSync(process.execPath,[path.join(root,'scripts/export-srd-review.mjs'),missing,path.join(directory,'missing-export')],{encoding:'utf8'});
  assert.equal(result.status,1);assert.equal(fs.existsSync(missing),false);
  assert.doesNotMatch(result.stderr,/\/tmp\//);
});
