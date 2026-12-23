#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
import {AssistantPatchBatchSchema} from '../src/srd-unified/schema.ts';
import {detectRuTerminologyDrift,isValidCategory,isValidSubcategory,isValidBiome,looksUntranslatedEnglish} from '../src/srd-unified/taxonomy-engine.ts';
import {replaceUnifiedProjection,auditEntityGaps,unifiedEntityHash} from './merge-unified-srd.mjs';
import {ROLE_FIELDS,readUnifiedEntities,readApprovedEdits,sourceEntities,workerSnapshotFingerprint,workerEntityFingerprint} from './generate-assistant-tasks.mjs';

const JOURNAL_DDL=`CREATE TABLE IF NOT EXISTS assistant_patch_batches (
 batch_id TEXT PRIMARY KEY, snapshot_fingerprint TEXT NOT NULL, author TEXT NOT NULL, source TEXT NOT NULL,
 worker_role TEXT NOT NULL, payload_hash TEXT NOT NULL, applied_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assistant_field_edits (
 id INTEGER PRIMARY KEY AUTOINCREMENT, entity_key TEXT NOT NULL, field TEXT NOT NULL, source_base_hash TEXT NOT NULL,
 value_json TEXT NOT NULL, source_value_json TEXT NOT NULL, source_entity_json TEXT NOT NULL,
 author TEXT NOT NULL, source TEXT NOT NULL, worker_role TEXT NOT NULL, batch_id TEXT NOT NULL,
 UNIQUE(entity_key,field,source_base_hash,batch_id)
);`;
const hasTable=(db,name)=>!!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
const HASH=/^[a-f0-9]{64}$/;
const numericFootprint=text=>(String(text).match(/\d+(?:[.,]\d+)?/g)??[]).map(n=>n.replace(',','.')).sort();
function assertNumericTranslation(actual,source,identity){
 if(unifiedEntityHash(numericFootprint(actual))!==unifiedEntityHash(numericFootprint(source)))throw new RangeError(`Mechanical numbers changed in translation: ${identity}`);
}
function validateFields(entity,patch,role){
 const allowed=ROLE_FIELDS[role];if(!allowed)throw new RangeError('Unknown worker role');
 const fields=Object.keys(patch).filter(k=>!['entityKey','entityFingerprint'].includes(k));
 if(!fields.length)throw new RangeError(`Empty patch: ${entity.entityKey}`);
 for(const field of fields)if(!allowed.includes(field))throw new RangeError(`Role ${role} cannot change ${field}`);
 const next={...entity,...Object.fromEntries(fields.map(k=>[k,patch[k]]))};
 if(Object.hasOwn(patch,'nameRu')){
  if(looksUntranslatedEnglish(patch.nameRu,entity.nameEn))throw new RangeError(`Untranslated nameRu: ${entity.entityKey}`);
  assertNumericTranslation(patch.nameRu,entity.nameEn,`${entity.entityKey}.nameRu`);
 }
 if(Object.hasOwn(patch,'descRu')){
  if(looksUntranslatedEnglish(patch.descRu,entity.descEn))throw new RangeError(`Untranslated descRu: ${entity.entityKey}`);
  if(entity.descEn?.trim())assertNumericTranslation(patch.descRu,entity.descEn,`${entity.entityKey}.descRu`);
 }
 if(Object.hasOwn(patch,'nameRu')||Object.hasOwn(patch,'descRu')){
  const drift=detectRuTerminologyDrift(`${next.nameRu} ${next.descRu}`);
  if(drift.length)throw new RangeError(drift.map(d=>`Terminology drift ${d.code}: ${d.matched}`).join('; '));
 }
 if(Object.hasOwn(patch,'category')||Object.hasOwn(patch,'subcategory')){
  if(!isValidCategory(entity.domain,next.category))throw new RangeError(`Invalid category: ${entity.entityKey}`);
  if(!isValidSubcategory(entity.domain,next.category,next.subcategory))throw new RangeError(`Invalid subcategory: ${entity.entityKey}`);
 }
 for(const field of ['tags','environments'])if(Object.hasOwn(patch,field)){
  if(patch[field].some(v=>!v.trim()||v!==v.trim())||new Set(patch[field]).size!==patch[field].length)throw new RangeError(`Invalid ${field}`);
 }
 if(Object.hasOwn(patch,'environments')&&patch.environments.some(v=>!isValidBiome(v)))throw new RangeError(`Invalid biome: ${entity.entityKey}`);
 const changed=fields.filter(field=>unifiedEntityHash(entity[field])!==unifiedEntityHash(next[field]));
 if(!changed.length)throw new RangeError(`Patch has no changed fields: ${entity.entityKey}`);
 return {next,fields:changed};
}
/** No implicit production mutation: a real distinct original is mandatory. */
export function assertOfflineAssistantCopy(dbPath,offlineCopyOf){
 if(typeof offlineCopyOf!=='string'||!offlineCopyOf.trim())throw new RangeError('Explicit offlineCopyOf original database path required');
 const target=fs.realpathSync(dbPath),original=fs.realpathSync(offlineCopyOf);
 const targetStat=fs.lstatSync(dbPath),sourceStat=fs.statSync(original);
 if(!targetStat.isFile()||!sourceStat.isFile()||targetStat.isSymbolicLink())throw new RangeError('Offline databases must be regular non-symlink files');
 if(target===original||targetStat.dev===sourceStat.dev&&targetStat.ino===sourceStat.ino||targetStat.nlink!==1)throw new RangeError('Assistant patch target must be an isolated copy, not original or hardlink');
 return {target,original};
}
export function exportApprovedAssistantEdits(db){return readApprovedEdits(db);}
/** Pure overlay replay for imports. Only unchanged complete source entities qualify. */
export function replayApprovedAssistantEdits(merged,journal){
 const latest=new Map();for(const edit of journal){
  if(!ROLE_FIELDS[edit.workerRole]?.includes(edit.field)||!edit.author?.trim()||!edit.source?.trim()||!HASH.test(edit.sourceBaseHash)||unifiedEntityHash(edit.sourceEntity)!==edit.sourceBaseHash)throw new RangeError('Invalid approved assistant journal entry');
  latest.set(`${edit.entityKey}\0${edit.field}\0${edit.sourceBaseHash}`,edit);
 }
 let replayed=0,stale=0;const remaining=new Set(latest.keys());
 const result=merged.map(entity=>{
  const hash=unifiedEntityHash(entity),edits=[...latest.entries()].filter(([,j])=>j.entityKey===entity.entityKey);let next=structuredClone(entity);
  for(const [key,edit] of edits){remaining.delete(key);if(edit.sourceBaseHash!==hash){stale++;continue;}
   const patch={entityKey:entity.entityKey,[edit.field]:edit.value};
   // Joint category+subcategory edits must validate together.
   const sameRole=edits.filter(([,j])=>j.sourceBaseHash===hash&&j.workerRole===edit.workerRole);
   const combined={entityKey:entity.entityKey,...Object.fromEntries(sameRole.map(([,j])=>[j.field,j.value]))};
   validateFields(entity,combined,edit.workerRole);next={...next,...Object.fromEntries(Object.entries(patch).filter(([k])=>k!=='entityKey'))};replayed++;
  }
  return next;
 });
 return {merged:result,replayed,stale:stale+remaining.size};
}
export function applyAssistantPatchFile({dbPath,patchPath,offlineCopyOf}){
 let batch,db;
 try{
  batch=AssistantPatchBatchSchema.parse(JSON.parse(fs.readFileSync(patchPath,'utf8')));
  if(!batch.author?.trim()||!batch.source?.trim()||!HASH.test(batch.snapshotFingerprint??''))throw new RangeError('Patch requires author, source and snapshotFingerprint');
  const paths=assertOfflineAssistantCopy(dbPath,offlineCopyOf);
  const sourceDb=new Database(paths.original,{readonly:true,fileMustExist:true});let sourceFingerprint;
  try{sourceFingerprint=workerSnapshotFingerprint(sourceEntities(readUnifiedEntities(sourceDb),readApprovedEdits(sourceDb)));}finally{sourceDb.close();}
  db=new Database(paths.target,{fileMustExist:true});db.pragma('journal_mode = PERSIST');db.pragma('temp_store = MEMORY');db.pragma('foreign_keys = ON');db.pragma('synchronous = FULL');
  if(db.pragma('foreign_keys',{simple:true})!==1)throw new Error('Foreign keys disabled for assistant patch copy');
  const apply=db.transaction(()=>{
   assertOfflineAssistantCopy(dbPath,offlineCopyOf);
   if(hasTable(db,'assistant_patch_batches')&&db.prepare('SELECT 1 FROM assistant_patch_batches WHERE batch_id=?').get(batch.batchId))throw new RangeError('Assistant batch replay rejected');
   const entities=readUnifiedEntities(db),journal=readApprovedEdits(db),sources=sourceEntities(entities,journal),fingerprint=workerSnapshotFingerprint(sources);
   if(!entities.length)throw new RangeError('Empty source corpus cannot accept assistant patches');
   if(fingerprint!==batch.snapshotFingerprint||fingerprint!==sourceFingerprint)throw new RangeError('Stale or unrelated source snapshot');
   const sourceMap=new Map(sources.map(e=>[e.entityKey,e])),byKey=new Map(entities.map(e=>[e.entityKey,e])),pending=[];const seen=new Set();
   for(const patch of batch.patches){
    if(seen.has(patch.entityKey))throw new RangeError('Duplicate entity patch');seen.add(patch.entityKey);
    const entity=byKey.get(patch.entityKey);if(!entity)throw new RangeError(`Unknown entityKey: ${patch.entityKey}`);
    const sourceEntity=sourceMap.get(patch.entityKey);
    if(!HASH.test(patch.entityFingerprint??'')||workerEntityFingerprint(entity,sourceEntity,batch.workerRole)!==patch.entityFingerprint)throw new RangeError(`Stale entity fields: ${patch.entityKey}`);
    const {next,fields}=validateFields(entity,patch,batch.workerRole);byKey.set(patch.entityKey,next);
    for(const field of fields)pending.push({entityKey:patch.entityKey,field,sourceEntity,sourceBaseHash:unifiedEntityHash(sourceEntity),sourceValue:sourceEntity[field],value:next[field]});
   }
   // No write occurs before every batch member has passed validation.
   db.exec(JOURNAL_DDL);const updated=entities.map(e=>byKey.get(e.entityKey));
   replaceUnifiedProjection(db,updated);
   db.prepare('INSERT INTO assistant_patch_batches(batch_id,snapshot_fingerprint,author,source,worker_role,payload_hash,applied_at) VALUES (?,?,?,?,?,?,?)').run(batch.batchId,fingerprint,batch.author,batch.source,batch.workerRole,unifiedEntityHash(batch),new Date().toISOString());
   const insert=db.prepare('INSERT INTO assistant_field_edits(entity_key,field,source_base_hash,value_json,source_value_json,source_entity_json,author,source,worker_role,batch_id) VALUES (?,?,?,?,?,?,?,?,?,?)');
   for(const p of pending)insert.run(p.entityKey,p.field,p.sourceBaseHash,JSON.stringify(p.value),JSON.stringify(p.sourceValue),JSON.stringify(p.sourceEntity),batch.author,batch.source,batch.workerRole,batch.batchId);
   return {applied:true,batchId:batch.batchId,patchedCount:batch.patches.length,remainingGaps:updated.flatMap(auditEntityGaps).length,sourceFingerprint:fingerprint};
  });
  return apply.immediate();
 }catch(error){return {applied:false,batchId:batch?.batchId??null,errors:[error.message]};}
 finally{db?.close();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=Object.fromEntries(process.argv.slice(2).map(a=>{const index=a.indexOf('=');return [a.slice(2,index),a.slice(index+1)];}));
 if(!args.db||!args.patch||!args['offline-copy-of'])throw new Error('Explicit --db=copy --patch=file --offline-copy-of=original required');
 const result=applyAssistantPatchFile({dbPath:path.resolve(args.db),patchPath:path.resolve(args.patch),offlineCopyOf:path.resolve(args['offline-copy-of'])});console.log(JSON.stringify(result,null,2));if(!result.applied)process.exitCode=1;
}
