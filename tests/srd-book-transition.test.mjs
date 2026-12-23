import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import Database from 'better-sqlite3';
import {ensureCanonicalBooksSchema,upsertCanonicalBooks} from '../scripts/import-canonical-books-json.mjs';
import {CANONICAL_BOOKS_V1_TO_V2,assertCanonicalBookV1ToV2Transition} from '../scripts/srd-book-transition.mjs';
import {CANONICAL_BOOKS_SOURCE_SHA256,readCanonicalBooksSource,canonicalBookJson,canonicalBookProjection,canonicalBookPayloadHash,canonicalBookRecordHash,assertCanonicalBookRow,assertCanonicalBooksIntegrity} from '../src/srd-adapter/books-integrity.ts';

// The pinned historical blob also works in a release archive and a shallow checkout.
const oldBytes=fs.readFileSync(new URL('./fixtures/canonical-books-alpha5.json',import.meta.url));
const oldBundle=JSON.parse(oldBytes),current=readCanonicalBooksSource();
const oldByKey=new Map(oldBundle.records.map(record=>[record.entity_key,record]));
const newByKey=new Map(current.records.map(record=>[record.entity_key,record]));
const changed=current.records.filter(record=>canonicalBookJson(canonicalBookProjection(record))!==canonicalBookJson(canonicalBookProjection(oldByKey.get(record.entity_key))));
const timestamp='2026-01-01T00:00:00.000Z';
const row=record=>({...canonicalBookProjection(record),updated_at:timestamp});
function fresh(records=oldBundle.records){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'aetherion-book-transition-')),filename=path.join(directory,'books.sqlite'),db=new Database(filename);
 db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');ensureCanonicalBooksSchema(db);
 const columns=Object.keys(row(records[0]));
 const statement=db.prepare(`INSERT INTO aetherion_native_entities(${columns.join(',')}) VALUES (${columns.map(column=>'@'+column).join(',')})`);
 db.transaction(()=>{for(const record of records)statement.run(row(record));})();
 db.exec("CREATE TABLE transition_sentinel(id INTEGER PRIMARY KEY,value TEXT);INSERT INTO transition_sentinel VALUES(1,'preserve-other-tables');");
 return {directory,filename,db};
}
const snapshot=db=>JSON.stringify(db.prepare('SELECT * FROM aetherion_native_entities ORDER BY entity_key').all());
function replaceFixtureRow(db,record){
 const projection=row(record),columns=Object.keys(projection).filter(column=>column!=='entity_key');
 db.prepare(`UPDATE aetherion_native_entities SET ${columns.map(column=>`${column}=@${column}`).join(',')} WHERE entity_key=@entity_key`).run(projection);
}

test('allowlist reproduces all 110 exact git v1 projections and reviewed v2 targets',()=>{
 assert.equal(CANONICAL_BOOKS_V1_TO_V2.fromCommit,'818a7b0e52ec147641ba436b9aecf580bcb1ab85');
 assert.equal(createHash('sha1').update('blob '+oldBytes.length+'\0').update(oldBytes).digest('hex'),CANONICAL_BOOKS_V1_TO_V2.fromBlob);
 assert.equal(createHash('sha256').update(oldBytes).digest('hex'),CANONICAL_BOOKS_V1_TO_V2.fromSourceSha256);
 assert.equal(CANONICAL_BOOKS_SOURCE_SHA256,CANONICAL_BOOKS_V1_TO_V2.toSourceSha256);
 assert.equal(oldBundle.records.length,110);assert.equal(current.records.length,110);assert.equal(changed.length,44);
 assert.deepEqual([...oldByKey.keys()].sort(),[...newByKey.keys()].sort());
 for(const record of oldBundle.records){
  assert.equal(canonicalBookPayloadHash(record.payload),record.content_hash);
  assertCanonicalBookRow(row(record),record);
  const proof=assertCanonicalBookV1ToV2Transition(row(record),newByKey.get(record.entity_key));
  assert.equal(proof.entity_key,record.entity_key);assert.equal(proof.previousRecordHash,canonicalBookRecordHash(record));
 }
});

test('real importer transitions 44 exact v1 rows, keeps 66 and repeats with zero writes',()=>{
 const {db,filename}=fresh();
 try{
  assert.throws(()=>assertCanonicalBooksIntegrity(db),/CANONICAL_STORED_FACT_CONFLICT/);
  const result=upsertCanonicalBooks(db,current);
  assert.equal(result.stats.updatedSamePriority,44);assert.equal(result.stats.unchangedSkipped,66);
  assert.equal(result.stats.changedRows,44);assert.equal(result.stats.inserted,0);assert.equal(result.stats.overwrittenLowerPriority,0);
  assert.equal(result.transitionedKeys.length,44);assert.deepEqual(result.sourceTransition,CANONICAL_BOOKS_V1_TO_V2);
  assert.deepEqual(result.transitionedKeys.map(entry=>entry.entity_key).sort(),changed.map(record=>record.entity_key).sort());
  assert.equal(db.prepare('SELECT count(*) n FROM aetherion_native_entities').get().n,110);
  assert.equal(db.prepare('SELECT value FROM transition_sentinel').get().value,'preserve-other-tables');
  for(const record of current.records){
   const stored=db.prepare('SELECT * FROM aetherion_native_entities WHERE entity_key=?').get(record.entity_key);assertCanonicalBookRow(stored,record);
   if(!changed.some(change=>change.entity_key===record.entity_key))assert.equal(stored.updated_at,timestamp);
  }
  assert.equal(assertCanonicalBooksIntegrity(db).recordCount,110);
  const before=snapshot(db),bytesBefore=fs.readFileSync(filename),repeat=upsertCanonicalBooks(db,current);
  assert.equal(repeat.stats.unchangedSkipped,110);assert.equal(repeat.stats.changedRows,0);assert.equal(repeat.stats.updatedSamePriority,0);
  assert.deepEqual(repeat.transitionedKeys,[]);assert.equal(repeat.sourceTransition,null);assert.equal(snapshot(db),before);assert.deepEqual(fs.readFileSync(filename),bytesBefore);
 }finally{db.close();}
});

test('every stored projection column is validated; no partial old-field match is sufficient',()=>{
 const previous=oldByKey.get(changed.at(-1).entity_key),next=newByKey.get(previous.entity_key),original=row(previous);
 for(const column of Object.keys(canonicalBookProjection(previous))){
  const tampered={...original,[column]:typeof original[column]==='number'?original[column]+1:original[column]+'-forged'};
  assert.throws(()=>assertCanonicalBookV1ToV2Transition(tampered,next),/CANONICAL_STORED_FACT_CONFLICT/,column);
 }
 const reordered=Object.fromEntries(Object.entries(previous).reverse()),reorderedRow=row(reordered);
 assert.equal(canonicalBookRecordHash(reordered),canonicalBookRecordHash(previous));
 assertCanonicalBookRow(reorderedRow,reordered);
 assert.throws(()=>assertCanonicalBookV1ToV2Transition(reorderedRow,next),/transition_v1_projection/);
 const forgedTarget={...next,short_hint_ru:next.short_hint_ru+' Подмена.'};
 assert.throws(()=>assertCanonicalBookV1ToV2Transition(original,forgedTarget),/transition_target/);
 assert.throws(()=>assertCanonicalBookV1ToV2Transition(original,{...next,entity_key:'rule:not-in-snapshot'}),/transition_target/);
});

test('self-signed legacy changes remain rejected atomically after earlier eligible decisions',()=>{
 const {db}=fresh();
 try{
  const original=oldByKey.get(changed.at(-1).entity_key);
  for(const mutate of [
   record=>record.name_ru+=' Подмена',
   record=>record.short_hint_en+=' Forged.',
   record=>record.taxonomy={...record.taxonomy,unreviewed:true},
   record=>record.book_citation={...record.book_citation,unreviewed:true},
   record=>{record.payload={...record.payload,unreviewed:true};record.content_hash=canonicalBookPayloadHash(record.payload);},
  ]){
   const forged=structuredClone(original);mutate(forged);replaceFixtureRow(db,forged);
   assertCanonicalBookRow(db.prepare('SELECT * FROM aetherion_native_entities WHERE entity_key=?').get(forged.entity_key),forged);
   const before=snapshot(db),bytesBefore=fs.readFileSync(db.name);
   assert.throws(()=>upsertCanonicalBooks(db,current),/CANONICAL_STORED_FACT_CONFLICT/);
   assert.equal(snapshot(db),before);assert.deepEqual(fs.readFileSync(db.name),bytesBefore);
   assert.equal(db.prepare('SELECT value FROM transition_sentinel').get().value,'preserve-other-tables');
   replaceFixtureRow(db,original);
  }
 }finally{db.close();}
});

test('mixed current/old rows upgrade only exact old facts; forged input and caller rollback remain strict',()=>{
 const selected=new Set(changed.slice(0,7).map(record=>record.entity_key));
 const {db}=fresh(oldBundle.records.map(record=>selected.has(record.entity_key)?newByKey.get(record.entity_key):record));
 try{
  const before=snapshot(db);
  const bad=structuredClone(current);bad.records[0].short_hint_ru+=' Подмена';
  assert.throws(()=>upsertCanonicalBooks(db,bad),/BOOK_IMMUTABLE_SOURCE_CONFLICT/);assert.equal(snapshot(db),before);
  assert.throws(()=>upsertCanonicalBooks(db,oldBundle),/FORGED|IMMUTABLE_SOURCE_CONFLICT/);assert.equal(snapshot(db),before);
  assert.throws(()=>db.transaction(()=>{const result=upsertCanonicalBooks(db,current);assert.equal(result.stats.updatedSamePriority,37);throw new Error('CALLER_ABORT');})(),/CALLER_ABORT/);
  assert.equal(snapshot(db),before);
  const result=upsertCanonicalBooks(db,current);assert.equal(result.stats.updatedSamePriority,37);assert.equal(result.stats.unchangedSkipped,73);assert.equal(assertCanonicalBooksIntegrity(db).recordCount,110);
  const target=changed[0],forged=structuredClone(target);forged.payload={...forged.payload,unreviewed:true};forged.content_hash=canonicalBookPayloadHash(forged.payload);replaceFixtureRow(db,forged);
  const forgedBefore=snapshot(db);assert.throws(()=>upsertCanonicalBooks(db,current),/CANONICAL_STORED_FACT_CONFLICT/);assert.equal(snapshot(db),forgedBefore);
 }finally{db.close();}
});
