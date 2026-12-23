import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { mergeIncomingRecords, auditEntityGaps, normalizeSlug, replaceUnifiedProjection, rebuildFtsAndGaps, writeUnifiedDatabase, unifiedEntityHash, entityFromUnifiedRow } from '../scripts/merge-unified-srd.mjs';
import { canonicalUnifiedJson } from '../src/srd-unified/schema.ts';
import { UnifiedSrdCatalogService } from '../src/srd-unified/catalog-service.ts';

const base=(extra={})=>({sourceId:'open5e-v2',sourceDocument:'srd-2024',license:'CC-BY-4.0',domain:'weapon',slug:'srd-2024_test-blade',nameEn:'Test Blade',nameRu:'Тестовый клинок',descEn:'A synthetic fixture weapon description.',descRu:'Описание вымышленного оружия для проверки.',category:'martial_melee',subcategory:'sap',costCp:1500,weightLb:3,tags:['fixture'],mechanics:{damageDice:'1d8',mastery:'sap',requiresAttunement:false},...extra});
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'aetherion-unified-merge-test-'));
const digest=(entities)=>crypto.createHash('sha256').update(canonicalUnifiedJson(entities)).digest('hex');
function readOnly(filename,run){const db=new Database(filename,{readonly:true,fileMustExist:true});try{return run(db);}finally{db.close();}}

test('merge is independent of input order and field validity outranks unusable high-priority values',()=>{
  const low=base({mechanics:{damageDice:'1d8',mastery:'sap',abilities:{str:12,dex:14},level:1,requiresAttunement:false,classes:['wizard']}});
  const high=base({sourceId:'wotc-srd-5.2.1',sourceDocument:'srd-5.2.1',slug:'test-blade',nameEn:' ',nameRu:'Test Blade',descEn:'',descRu:'',category:'weird-invalid',costCp:null,weightLb:0,tags:['official-fixture'],mechanics:{damageDice:null,abilities:{str:0,dex:16},level:15,requiresAttunement:false,classes:['bard']},provenance:{sourcePage:1}});
  const a=mergeIncomingRecords([low,high]),b=mergeIncomingRecords([high,low]);
  assert.deepEqual(a,b);
  const entity=a.merged[0];
  assert.equal(entity.nameEn,'Test Blade');assert.equal(entity.nameRu,'Тестовый клинок');assert.equal(entity.category,'martial_melee');
  assert.equal(entity.costCp,1500);assert.equal(entity.weightLb,0);assert.equal(entity.mechanics.requiresAttunement,false);
  assert.deepEqual(entity.mechanics.abilities,{dex:16,str:12});assert.equal(entity.mechanics.level,1);
  assert.deepEqual(entity.mechanics.classes,['bard','wizard']);
  assert.equal(entity.provenance['mechanics.abilities.dex'],'wotc-srd-5.2.1');
  assert.equal(entity.provenance._fields['mechanics.abilities.dex'].sourceDocument,'srd-5.2.1');
  assert.equal(entity.provenance._sources[entity.provenance._fields.weightLb.sourceRef].evidence.sourcePage,1);
  assert.ok(entity.provenance._invalidFields.some(issue=>issue.field==='mechanics.level'));
  assert.equal(entity.rulesetTier,'RAW_SRD_5_2_1');
});

test('source/document gate, orphan locales, synthetic errata license evidence and source role restrictions',()=>{
  const invalid=[base({sourceId:'unknown'}),base({sourceId:'constructor'}),base({sourceId:'foundry-srd-5.2.1',sourceDocument:'srd-2024'}),base({sourceDocument:'srd-2014'}),base({license:'OGL-1.0a'}),base({sourceId:'errata-2025',sourceDocument:'errata-2025'})];
  assert.equal(mergeIncomingRecords(invalid).merged.length,0);
  assert.equal(mergeIncomingRecords(invalid).rejected.length,invalid.length);
  const locale=base({sourceId:'local-ru-glossary',nameRu:'Клинок проверки',mechanics:{damageDice:'99d99'},costCp:1});
  assert.equal(mergeIncomingRecords([locale]).rejected[0].reason,'ORPHAN_OR_MISMATCHED_LOCALE');
  const merged=mergeIncomingRecords([base({nameRu:''}),locale]).merged[0];
  assert.equal(merged.nameRu,'Клинок проверки');assert.equal(merged.costCp,1500);assert.equal(merged.mechanics.damageDice,'1d8');
  const errata=base({sourceId:'errata-2025',sourceDocument:'errata-2025',provenance:{syntheticFixture:true},mechanics:{damageDice:'1d10'}});
  const corrected=mergeIncomingRecords([base(),errata]).merged[0];
  assert.equal(corrected.rulesetTier,'ERRATA_2025');assert.equal(corrected.mechanics.damageDice,'1d10');
  assert.equal(corrected.provenance['mechanics.damageDice'],'errata-2025');
  assert.equal(mergeIncomingRecords([base()]).merged[0].rulesetTier,'RAW_SRD_5_2');
});

test('equal-priority conflicts are deterministic and remain explicit quality gaps',()=>{
  const a=base({mechanics:{damageDice:'1d8'}}),b=base({mechanics:{damageDice:'1d10'}});
  const left=mergeIncomingRecords([a,b]),right=mergeIncomingRecords([b,a]);
  assert.deepEqual(left,right);assert.equal(left.merged.length,1);
  assert.ok(left.conflicts.some(conflict=>conflict.field==='mechanics.damageDice'));
  assert.ok(auditEntityGaps(left.merged[0]).some(gap=>gap.gapCode==='SOURCE_FIELD_CONFLICT'));
});

test('canonical identities preserve domain, prefixes, numeric variants and plus values',()=>{
  assert.equal(normalizeSlug('srd-2024_shield'),'shield');assert.equal(normalizeSlug('srd-5.2.1_1'),'1');
  assert.equal(normalizeSlug('Sword+1'),'sword-plus-1');
  const result=mergeIncomingRecords([base({domain:'armor',slug:'shield',category:'shield',subcategory:'bonus_ac_2'}),base({domain:'spell',slug:'shield',category:'leveled_1_3',subcategory:'abjuration',mechanics:{level:1}})]);
  assert.deepEqual(result.merged.map(e=>e.entityKey),['armor:shield','spell:shield']);
});

test('all seven required gap types, invalid habitat and empty data never imply full SRD coverage',()=>{
  const partial=mergeIncomingRecords([base({nameRu:'',descEn:'',descRu:'',category:'unknown',costCp:null}),base({slug:'other',nameRu:'Test Blade',descRu:'Это бросок спасения для синтетической проверки.',domain:'monster',category:'beast',subcategory:'general',environments:['not-a-biome'],mechanics:{}})]).merged;
  const codes=new Set(partial.flatMap(auditEntityGaps).map(gap=>gap.gapCode));
  for(const code of ['MISSING_RU_NAME','UNTRANSLATED_RU_NAME','MISSING_EN_DESCRIPTION','MISSING_RU_DESCRIPTION','TERMINOLOGY_DRIFT_RU','MISSING_CATEGORY','MISSING_BIOME_OR_METADATA'])assert.ok(codes.has(code),code);
  assert.deepEqual(partial.find(e=>e.domain==='monster').environments,[]);
  const result=writeUnifiedDatabase({outDir:temp(),merged:[]});
  const service=new UnifiedSrdCatalogService(result.dbPath);try{assert.equal(service.getCompletenessReport().bilingualReady,false);}finally{service.close();}
  assert.equal(readOnly(result.dbPath,db=>db.prepare("SELECT value FROM unified_meta WHERE key='completeSrdCoverageVerified'").get().value),'false');
});

test('same-file projection replacement retains tables, avoids stale FTS/gaps/indexes and keeps typed metadata intact',()=>{
  const out=temp(),filename=path.join(out,'mixed.sqlite'),db=new Database(filename);
  try{
    db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');db.pragma('foreign_keys=ON');
    db.exec("CREATE TABLE sync_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL); INSERT INTO sync_meta VALUES('snapshotSha256','typed-do-not-change'); CREATE TABLE typed_rows(id TEXT PRIMARY KEY); INSERT INTO typed_rows VALUES('preserved');");
    const initial=mergeIncomingRecords([base({nameRu:'',descRu:''}),base({slug:'retired',nameEn:'Retired Marker'})]).merged;
    const first=replaceUnifiedProjection(db,initial);
    assert.equal(first.snapshotSha256,digest(initial));assert.ok(first.gapCount>0);
    const corrected=mergeIncomingRecords([base({nameRu:'Исправленный клинок'})]).merged;
    const second=replaceUnifiedProjection(db,corrected);
    assert.equal(second.historyTables.length,3);assert.equal(second.gapCount,0);
    assert.equal(db.prepare('SELECT count(*) count FROM entities').get().count,1);
    assert.equal(db.prepare("SELECT count(*) count FROM entities_fts WHERE entities_fts MATCH 'Retired'").get().count,0);
    const history=second.historyTables.find(name=>name.startsWith('entities_history'));
    assert.equal(db.prepare(`SELECT count(*) count FROM ${history}`).get().count,2);
    const indexes=db.prepare("SELECT name,tbl_name FROM sqlite_schema WHERE type='index' AND name LIKE 'idx_entities_%'").all();
    assert.ok(indexes.some(index=>index.tbl_name==='entities'));assert.ok(indexes.some(index=>index.tbl_name===history));
    assert.equal(db.prepare("SELECT value FROM sync_meta WHERE key='snapshotSha256'").get().value,'typed-do-not-change');
    assert.equal(db.prepare('SELECT id FROM typed_rows').get().id,'preserved');
    assert.equal(db.pragma('integrity_check',{simple:true}),'ok');assert.deepEqual(db.pragma('foreign_key_check'),[]);
    assert.equal(rebuildFtsAndGaps(db).length,0);
  }finally{db.close();}
  const service=new UnifiedSrdCatalogService(filename);try{service.assertCatalogIntegrity();assert.equal(service.getByKey('weapon:retired'),null);assert.equal(service.getByKey('weapon:test-blade').nameRu,'Исправленный клинок');}finally{service.close();}
});

test('projection participates in caller rollback and validation failures leave published SQLite bytes intact',()=>{
  const out=temp(),valid=mergeIncomingRecords([base()]).merged,build=writeUnifiedDatabase({outDir:out,merged:valid});
  const db=new Database(build.dbPath);
  try{
    const before=db.prepare('SELECT * FROM unified_meta ORDER BY key').all();
    const pending=mergeIncomingRecords([base({nameRu:'Новое имя'})]).merged;
    assert.throws(()=>db.transaction(()=>{replaceUnifiedProjection(db,pending);throw new Error('Caller failed');})(),/Caller failed/);
    assert.deepEqual(db.prepare('SELECT * FROM unified_meta ORDER BY key').all(),before);
    assert.equal(db.prepare('SELECT name_ru FROM entities').get().name_ru,'Тестовый клинок');
    assert.equal(db.prepare("SELECT count(*) count FROM sqlite_schema WHERE name LIKE 'entities_history_%'").get().count,0);
  }finally{db.close();}
  const bytes=fs.readFileSync(build.dbPath),link=fs.readlinkSync(build.dbPath),bad=structuredClone(valid);bad[0].license='OGL-1.0a';
  assert.throws(()=>writeUnifiedDatabase({outDir:out,merged:bad}));assert.deepEqual(fs.readFileSync(build.dbPath),bytes);assert.equal(fs.readlinkSync(build.dbPath),link);
  assert.equal(readOnly(build.dbPath,db=>unifiedEntityHash(entityFromUnifiedRow(db.prepare('SELECT * FROM entities').get()))),unifiedEntityHash(valid[0]));
});


test('unsafe mechanical paths are rejected before merge without prototype mutation',()=>{
  for (const mechanics of [JSON.parse('{"__proto__":{"polluted":true}}'),{constructor:{polluted:true}},{prototype:1},{'safe.dotted':1},{nested:{constructor:1}},{actions:[JSON.parse('{"prototype":1}')]}]) {
    const result=mergeIncomingRecords([base({mechanics})]);assert.equal(result.merged.length,0);assert.equal(result.rejected[0].reason,'UNSAFE_MECHANIC_FIELD');
  }
  assert.equal({}.polluted,undefined);
  const result=mergeIncomingRecords([base({mechanics:{abilities:{str:12}}}),base({sourceId:'wotc-srd-5.2.1',sourceDocument:'srd-5.2.1',mechanics:{abilities:5}})]);
  assert.deepEqual(result.merged[0].mechanics.abilities,{str:12});
});
