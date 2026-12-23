#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
import {auditEntityGaps,unifiedEntityHash,entityFromUnifiedRow} from './merge-unified-srd.mjs';

const compare=(a,b)=>a<b?-1:a>b?1:0;
export const ROLE_FIELDS=Object.freeze({translator_ru:Object.freeze(['nameRu','descRu']),categorizer:Object.freeze(['category','subcategory','tags','environments']),rules_enricher:Object.freeze(['descEn'])});
export function readUnifiedEntities(db){
 const columns=db.prepare('PRAGMA table_info(entities)').all();
 const active=columns.some(c=>c.name==='active')?' WHERE active = 1':'';
 return db.prepare(`SELECT * FROM entities${active} ORDER BY entity_key`).all().map(entityFromUnifiedRow);
}
export function readApprovedEdits(db){
 if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='assistant_field_edits'").get())return [];
 return db.prepare('SELECT * FROM assistant_field_edits ORDER BY id').all().map(r=>({entityKey:r.entity_key,field:r.field,sourceBaseHash:r.source_base_hash,value:JSON.parse(r.value_json),sourceValue:JSON.parse(r.source_value_json),sourceEntity:JSON.parse(r.source_entity_json),author:r.author,source:r.source,workerRole:r.worker_role,batchId:r.batch_id}));
}
export function sourceEntities(entities,journal){
 return entities.map(entity=>{
  const candidates=journal.filter(j=>j.entityKey===entity.entityKey);
  // Restore only a verifiable complete source baseline. Different roles may
  // have edited different fields in consecutive dispatch batches.
  const hashes=[...new Set(candidates.map(j=>j.sourceBaseHash))];
  for(const hash of hashes){
   const edits=candidates.filter(j=>j.sourceBaseHash===hash),original=edits[0].sourceEntity;
   if(unifiedEntityHash(original)!==hash)throw new Error('Invalid assistant source baseline');
   const latest=new Map(edits.map(j=>[j.field,j]));
   const restored=structuredClone(entity);let matches=true;
   for(const [field,j] of latest){if(unifiedEntityHash(entity[field])!==unifiedEntityHash(j.value)){matches=false;break;}restored[field]=structuredClone(original[field]);}
   if(matches&&unifiedEntityHash(restored)===hash)return restored;
  }
  return structuredClone(entity);
 });
}
export function workerSnapshotFingerprint(entities){return unifiedEntityHash([...entities].sort((a,b)=>compare(a.entityKey,b.entityKey)));}
export function workerEntityFingerprint(entity,sourceEntity,role){
 const allowed=ROLE_FIELDS[role];if(!allowed)throw new RangeError(`Unsupported worker role: ${role}`);
 return unifiedEntityHash({entityKey:entity.entityKey,sourceBaseHash:unifiedEntityHash(sourceEntity),fields:Object.fromEntries(allowed.map(field=>[field,entity[field]]))});
}
export function generateAssistantTasks({dbPath,outDir,batchSize=20}){
 if(!Number.isSafeInteger(batchSize)||batchSize<1||batchSize>1000)throw new RangeError('Invalid batchSize');
 const db=new Database(dbPath,{readonly:true,fileMustExist:true});let entities,journal;
 try{entities=readUnifiedEntities(db);journal=readApprovedEdits(db);}finally{db.close();}
 const sources=sourceEntities(entities,journal),sourceMap=new Map(sources.map(e=>[e.entityKey,e]));
 const fingerprint=workerSnapshotFingerprint(sources),gaps=entities.flatMap(auditEntityGaps);
 const roleGroups=new Map(Object.keys(ROLE_FIELDS).sort().map(role=>[role,new Map()]));
 for(const gap of gaps){
  const group=roleGroups.get(gap.workerRole);if(!group)throw new RangeError(`Unsupported gap worker role: ${gap.workerRole}`);
  const entity=entities.find(e=>e.entityKey===gap.entityKey);if(!entity)throw new Error('Gap refers to missing entity');
  if(!group.has(entity.entityKey))group.set(entity.entityKey,{...structuredClone(entity),entityFingerprint:workerEntityFingerprint(entity,sourceMap.get(entity.entityKey),gap.workerRole),sourceBaseHash:unifiedEntityHash(sourceMap.get(entity.entityKey)),gaps:[]});
  group.get(entity.entityKey).gaps.push({code:gap.gapCode,severity:gap.severity,detail:gap.detail});
 }
 fs.mkdirSync(outDir,{recursive:true});const batches=[],lines=['# План задач помощникам','',`Источник: ${fingerprint}`,`Сущностей: ${entities.length}; пробелов: ${gaps.length}.`,''];
 for(const [role,group] of roleGroups){const items=[...group.values()].sort((a,b)=>compare(a.entityKey,b.entityKey));
  for(let i=0;i<items.length;i+=batchSize){const slice=items.slice(i,i+batchSize);for(const item of slice)item.gaps.sort((a,b)=>compare(`${a.code}:${a.detail}`,`${b.code}:${b.detail}`));
   const dispatchHash=unifiedEntityHash({fingerprint,role,items:slice}).slice(0,16),batchId=`batch-${role}-${dispatchHash}`;
   const batch={batchId,workerRole:role,requiredLicense:'CC-BY-4.0',snapshotFingerprint:fingerprint,allowedFields:ROLE_FIELDS[role],entityCount:slice.length,instructions:'Offline review only. Preserve mechanical numbers and original source. Supply verified evidence in source. Change only allowed fields; no mechanics, costs or invented unknowns.',items:slice,patchTemplate:{batchId,workerRole:role,licenseConfirmation:'CC-BY-4.0',snapshotFingerprint:fingerprint,author:'',source:'',patches:slice.map(item=>({entityKey:item.entityKey,entityFingerprint:item.entityFingerprint}))}};
   const file=path.join(outDir,`${batchId}.json`),body=JSON.stringify(batch,null,2)+'\n';
   if(fs.existsSync(file)&&fs.readFileSync(file,'utf8')!==body)throw new Error('Refusing to overwrite different retained dispatch');
   if(!fs.existsSync(file))fs.writeFileSync(file,body,{flag:'wx'});
   batches.push({batchId,role,count:slice.length,file});lines.push(`- ${path.basename(file)}: ${slice.length}`);
  }
 }
 if(!entities.length)lines.push('Нет сущностей: полнота не подтверждена.');else if(!gaps.length)lines.push('Проверенные текущие строки не имеют известных пробелов; полнота корпуса требует отдельного подтверждения.');
 const planHash=unifiedEntityHash({fingerprint,batches:batches.map(({batchId,role,count})=>({batchId,role,count}))}).slice(0,16);
 const planPath=path.join(outDir,`DISPATCH-PLAN-${planHash}-RU.md`),body=lines.join('\n')+'\n';
 if(!fs.existsSync(planPath))fs.writeFileSync(planPath,body,{flag:'wx'});
 return {totalGapRows:gaps.length,entityCount:entities.length,snapshotFingerprint:fingerprint,batches,planPath};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=Object.fromEntries(process.argv.slice(2).map(a=>{const index=a.indexOf('=');return [a.slice(2,index),a.slice(index+1)];}));
 if(!args.db||!args.out)throw new Error('Explicit --db= and --out= required');
 console.log(JSON.stringify(generateAssistantTasks({dbPath:path.resolve(args.db),outDir:path.resolve(args.out),batchSize:Number(args.batchSize??20)}),null,2));
}
