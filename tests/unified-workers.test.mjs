import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {mergeIncomingRecords,writeUnifiedDatabase,unifiedEntityHash,auditEntityGaps} from '../scripts/merge-unified-srd.mjs';
import {generateAssistantTasks,readUnifiedEntities,workerSnapshotFingerprint,sourceEntities,readApprovedEdits} from '../scripts/generate-assistant-tasks.mjs';
import {applyAssistantPatchFile,exportApprovedAssistantEdits,replayApprovedAssistantEdits} from '../scripts/apply-assistant-patches.mjs';

function fixture(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aetherion-unified-workers-'));
 const raw=[
  {sourceId:'open5e-v2',sourceDocument:'srd-2024',license:'CC-BY-4.0',domain:'gear',slug:'fixture-bottle',nameEn:'Fixture Bottle',descEn:'A retained fixture stores equipment.',category:'unknown',mechanics:{fixture:true}},
  {sourceId:'open5e-v2',sourceDocument:'srd-2024',license:'CC-BY-4.0',domain:'monster',slug:'fixture-guardian',nameEn:'Fixture Guardian',nameRu:'Fixture Guardian',descEn:'A retained fixture guards the forest.',descRu:'Тестовый страж совершает бросок спасения.',category:'construct',cr:1,mechanics:{fixture:true}},
  {sourceId:'open5e-v2',sourceDocument:'srd-2024',license:'CC-BY-4.0',domain:'spell',slug:'fixture-light',nameEn:'Fixture Light',nameRu:'Тестовый свет',descEn:'',descRu:'',mechanics:{level:0,fixture:true}},
 ];
 const {merged,rejected}=mergeIncomingRecords(raw);assert.equal(rejected.length,0);
 const built=writeUnifiedDatabase({outDir:path.join(dir,'original'),merged,rejected});
 const copy=path.join(dir,'offline.sqlite');fs.copyFileSync(built.dbPath,copy);
 const tasks=generateAssistantTasks({dbPath:copy,outDir:path.join(dir,'tasks'),batchSize:10});
 return {dir,raw,merged,built,copy,tasks};
}
function entities(file){const db=new Database(file,{readonly:true});try{return readUnifiedEntities(db);}finally{db.close();}}
function patch(f,role,changes,index=0){
 const task=JSON.parse(fs.readFileSync(f.tasks.batches.filter(b=>b.role===role)[index].file,'utf8'));
 const batch={...task.patchTemplate,author:'Isolated test reviewer',source:'retained:test-fixture',patches:task.items.filter(i=>Object.hasOwn(changes,i.entityKey)).map(i=>({entityKey:i.entityKey,entityFingerprint:i.entityFingerprint,...changes[i.entityKey]}))};
 const patchPath=path.join(f.dir,`${batch.batchId}-${fs.readdirSync(f.dir).length}.json`);fs.writeFileSync(patchPath,JSON.stringify(batch));return {batch,patchPath};
}
const apply=(f,p)=>applyAssistantPatchFile({dbPath:f.copy,patchPath:p.patchPath,offlineCopyOf:f.built.dbPath});

test('seven known gap types generate deterministic role batches and bound patch templates',()=>{
 const f=fixture(),gaps=f.merged.flatMap(auditEntityGaps),codes=new Set(gaps.map(g=>g.gapCode));
 for(const code of ['MISSING_RU_NAME','UNTRANSLATED_RU_NAME','MISSING_EN_DESCRIPTION','MISSING_RU_DESCRIPTION','TERMINOLOGY_DRIFT_RU','MISSING_CATEGORY','MISSING_BIOME_OR_METADATA'])assert.ok(codes.has(code),code);
 const second=generateAssistantTasks({dbPath:f.copy,outDir:path.join(f.dir,'tasks2'),batchSize:10});
 assert.deepEqual(second.batches.map(b=>({role:b.role,id:b.batchId})),f.tasks.batches.map(b=>({role:b.role,id:b.batchId})));
 for(let i=0;i<second.batches.length;i++)assert.equal(fs.readFileSync(second.batches[i].file,'utf8'),fs.readFileSync(f.tasks.batches[i].file,'utf8'));
 assert.equal(f.tasks.totalGapRows,gaps.length);
});
test('strict role allowlists, unknown mechanics and stale fingerprints reject without projection changes',()=>{
 const f=fixture(),before=entities(f.copy);
 for(const changes of [{nameRu:'Тестовый сосуд',category:'adventuring_gear'},{nameRu:'Тестовый сосуд',costCp:0},{nameRu:'Тестовый сосуд',mechanics:{fixture:false}}]){
  const p=patch(f,'translator_ru',{'gear:fixture-bottle':changes});assert.equal(apply(f,p).applied,false);assert.deepEqual(entities(f.copy),before);
 }
 const stale=patch(f,'translator_ru',{'gear:fixture-bottle':{nameRu:'Тестовый сосуд'}});stale.batch.patches[0].entityFingerprint='0'.repeat(64);fs.writeFileSync(stale.patchPath,JSON.stringify(stale.batch));assert.match(apply(f,stale).errors.join(' '),/Stale entity/);
 assert.deepEqual(entities(f.copy),before);
});
test('entire mixed validity batch is atomic; real terminology and numerical changes reject',()=>{
 const f=fixture(),before=entities(f.copy);
 const p=patch(f,'translator_ru',{'gear:fixture-bottle':{nameRu:'Тестовый сосуд'},'monster:fixture-guardian':{nameRu:'Тестовый страж',descRu:'Тестовый страж совершает бросок спасения.'}});
 const result=apply(f,p);assert.equal(result.applied,false);assert.match(result.errors.join(' '),/TERM_SAVING_THROW/);assert.deepEqual(entities(f.copy),before);
 const numeric=patch(f,'translator_ru',{'gear:fixture-bottle':{descRu:'Тестовый сосуд хранит 999 предметов снаряжения.'}});assert.match(apply(f,numeric).errors.join(' '),/Mechanical numbers/);
});
test('consecutive role batches on the same dispatch retain source and author; replay cannot change any row',()=>{
 const f=fixture(),original=entities(f.built.dbPath),category=patch(f,'categorizer',{'gear:fixture-bottle':{category:'container',subcategory:'general'},'monster:fixture-guardian':{environments:['forest']}});
 assert.equal(apply(f,category).applied,true);
 const translation=patch(f,'translator_ru',{'gear:fixture-bottle':{nameRu:'Тестовый сосуд',descRu:'Тестовый сосуд хранит снаряжение.'},'monster:fixture-guardian':{nameRu:'Тестовый страж',descRu:'Тестовый страж охраняет лес и его обитателей.'}});
 const applied=apply(f,translation);assert.equal(applied.applied,true,applied.errors?.join(' '));assert.ok(applied.remainingGaps>0,'Unknown ordinary price and other unfinished fields stay gaps');
 const before=entities(f.copy);assert.match(apply(f,translation).errors.join(' '),/replay/);assert.deepEqual(entities(f.copy),before);assert.deepEqual(entities(f.built.dbPath),original);
 const db=new Database(f.copy,{readonly:true});try{const journal=exportApprovedAssistantEdits(db);assert.ok(journal.length>=5);assert.ok(journal.every(j=>j.author==='Isolated test reviewer'&&j.source==='retained:test-fixture'));assert.equal(workerSnapshotFingerprint(sourceEntities(before,readApprovedEdits(db))),f.tasks.snapshotFingerprint);}finally{db.close();}
 assert.deepEqual(before.find(e=>e.entityKey==='gear:fixture-bottle').mechanics,original.find(e=>e.entityKey==='gear:fixture-bottle').mechanics);
 assert.deepEqual(before.find(e=>e.entityKey==='gear:fixture-bottle').provenance,original.find(e=>e.entityKey==='gear:fixture-bottle').provenance);
});
test('approved journal replays only against the unchanged complete source and never invents a price',()=>{
 const f=fixture(),p=patch(f,'translator_ru',{'gear:fixture-bottle':{nameRu:'Тестовый сосуд'}});assert.equal(apply(f,p).applied,true);
 const db=new Database(f.copy,{readonly:true});let journal;try{journal=exportApprovedAssistantEdits(db);}finally{db.close();}
 const replay=replayApprovedAssistantEdits(f.merged,journal);assert.equal(replay.replayed,1);assert.equal(replay.stale,0);assert.equal(replay.merged.find(e=>e.domain==='gear').nameRu,'Тестовый сосуд');assert.equal(replay.merged.find(e=>e.domain==='gear').costCp,null);
 const changed=structuredClone(f.merged);changed.find(e=>e.domain==='gear').mechanics.newSourceField=true;
 const stale=replayApprovedAssistantEdits(changed,journal);assert.equal(stale.replayed,0);assert.equal(stale.stale,1);assert.equal(stale.merged.find(e=>e.domain==='gear').nameRu,'');
});
test('original paths and hardlinks cannot receive assistant patches; stale source snapshot rejects',()=>{
 const f=fixture(),p=patch(f,'translator_ru',{'gear:fixture-bottle':{nameRu:'Тестовый сосуд'}});
 assert.equal(applyAssistantPatchFile({dbPath:f.built.snapshotPath,patchPath:p.patchPath,offlineCopyOf:f.built.dbPath}).applied,false);
 const hard=path.join(f.dir,'hard.sqlite');fs.linkSync(f.copy,hard);assert.equal(applyAssistantPatchFile({dbPath:hard,patchPath:p.patchPath,offlineCopyOf:f.copy}).applied,false);
 // Retain both hardlinks; use a fresh independent copy for the stale snapshot check.
 const separate=path.join(f.dir,'separate.sqlite');fs.copyFileSync(f.built.dbPath,separate);
 p.batch.snapshotFingerprint='f'.repeat(64);fs.writeFileSync(p.patchPath,JSON.stringify(p.batch));
 const result=applyAssistantPatchFile({dbPath:separate,patchPath:p.patchPath,offlineCopyOf:f.built.dbPath});assert.match(result.errors.join(' '),/Stale/);
});
test('empty loaded corpus never reports verified corpus completeness',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aetherion-unified-empty-')),built=writeUnifiedDatabase({outDir:dir,merged:[]});
 const tasks=generateAssistantTasks({dbPath:built.dbPath,outDir:path.join(dir,'tasks')});assert.equal(tasks.entityCount,0);assert.match(fs.readFileSync(tasks.planPath,'utf8'),/полнота не подтверждена/);
});

test('projection and journal both roll back when a persistence step fails after validation',()=>{
 const f=fixture(),category=patch(f,'categorizer',{'gear:fixture-bottle':{category:'container',subcategory:'general'}});
 assert.equal(apply(f,category).applied,true);
 const db=new Database(f.copy);db.exec("CREATE TRIGGER retained_write_failure BEFORE INSERT ON assistant_patch_batches BEGIN SELECT RAISE(ABORT,'retained fixture write failure'); END");
 const before=readUnifiedEntities(db),tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all(),journal=exportApprovedAssistantEdits(db);db.close();
 const translation=patch(f,'translator_ru',{'gear:fixture-bottle':{nameRu:'Тестовый сосуд'}}),result=apply(f,translation);assert.equal(result.applied,false);assert.match(result.errors.join(' '),/retained fixture write failure/);
 const readback=new Database(f.copy,{readonly:true});try{assert.deepEqual(readUnifiedEntities(readback),before);assert.deepEqual(readback.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all(),tables);assert.deepEqual(exportApprovedAssistantEdits(readback),journal);}finally{readback.close();}
});
test('regenerated dispatch plans reflect changed role gaps without replacing older artifacts',()=>{
 const f=fixture(),firstPlan=f.tasks.planPath,before=fs.readFileSync(firstPlan,'utf8');
 const category=patch(f,'categorizer',{'gear:fixture-bottle':{category:'container',subcategory:'general'},'monster:fixture-guardian':{environments:['forest']}});assert.equal(apply(f,category).applied,true);
 const next=generateAssistantTasks({dbPath:f.copy,outDir:path.dirname(firstPlan)});assert.notEqual(next.planPath,firstPlan);assert.equal(fs.readFileSync(firstPlan,'utf8'),before);assert.ok(next.totalGapRows<f.tasks.totalGapRows);
});
