import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { UnifiedSrdCatalogService } from '../src/srd-unified/catalog-service.ts';
import { UnifiedEntitySchema, AssistantPatchBatchSchema, canonicalUnifiedJson, isAllowedSourceDocument, SOURCE_PRIORITY, type UnifiedEntity } from '../src/srd-unified/schema.ts';
import { CANONICAL_TAXONOMY, isValidCategory, isValidSubcategory, isValidBiome, detectRuTerminologyDrift, looksUntranslatedEnglish } from '../src/srd-unified/taxonomy-engine.ts';

const ddl = readFileSync(new URL('../src/srd-unified/db-schema.sql', import.meta.url), 'utf8');
const base: UnifiedEntity = UnifiedEntitySchema.parse({entityKey:'weapon:longsword',domain:'weapon',slug:'longsword',nameEn:'Longsword',nameRu:'Длинный меч',descEn:'A versatile martial melee weapon.',descRu:'Универсальное воинское оружие ближнего боя.',category:'martial_melee',subcategory:'sap',tags:['melee','снаряжение'],costCp:1500,weightLb:3,cr:null,rarity:null,environments:[],license:'CC-BY-4.0',rulesetTier:'RAW_SRD_5_2',mechanics:{mastery:'sap'},provenance:{nameEn:'open5e-v2',_sources:{source:{sourceId:'open5e-v2',sourceDocument:'srd-2024',license:'CC-BY-4.0'}}}});
function fixture(entities: UnifiedEntity[] = [base]) {
  const dir = mkdtempSync(path.join(tmpdir(),'aetherion-unified-service-'));
  const file = path.join(dir,'catalog.sqlite');
  const db = new Database(file);
  // Existing typed authority must coexist with the unified projection.
  db.exec("CREATE TABLE sync_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);INSERT INTO sync_meta VALUES ('snapshotSha256','typed-catalog-identity');");
  db.exec(ddl);
  for (const e of entities) {
    db.prepare('INSERT INTO entities(entity_key,domain,slug,name_en,name_ru,desc_en,desc_ru,category,subcategory,tags_json,cost_cp,weight_lb,cr,rarity,environments_csv,license,ruleset_tier,mechanics_json,provenance_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(e.entityKey,e.domain,e.slug,e.nameEn,e.nameRu,e.descEn,e.descRu,e.category,e.subcategory,JSON.stringify(e.tags),e.costCp,e.weightLb,e.cr,e.rarity,`,${e.environments.join(',')},`,e.license,e.rulesetTier,JSON.stringify(e.mechanics),JSON.stringify(e.provenance));
    db.prepare('INSERT INTO entities_fts(entity_key,domain,category,name_en,name_ru,desc_en,desc_ru,tags) VALUES (?,?,?,?,?,?,?,?)').run(e.entityKey,e.domain,e.category,e.nameEn,e.nameRu,e.descEn,e.descRu,e.tags.join(' '));
  }
  for (const [key,value] of Object.entries({license:'CC-BY-4.0',snapshotSha256:createHash('sha256').update(canonicalUnifiedJson(entities)).digest('hex')})) db.prepare('INSERT INTO unified_meta VALUES (?,?)').run(key,value);
  db.close();
  return {dir,file};
}

test('unified read-only service preserves typed metadata, validates digest and serves RU/EN', () => {
  const {dir,file} = fixture(); const before = readFileSync(file); const files = readdirSync(dir);
  const service = new UnifiedSrdCatalogService(file);
  try {
    assert.equal(service.assertCatalogIntegrity().entityCount,1);
    assert.equal(service.getByKey('weapon:longsword')?.displayName,'Длинный меч');
    assert.equal(service.getByKey('weapon:longsword','en-US')?.displayName,'Longsword');
    assert.equal(service.getByKey('weapon:absent'),null);
    assert.equal(service.getCompletenessReport().bilingualReady,true);
    assert.deepEqual(service.getByKey('weapon:longsword')?.provenance,base.provenance);
  } finally {service.close();}
  const check = new Database(file,{readonly:true});
  assert.equal((check.prepare("SELECT value FROM sync_meta WHERE key='snapshotSha256'").get() as {value:string}).value,'typed-catalog-identity'); check.close();
  assert.deepEqual(readFileSync(file),before); assert.deepEqual(readdirSync(dir),files);
});

test('unified FTS uses literal prefixes, tags and exact filters', () => {
  const {file} = fixture(); const service = new UnifiedSrdCatalogService(file);
  try {
    for (const query of ['ДЛИННЫЙ МЕЧ','длин меч','longsw','снаряж','martial melee','"длинный" + меч*']) assert.equal(service.search({query})[0]?.entityKey,'weapon:longsword',query);
    for (const query of ['%','*','"',"'; DROP TABLE entities; --",'longsword OR dagger']) assert.deepEqual(service.search({query}),[]);
    assert.equal(service.search({tags:['melee','снаряжение'],subcategory:'sap'}).length,1);
    assert.equal(service.search({tag:'mele%'}).length,0);
    assert.equal(service.search({maxCostCp:1499}).length,0);
    assert.throws(()=>service.search({limit:NaN}),/finite integer/);
    assert.throws(()=>service.search({query:'x'.repeat(513)}),/512/);
    assert.throws(()=>service.search({domain:'planet'}));
    assert.throws(()=>service.search({domain:'armor',category:'potion'}));
    assert.throws(()=>service.search({domain:'spell',category:'cantrip',subcategory:'sap'}));
    assert.throws(()=>service.search({environment:'hogwarts'}));
  } finally {service.close();}
});

test('empty or untranslated catalog cannot report bilingual readiness; fallback is explicit EN', () => {
  const empty = new UnifiedSrdCatalogService(fixture([]).file);
  try {assert.equal(empty.getCompletenessReport().bilingualReady,false);assert.equal(empty.getCompletenessReport().totalEntities,0);} finally {empty.close();}
  const untranslated = new UnifiedSrdCatalogService(fixture([{...base,nameRu:' ',descRu:''}]).file);
  try {assert.equal(untranslated.getByKey(base.entityKey)?.displayName,'Longsword');assert.equal(untranslated.getByKey(base.entityKey)?.displayDescription,base.descEn);assert.equal(untranslated.getCompletenessReport().bilingualReady,false);} finally {untranslated.close();}
});

test('schema validates domain, category, subcategory, biome, key identity and safe patch fields', () => {
  for (const mutation of [{category:'potion'},{subcategory:'nonsense'},{environments:['hogwarts']},{entityKey:'armor:longsword'},{license:'OGL-1.0a'}]) assert.throws(()=>UnifiedEntitySchema.parse({...base,...mutation}));
  for (const [domain,categories] of Object.entries(CANONICAL_TAXONOMY)) for (const category of categories) assert.doesNotThrow(()=>UnifiedEntitySchema.parse({...base,entityKey:`${domain}:sample`,domain,slug:'sample',category,subcategory:'general'}));
  assert.equal(isValidCategory('monster','fey'),true);assert.equal(isValidSubcategory('spell','cantrip','evocation'),true);assert.equal(isValidBiome('forest'),true);assert.equal(isValidBiome('Forest'),false);
  assert.throws(()=>AssistantPatchBatchSchema.parse({batchId:'unsafe',workerRole:'translator_ru',licenseConfirmation:'CC-BY-4.0',patches:[{entityKey:base.entityKey,mechanics:{costCp:0}}]}));
  assert.equal(SOURCE_PRIORITY['wotc-srd-5.2.1'],90);
  assert.equal(isAllowedSourceDocument('wotc-srd-5.2.1','srd-5.2.1'),true);
  assert.equal(isAllowedSourceDocument('wotc-srd-5.2.1','srd-2024'),false);
  assert.equal(isAllowedSourceDocument('foundry-srd-5.2.1','srd-2014'),false);
  assert.equal(isAllowedSourceDocument('unknown','srd-5.2.1'),false);
  assert.equal(isAllowedSourceDocument('__proto__','srd-5.2.1'),false);
  assert.equal(isValidCategory('__proto__' as 'weapon','martial_melee'),false);
  assert.equal(isValidSubcategory('__proto__' as 'weapon','uncategorized','general'),false);
});

test('Russian terminology uses Unicode boundaries without duplicate disadvantage warnings', () => {
  assert.equal(detectRuTerminologyDrift('БРОСОК\nСПАСЕНИЯ')[0]?.code,'TERM_SAVING_THROW');
  assert.deepEqual(detectRuTerminologyDrift('дисадвантаж').map(x=>x.code),['TERM_DISADVANTAGE']);
  assert.deepEqual(detectRuTerminologyDrift('псевдоадвантаж'),[]);
  assert.deepEqual(detectRuTerminologyDrift('спасбросок и Класс Доспеха'),[]);
  assert.equal(looksUntranslatedEnglish('Épée','Sword'),true);
  assert.equal(looksUntranslatedEnglish('Меч','Sword'),false);
});

test('unified integrity rejects data and FTS corruption; gaps and inactive entries stay bounded', () => {
  for (const [sql,pattern] of [
    ["UPDATE entities SET cost_cp=1",/digest mismatch/],
    ["UPDATE entities_fts SET name_ru='Другое'",/FTS identity mismatch/],
    ["INSERT INTO entities_fts SELECT * FROM entities_fts LIMIT 1",/FTS identity mismatch/],
    ["UPDATE entities_fts SET category='incorrect-category'",/FTS identity mismatch/],
    ["UPDATE entities_fts SET entity_key='missing:other'",/FTS identity mismatch/],
    ["UPDATE unified_meta SET value='OGL-1.0a' WHERE key='license'",/license/],
  ] as const) {
    const {file}=fixture();const db=new Database(file);db.exec(sql);db.close();const service=new UnifiedSrdCatalogService(file);
    try {assert.throws(()=>service.assertCatalogIntegrity(),pattern);} finally {service.close();}
  }
  const {file}=fixture();const db=new Database(file);db.prepare('INSERT INTO quality_gaps(entity_key,gap_code,worker_role,severity,detail) VALUES (?,?,?,?,?)').run(base.entityKey,'MISSING_RU_NAME','translator_ru','P0','fixture');db.close();
  const service=new UnifiedSrdCatalogService(file);
  try {assert.equal(service.getCompletenessReport().bilingualReady,false);assert.equal(service.getCompletenessReport().totalGaps,1);} finally {service.close();}
});
