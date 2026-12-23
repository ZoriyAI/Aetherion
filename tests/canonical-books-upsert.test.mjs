import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
import Database from 'better-sqlite3';
import {upsertCanonicalBooks,importCanonicalBooksJson,ensureCanonicalBooksSchema} from '../scripts/import-canonical-books-json.mjs';
import {readCanonicalBooksSource,canonicalBookPayloadHash,canonicalBookProjection,canonicalBookRecordHash,assertCanonicalBooksIntegrity} from '../src/srd-adapter/books-integrity.ts';
const ROOT=fileURLToPath(new URL('../',import.meta.url));
const script=path.join(ROOT,'scripts/import-canonical-books-json.mjs');
const bundle=readCanonicalBooksSource();
function fresh(){const directory=fs.mkdtempSync(path.join(os.tmpdir(),'aetherion-book-source-test-')),filename=path.join(directory,'books.sqlite'),db=new Database(filename);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');return {directory,filename,db};}
function snapshot(db){return JSON.stringify(db.prepare('SELECT * FROM aetherion_native_entities ORDER BY entity_key').all());}
function assertRejectedWithoutChanges(db,action,pattern){const before=snapshot(db);assert.throws(action,pattern);assert.equal(snapshot(db),before);}

test('real 110 immutable source facts: 3 lower replacements +107 inserts; repeat110 skips; downgrade1 protected',()=>{
 const {db}=fresh();
 try{
  ensureCanonicalBooksSchema(db);
  const columns=Object.keys(canonicalBookProjection(bundle.records[0])).concat('updated_at');
  const seed=db.prepare(`INSERT INTO aetherion_native_entities(${columns.join(',')}) VALUES (${columns.map(column=>'@'+column).join(',')})`);
  for(const key of ['spell:healing-word','monster:goblin','rule:bastion-event-99-100']){
   const record=bundle.records.find(record=>record.entity_key===key);assert.ok(record,key);
   seed.run({...canonicalBookProjection(record),source_system:'open5e-v2',source_priority:50,aetherion_native_json:'{"legacy":true}',raw_json:'{}',content_hash:'bad-legacy-hash',record_hash:'legacy',updated_at:'2026-01-01T00:00:00Z'});
  }
  db.exec("CREATE TABLE unrelated_source(id TEXT PRIMARY KEY,value TEXT);INSERT INTO unrelated_source VALUES('keep','unchanged');");
  const first=upsertCanonicalBooks(db,bundle);
  assert.equal(first.stats.totalInBundle,110);assert.equal(first.stats.overwrittenLowerPriority,3);assert.equal(first.stats.inserted,107);assert.equal(first.stats.changedRows,110);
  assert.equal(first.referenceOnly,true);assert.equal(assertCanonicalBooksIntegrity(db).recordCount,110);
  const before=snapshot(db),second=upsertCanonicalBooks(db,bundle);
  assert.equal(second.stats.inserted,0);assert.equal(second.stats.overwrittenLowerPriority,0);assert.equal(second.stats.updatedSamePriority,0);assert.equal(second.stats.unchangedSkipped,110);assert.equal(second.stats.changedRows,0);assert.equal(snapshot(db),before);
  const downgraded={...structuredClone(bundle.records.find(record=>record.entity_key==='rule:bastion-event-99-100')),source_system:'open5e-v2',source_priority:50,payload:{id:'bastion-event-99-100',eventKey:'wrong-again'}};
  downgraded.content_hash=canonicalBookPayloadHash(downgraded.payload);
  const third=upsertCanonicalBooks(db,{records:[downgraded]});assert.equal(third.stats.protectedHigherPriority,1);assert.equal(third.stats.changedRows,0);assert.equal(snapshot(db),before);
  assert.equal(db.prepare('SELECT value FROM unrelated_source').get().value,'unchanged');
  const rawLight=db.prepare("SELECT raw_json,name_ru,admission_status FROM aetherion_native_entities WHERE entity_key='rule:light'").get();assert.equal(rawLight.name_ru,'Свет');assert.equal(JSON.parse(rawLight.raw_json).name_ru,'Свет');assert.equal(rawLight.admission_status,'reference');
 }finally{db.close();}
});

test('actual supplied hash covers payload only; complete immutable fact proof rejects metadata, priority and self-signed payload tampering',()=>{
 const {db}=fresh();
 try{
  upsertCanonicalBooks(db,bundle);
  assert.equal(bundle.records.filter(record=>canonicalBookPayloadHash(record.payload)===record.content_hash).length,110);
  const original=bundle.records[0],renamed={...original,name_ru:'Подменённое имя'};
  assert.equal(canonicalBookPayloadHash(renamed.payload),original.content_hash);assert.notEqual(canonicalBookRecordHash(renamed),canonicalBookRecordHash(original));
  for(const mutate of [
   record=>record.name_ru='Подмена',record=>record.book_citation={edition:'false',books:['unverified']},record=>record.taxonomy={l1:'wrong'},
   record=>record.content_hash='f'.repeat(64),record=>record.source_priority=1000,
   record=>{record.payload={...record.payload,level:9};record.content_hash=canonicalBookPayloadHash(record.payload);},
  ]){
   const changed=structuredClone(bundle);mutate(changed.records[0]);assertRejectedWithoutChanges(db,()=>upsertCanonicalBooks(db,changed),/FORGED|IMMUTABLE/);
  }
  const forgedSource={...original,source_system:'open5e-v2',source_priority:1000};
  assertRejectedWithoutChanges(db,()=>upsertCanonicalBooks(db,{records:[forgedSource]}),/PRIORITY_FORGED/);
  const forgedTable=structuredClone(bundle);forgedTable.source_priority_table['open5e-v2']=10000;assertRejectedWithoutChanges(db,()=>upsertCanonicalBooks(db,forgedTable),/PRIORITY_TABLE_FORGED/);
  assertRejectedWithoutChanges(db,()=>upsertCanonicalBooks(db,{records:[...bundle.records,bundle.records[0]]}),/DUPLICATE/);
 }finally{db.close();}
});

test('read-only integrity and same-priority upsert detect changed full hashes and stored source facts',()=>{
 const {filename,db}=fresh();
 try{upsertCanonicalBooks(db,bundle);}finally{db.close();}
 const probe=new Database(filename);
 try{
  probe.pragma('journal_mode=PERSIST');
  probe.prepare("UPDATE aetherion_native_entities SET record_hash=? WHERE entity_key=?").run('0'.repeat(64),bundle.records[0].entity_key);
  assert.throws(()=>assertCanonicalBooksIntegrity(probe),/STORED_FACT_CONFLICT/);
  assertRejectedWithoutChanges(probe,()=>upsertCanonicalBooks(probe,bundle),/STORED_FACT_CONFLICT/);
  const record=bundle.records[0];probe.prepare('UPDATE aetherion_native_entities SET record_hash=?,aetherion_native_json=? WHERE entity_key=?').run(canonicalBookRecordHash(record),JSON.stringify({...record.payload,wrong:true}),record.entity_key);
  assert.throws(()=>assertCanonicalBooksIntegrity(probe),/STORED_FACT_CONFLICT/);
  assertRejectedWithoutChanges(probe,()=>upsertCanonicalBooks(probe,bundle),/STORED_FACT_CONFLICT/);
 }finally{probe.close();}
 const readonly=new Database(filename,{readonly:true});try{assert.throws(()=>assertCanonicalBooksIntegrity(readonly),/STORED_FACT_CONFLICT/);}finally{readonly.close();}
});

test('caller transaction rolls back references; CLI supports offline copies, any cwd and zero-write repeat',()=>{
 const {filename,directory,db}=fresh();
 try{
  assert.throws(()=>db.transaction(()=>{upsertCanonicalBooks(db,bundle);throw new Error('CALLER_FAILED');})(),/CALLER_FAILED/);
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name='aetherion_native_entities'").get().n,0);
  db.exec('CREATE TABLE marker(value TEXT)');
 }finally{db.close();}
 const args=[script,'--db',filename,'--json',fileURLToPath(new URL('../data/aetherion-canonical-books2024.json',import.meta.url)),'--report-out',path.join(directory,'import-report.json')];
 const first=JSON.parse(execFileSync(process.execPath,args,{cwd:os.tmpdir(),encoding:'utf8'}));assert.equal(first.stats.inserted,110);
 const before=fs.readFileSync(filename),second=JSON.parse(execFileSync(process.execPath,args,{cwd:'/',encoding:'utf8'}));assert.equal(second.stats.changedRows,0);assert.equal(second.stats.unchangedSkipped,110);assert.deepEqual(fs.readFileSync(filename),before);
 const link=path.join(directory,'linked.sqlite');fs.symlinkSync(filename,link);const refused=spawnSync(process.execPath,[script,'--db',link],{encoding:'utf8'});assert.equal(refused.status,1);assert.match(refused.stderr,/SYMLINK_FORBIDDEN/);
 const readonly=new Database(filename,{readonly:true});try{const evidence=assertCanonicalBooksIntegrity(readonly);assert.equal(evidence.payloadHashesVerified,110);assert.equal(evidence.recordHashesVerified,110);}finally{readonly.close();}
});
