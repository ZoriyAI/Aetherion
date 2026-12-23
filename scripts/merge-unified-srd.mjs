#!/usr/bin/env node
/** Merge independently licensed SRD records and replace a local projection.
 * A replacement retains the previous tables inside the same SQLite file.
 * Gap counts describe the loaded records; they never prove whole-SRD coverage.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { IncomingRecordSchema, UnifiedEntitySchema, SOURCE_PRIORITY, isAllowedSourceDocument, canonicalUnifiedJson as canonicalUnifiedCatalogJson } from '../src/srd-unified/schema.ts';
import { DamageTypeEnum, WeaponMasteryEnum } from '../src/srd-catalog/schema.ts';
import { inferCategory, isValidCategory, isValidSubcategory, isValidBiome, detectRuTerminologyDrift, looksUntranslatedEnglish } from '../src/srd-unified/taxonomy-engine.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DB_NAME = 'aetherion-unified-srd-2024.sqlite';
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a],[b])=>compare(a,b)).map(([key,entry])=>[key,stableValue(entry)]));
  return value;
}
export const canonicalUnifiedJson = (value) => JSON.stringify(stableValue(value));
export const unifiedEntityHash = (entity) => crypto.createHash('sha256').update(canonicalUnifiedJson(entity)).digest('hex');

export function normalizeSlug(raw) {
  return String(raw).trim().toLowerCase().replace(/^srd-(?:2024|5\.2(?:\.1)?)_/, '').replaceAll('+','-plus-').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
}
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const safeNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const forbiddenKeys = new Set(['__proto__','prototype','constructor']);
const validJson = (value) => value !== undefined && value !== null && (typeof value === 'string' ? nonempty(value)
  : typeof value === 'number' ? Number.isFinite(value) : typeof value === 'boolean' ? true
  : Array.isArray(value) ? value.length > 0 && value.every(validJson)
  : typeof value === 'object' && Object.keys(value).length > 0 && Object.entries(value).every(([key,entry]) => !forbiddenKeys.has(key) && validJson(entry)));
function validMechanic(field, value) {
  const key = field.split('.').at(-1);
  if (!validJson(value)) return false;
  if (['damageDice','versatileDice','hitDice'].includes(key)) return typeof value === 'string' && /^(?:[1-9]\d*|[1-9]\d*d(?:4|6|8|10|12|20|100)(?:\s*[+-]\s*\d+)?)$/.test(value.trim());
  if (key==='damageType') return DamageTypeEnum.safeParse(value).success;
  if (key==='mastery') return WeaponMasteryEnum.safeParse(value).success;
  if (['level','spellLevel'].includes(key)) return Number.isInteger(value) && value >= 0 && value <= 9;
  if (['ac','hp'].includes(key)) return Number.isSafeInteger(value) && value > 0;
  if (['baseAc','xp','strMinimum','dexModCap','rangeNormalFt','rangeLongFt','rangeFt','range','costCp','targetCount','targets'].includes(key)) return Number.isSafeInteger(value) && value >= 0;
  if (['weightLb','cr'].includes(key)) return safeNumber(value) && value >= 0;
  if (['ritual','concentration','requiresAttunement','isBonusAc','addsDexMod','stealthDisadvantage'].includes(key)) return typeof value === 'boolean';
  if (['str','dex','con','int','wis','cha'].includes(key)) return Number.isInteger(value) && value >= 1 && value <= 30;
  if (['classes','environments','tags'].includes(key)) return Array.isArray(value) && value.every(nonempty);
  return true;
}
function unsafeMechanicPath(value, prefix = '') {
  if (!value || typeof value !== 'object') return null;
  for (const [key,entry] of Object.entries(value)) {
    const field = prefix ? `${prefix}.${key}` : key;
    if (forbiddenKeys.has(key) || key.includes('.')) return field;
    const nested = unsafeMechanicPath(entry,field);
    if (nested) return nested;
  }
  return null;
}
function flattenMechanics(value, prefix = '') {
  const entries = [];
  for (const [key,entry] of Object.entries(value ?? {})) {
    if (forbiddenKeys.has(key) || key.includes('.')) continue;
    const field = prefix ? `${prefix}.${key}` : key;
    if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) entries.push(...flattenMechanics(entry,field));
    else entries.push([field,entry]);
  }
  return entries;
}
function setPath(target, field, value) {
  const parts = field.split('.');
  if (parts.some((key)=>!key||forbiddenKeys.has(key))) throw new Error('Unsafe mechanical field path');
  let current = target;
  for (const key of parts.slice(0,-1)) current = current[key] ??= {};
  current[parts.at(-1)] = value;
}
const recordInfo = (record) => ({sourceId:record?.sourceId ?? null,sourceDocument:record?.sourceDocument ?? null,license:record?.license ?? null,slug:record?.slug ?? null});

export function mergeIncomingRecords(rawRecords) {
  if (!Array.isArray(rawRecords)) throw new Error('Incoming records must be an array');
  const rejected = [], grouped = new Map();
  for (const raw of rawRecords) {
    const rawUnsafePath = unsafeMechanicPath(raw?.mechanics);
    if (rawUnsafePath) { rejected.push({reason:'UNSAFE_MECHANIC_FIELD',...recordInfo(raw),field:rawUnsafePath});continue; }
    const parsed = IncomingRecordSchema.safeParse(raw);
    if (!parsed.success) { rejected.push({reason:'SCHEMA_INVALID',...recordInfo(raw),issues:parsed.error.issues.map(({path,code})=>({path,code}))});continue; }
    const record = parsed.data;
    if (record.license !== 'CC-BY-4.0' || !Object.hasOwn(SOURCE_PRIORITY,record.sourceId) || !isAllowedSourceDocument(record.sourceId,record.sourceDocument)) {
      rejected.push({reason:'LICENSE_OR_EDITION_REJECTED',...recordInfo(record)});continue;
    }
    if (record.sourceId === 'errata-2025') {
      const proof = record.provenance;
      const synthetic = proof?.syntheticFixture === true;
      const licensedCorrection = proof?.licenseUrl === 'https://creativecommons.org/licenses/by/4.0/' && typeof proof?.sourceUrl === 'string' && /^https:\/\/media\.dndbeyond\.com\/compendium-images\/srd\//.test(proof.sourceUrl);
      if (!synthetic && !licensedCorrection) { rejected.push({reason:'ERRATA_LICENSE_EVIDENCE_REQUIRED',...recordInfo(record)});continue; }
    }
    const unsafePath = unsafeMechanicPath(record.mechanics);
    if (unsafePath) { rejected.push({reason:'UNSAFE_MECHANIC_FIELD',...recordInfo(record),field:unsafePath});continue; }
    const slug = normalizeSlug(record.slug);
    if (!slug) {rejected.push({reason:'EMPTY_CANONICAL_SLUG',...recordInfo(record)});continue;}
    const entityKey = `${record.domain}:${slug}`;
    const candidate = {...record,slug};
    candidate._ref = `${record.sourceId}:${unifiedEntityHash(candidate)}`;
    const group = grouped.get(entityKey) ?? [];
    if (!group.some((entry)=>entry._ref===candidate._ref)) group.push(candidate);
    grouped.set(entityKey,group);
  }
  const merged = [], conflicts = [];
  for (const [entityKey, sourceRecords] of [...grouped].sort(([a],[b])=>compare(a,b))) {
    const records = sourceRecords.filter((record) => {
      if (record.sourceId !== 'local-ru-glossary') return true;
      if (sourceRecords.some((base)=>base.sourceId!=='local-ru-glossary'&&base.sourceDocument===record.sourceDocument)) return true;
      rejected.push({reason:'ORPHAN_OR_MISMATCHED_LOCALE',...recordInfo(record)});return false;
    }).sort((a,b)=>(SOURCE_PRIORITY[b.sourceId]-SOURCE_PRIORITY[a.sourceId])||compare(a._ref,b._ref));
    if (!records.length) continue;
    const domain=records[0].domain, slug=records[0].slug, provenance={_sources:{},_fields:{},_conflicts:[],_invalidFields:[]};
    for (const record of records) provenance._sources[record._ref] = {sourceId:record.sourceId,sourceDocument:record.sourceDocument,license:record.license,...(record.provenance ? {evidence:record.provenance} : {})};
    const eligible = (record,field) => record.sourceId !== 'local-ru-glossary' || ['nameRu','descRu'].includes(field);
    function recordWinner(field,record,value,derived = false) {
      provenance[field]=record.sourceId;
      provenance._fields[field]={sourceRef:record._ref,sourceId:record.sourceId,sourceDocument:record.sourceDocument,license:record.license,valueSha256:unifiedEntityHash(value),...(derived?{derived:true}:{})};
    }
    function choose(field, valueOf, valid, fallback, {retainInvalid=false}={}) {
      const available = records.filter((record)=>eligible(record,field)).map((record)=>({record,value:valueOf(record)})).filter(({value})=>value!==undefined&&value!==null);
      const candidates = available.filter(({value})=>valid(value));
      for (const entry of available.filter(({value})=>!valid(value))) provenance._invalidFields.push({field,sourceRef:entry.record._ref});
      const winner = candidates[0] ?? (retainInvalid ? available.find(({value})=>nonempty(value)) : undefined);
      if (!winner) return fallback;
      recordWinner(field,winner.record,winner.value);
      const tied=candidates.filter(({record})=>SOURCE_PRIORITY[record.sourceId]===SOURCE_PRIORITY[winner.record.sourceId]);
      const different=tied.filter(({value})=>canonicalUnifiedJson(value)!==canonicalUnifiedJson(winner.value));
      if (different.length) {
        const conflict={entityKey,field,sourceRefs:[winner,...different].map(({record})=>record._ref).sort()};
        provenance._conflicts.push(conflict);conflicts.push(conflict);
      }
      return winner.value;
    }
    const mechanics = {}, mechanicFields=new Set(records.filter((r)=>r.sourceId!=='local-ru-glossary').flatMap((r)=>flattenMechanics(r.mechanics).map(([field])=>field)));
    for (const field of [...mechanicFields].sort()) {
      // A structured subtree cannot also be a scalar parent. Keep its valid
      // leaves and report incompatible parent values instead of traversing them.
      if ([...mechanicFields].some((other)=>other.startsWith(`${field}.`))) {
        for (const record of records) if (new Map(flattenMechanics(record.mechanics)).has(field)) provenance._invalidFields.push({field:`mechanics.${field}`,sourceRef:record._ref});
        continue;
      }
      if (field==='classes') {
        const values=[];const refs=[];
        for (const record of records.filter((r)=>r.sourceId!=='local-ru-glossary')) {
          const value=new Map(flattenMechanics(record.mechanics)).get(field);
          if (validMechanic(field,value)) {values.push(...value);refs.push(record._ref);}
        }
        if (values.length) {setPath(mechanics,field,[...new Set(values)].sort(compare));provenance[`mechanics.${field}`]=records.find(r=>r._ref===refs[0]).sourceId;provenance._fields[`mechanics.${field}`]={sourceRefs:refs.sort()};}
      } else {
        const value=choose(`mechanics.${field}`,(record)=>new Map(flattenMechanics(record.mechanics)).get(field),(entry)=>validMechanic(field,entry),undefined);
        if (value!==undefined) setPath(mechanics,field,value);
      }
    }
    function union(field,normalize=(entry)=>entry) {
      const values=new Set(),sources=[];
      for (const record of records.filter((entry)=>eligible(entry,field))) {
        const accepted=(record[field]??[]).filter(nonempty).map((entry)=>normalize(entry.trim())).filter((entry)=>field!=='environments'||isValidBiome(entry));
        if (accepted.length!==(record[field]??[]).length) provenance._invalidFields.push({field,sourceRef:record._ref});
        if (accepted.length) {accepted.forEach((entry)=>values.add(entry));sources.push(record._ref);}
      }
      if (sources.length) {provenance[field]=records.find(r=>r._ref===sources[0]).sourceId;provenance._fields[field]={sourceRefs:sources.sort()};}
      return [...values].sort(compare);
    }
    const nameEn=choose('nameEn',r=>r.nameEn,nonempty,slug);
    if (!provenance.nameEn) provenance._derivedNameEn=true;
    const nameRu=choose('nameRu',r=>r.nameRu,(value)=>nonempty(value)&&!looksUntranslatedEnglish(value,nameEn)&&detectRuTerminologyDrift(value).length===0,'',{retainInvalid:true});
    const descEn=choose('descEn',r=>r.descEn,(value)=>nonempty(value)&&value.trim().length>=12,'',{retainInvalid:true});
    const descRu=choose('descRu',r=>r.descRu,(value)=>nonempty(value)&&value.trim().length>=12&&!looksUntranslatedEnglish(value,descEn)&&detectRuTerminologyDrift(value).length===0,'',{retainInvalid:true});
    const categoryCandidates=records.filter(r=>r.sourceId!=='local-ru-glossary').map((record)=>({record,category:inferCategory(domain,record.category,record.mechanics)})).filter(({category})=>isValidCategory(domain,category));
    const category=categoryCandidates[0]?.category??'uncategorized';
    if (categoryCandidates.length) recordWinner('category',categoryCandidates[0].record,category,true);
    const subcategory=choose('subcategory',r=>r.subcategory,(value)=>nonempty(value)&&isValidSubcategory(domain,category,value),'general');
    const costCp=choose('costCp',r=>r.costCp,(v)=>Number.isSafeInteger(v)&&v>=0,null);
    const weightLb=choose('weightLb',r=>r.weightLb,(v)=>safeNumber(v)&&v>=0,null);
    const cr=choose('cr',r=>r.cr,(v)=>safeNumber(v)&&v>=0,null);
    const rarity=choose('rarity',r=>r.rarity,(v)=>['common','uncommon','rare','very_rare','legendary','artifact','varies'].includes(v),null);
    const tags=union('tags'),environments=union('environments',s=>s.toLowerCase());
    const usedRefs = new Set(Object.values(provenance._fields).flatMap((value)=>value.sourceRefs ?? [value.sourceRef]));
    const used = records.filter(record=>usedRefs.has(record._ref));
    const errataUsed=Object.entries(provenance._fields).some(([field,value])=>field.startsWith('mechanics.')&&value.sourceId==='errata-2025');
    const rulesetTier=errataUsed?'ERRATA_2025':used.some(r=>r.rulesetTier==='DMG_2024_OPTIONAL')?'DMG_2024_OPTIONAL':used.some(r=>r.sourceDocument==='srd-5.2.1')?'RAW_SRD_5_2_1':'RAW_SRD_5_2';
    const entity=UnifiedEntitySchema.parse({entityKey,domain,slug,nameEn,nameRu,descEn,descRu,category,subcategory,
      tags,costCp,weightLb,cr,rarity,environments,license:'CC-BY-4.0',rulesetTier,mechanics,provenance});
    merged.push(entity);
  }
  rejected.sort((a,b)=>compare(canonicalUnifiedJson(a),canonicalUnifiedJson(b)));
  return {merged,rejected,conflicts};
}

export function auditEntityGaps(entity) {
  const gaps=[];
  const add=(gapCode,workerRole,severity,detail)=>gaps.push({entityKey:entity.entityKey,gapCode,workerRole,severity,detail});
  if (!entity.nameRu.trim()) add('MISSING_RU_NAME','translator_ru','P0',`Missing Russian name for ${entity.nameEn}`);
  else if (looksUntranslatedEnglish(entity.nameRu,entity.nameEn)) add('UNTRANSLATED_RU_NAME','translator_ru','P0','Russian name appears untranslated');
  if (!entity.descEn || entity.descEn.trim().length<12 || entity.provenance?._derivedNameEn) add('MISSING_EN_DESCRIPTION','rules_enricher','P1','English description is missing/short, or the English name is an identity fallback');
  if (!entity.descRu || entity.descRu.trim().length<12 || looksUntranslatedEnglish(entity.descRu,entity.descEn)) add('MISSING_RU_DESCRIPTION','translator_ru','P0','Russian description is missing or too short');
  for (const issue of detectRuTerminologyDrift(`${entity.nameRu} ${entity.descRu}`)) add('TERMINOLOGY_DRIFT_RU','translator_ru','P0',`Found '${issue.matched}'; use '${issue.expectedTerm}' (${issue.code})`);
  if (!isValidCategory(entity.domain,entity.category)) add('MISSING_CATEGORY','categorizer','P0',`Invalid or unknown category '${entity.category}' for '${entity.domain}'`);
  if (entity.domain==='monster'&&!entity.environments.length) add('MISSING_BIOME_OR_METADATA','categorizer','P1','Monster habitat/biome is unknown');
  if (['weapon','armor','gear'].includes(entity.domain)&&entity.costCp===null) add('MISSING_BIOME_OR_METADATA','rules_enricher','P1','Ordinary item price is unknown');
  for (const conflict of entity.provenance?._conflicts ?? []) add('SOURCE_FIELD_CONFLICT','rules_enricher','P0',`Equal-priority sources disagree on '${conflict.field}'`);
  return gaps;
}

export function entityFromUnifiedRow(row) {
  return UnifiedEntitySchema.parse({entityKey:row.entity_key,domain:row.domain,slug:row.slug,nameEn:row.name_en,nameRu:row.name_ru,descEn:row.desc_en,descRu:row.desc_ru,category:row.category,subcategory:row.subcategory,
    tags:JSON.parse(row.tags_json),costCp:row.cost_cp,weightLb:row.weight_lb,cr:row.cr,rarity:row.rarity,environments:(row.environments_csv??'').split(',').filter(Boolean),license:row.license,rulesetTier:row.ruleset_tier,mechanics:JSON.parse(row.mechanics_json),provenance:JSON.parse(row.provenance_json)});
}
function validateMerged(merged) {
  if (!Array.isArray(merged)) throw new Error('Merged entities must be an array');
  const keys=new Set();
  return merged.map((raw)=>{
    const entity=UnifiedEntitySchema.parse(raw);
    if (entity.entityKey!==`${entity.domain}:${entity.slug}`||keys.has(entity.entityKey)) throw new Error(`Invalid or duplicate entity identity: ${entity.entityKey}`);
    if (entity.category!=='uncategorized'&&!isValidCategory(entity.domain,entity.category)) throw new Error(`Invalid unified category: ${entity.entityKey}`);
    keys.add(entity.entityKey);return entity;
  }).sort((a,b)=>compare(a.entityKey,b.entityKey));
}
function existingTable(db,name) {return Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name));}
function createProjectionTables(db,generation) {
  let ddl=fs.readFileSync(path.join(ROOT,'src/srd-unified/db-schema.sql'),'utf8');
  // The caller owns journal and transaction settings. Schema DDL only is safe
  // within its transaction; retained table indexes keep their original names.
  ddl=ddl.replace(/^\s*PRAGMA[^;]*;\s*/gm,'');
  ddl=ddl.replace(/CREATE INDEX IF NOT EXISTS (\w+)/g,(_,name)=>`CREATE INDEX IF NOT EXISTS ${name}_${generation}`);
  if (/\b(?:DELETE|DROP)\b/i.test(ddl)) throw new Error('Unified schema contains destructive SQL');
  db.exec(ddl);
}

/** Existing caller transactions get a nested savepoint from better-sqlite3. */
export function replaceUnifiedProjection(db,merged) {
  const entities=validateMerged(merged),snapshotSha256=crypto.createHash('sha256').update(canonicalUnifiedCatalogJson(entities)).digest('hex'),generation=crypto.randomUUID().replaceAll('-','');
  const historyTables=[],gaps=[];
  db.transaction(()=>{
    // Only the three legacy tables move together. Never redirect an external
    // child's FK to a historical parent when rebuilding this projection.
    const inbound=db.prepare(`SELECT s.name FROM sqlite_schema s JOIN pragma_foreign_key_list(s.name) fk
      WHERE s.type='table' AND lower(s.name) NOT IN ('quality_gaps','entities_fts','entities')
      AND lower(fk."table") IN ('quality_gaps','entities_fts','entities') LIMIT 1`).get();
    if(inbound||existingTable(db,'catalog_meta'))throw new Error('Build a new catalog snapshot: dependent foreign key or v2 schema');
    for (const table of ['quality_gaps','entities_fts','entities']) if (existingTable(db,table)) {
      const retained=`${table}_history_${generation}`;
      db.exec(`ALTER TABLE ${table} RENAME TO ${retained}`);historyTables.push(retained);
    }
    createProjectionTables(db,generation);
    const insert=db.prepare(`INSERT INTO entities(entity_key,domain,slug,name_en,name_ru,desc_en,desc_ru,category,subcategory,tags_json,cost_cp,weight_lb,cr,rarity,environments_csv,license,ruleset_tier,mechanics_json,provenance_json)
      VALUES (@entityKey,@domain,@slug,@nameEn,@nameRu,@descEn,@descRu,@category,@subcategory,@tags,@costCp,@weightLb,@cr,@rarity,@environments,@license,@rulesetTier,@mechanics,@provenance)`);
    const fts=db.prepare('INSERT INTO entities_fts(entity_key,domain,category,name_en,name_ru,desc_en,desc_ru,tags) VALUES (?,?,?,?,?,?,?,?)');
    const gap=db.prepare('INSERT INTO quality_gaps(entity_key,gap_code,worker_role,severity,detail) VALUES (?,?,?,?,?)');
    for (const entity of entities) {
      insert.run({...entity,tags:JSON.stringify(entity.tags),environments:`,${entity.environments.join(',')},`,mechanics:JSON.stringify(entity.mechanics),provenance:JSON.stringify(entity.provenance)});
      fts.run(entity.entityKey,entity.domain,entity.category,entity.nameEn,entity.nameRu,entity.descEn,entity.descRu,entity.tags.join(' '));
      for (const issue of auditEntityGaps(entity)) {gap.run(issue.entityKey,issue.gapCode,issue.workerRole,issue.severity,issue.detail);gaps.push(issue);}
    }
    const readback=db.prepare('SELECT * FROM entities ORDER BY entity_key').all().map(entityFromUnifiedRow);
    if (crypto.createHash('sha256').update(canonicalUnifiedCatalogJson(readback)).digest('hex')!==snapshotSha256) throw new Error('Unified projection readback hash mismatch');
    if (db.prepare('SELECT count(*) count FROM entities_fts').get().count!==entities.length) throw new Error('Unified FTS count mismatch');
    db.exec('CREATE TABLE IF NOT EXISTS unified_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
    const meta=db.prepare('INSERT INTO unified_meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    for (const [key,value] of Object.entries({schemaVersion:'1',license:'CC-BY-4.0',snapshotSha256,syncedAt:new Date().toISOString(),entityCount:entities.length,gapCount:gaps.length,coverageScope:'loaded_records_only',completeSrdCoverageVerified:false})) meta.run(key,String(value));
  })();
  return {entityCount:entities.length,gapCount:gaps.length,snapshotSha256,gaps,historyTables};
}

/** Patch compatibility: keep current entities, retain/rebuild search and gaps. */
export function rebuildFtsAndGaps(db) {
  const hasActive=db.pragma('table_info(entities)').some(column=>column.name==='active');
  const entities=db.prepare(`SELECT * FROM entities ${hasActive?'WHERE active=1':''} ORDER BY entity_key`).all().map(entityFromUnifiedRow);
  return replaceUnifiedProjection(db,entities).gaps;
}

export function writeUnifiedDatabase({outDir,merged,rejected=[]}) {
  const entities=validateMerged(merged);
  fs.mkdirSync(path.join(outDir,'versions'),{recursive:true});
  const versionDir=fs.mkdtempSync(path.join(outDir,'versions','unified-'));
  const snapshotPath=path.join(versionDir,DB_NAME),db=new Database(snapshotPath);
  let result;
  try {
    db.pragma('journal_mode = PERSIST');db.pragma('temp_store = MEMORY');db.pragma('foreign_keys = ON');db.pragma('synchronous = FULL');
    result=replaceUnifiedProjection(db,entities);
    if (db.pragma('integrity_check',{simple:true})!=='ok') throw new Error('Unified SQLite integrity failure');
  } finally {db.close();}
  for (const [filename,value] of Object.entries({'unified-entities.json':entities,'rejected-records.json':rejected,'manifest.json':{entityCount:result.entityCount,gapCount:result.gapCount,rejectedCount:rejected.length,snapshotSha256:result.snapshotSha256,coverageScope:'loaded_records_only',completeSrdCoverageVerified:false}})) fs.writeFileSync(path.join(versionDir,filename),`${JSON.stringify(value,null,2)}\n`,{flag:'wx'});
  const dbPath=path.join(outDir,DB_NAME),pending=`${dbPath}.pending-${crypto.randomUUID()}`;
  fs.symlinkSync(path.relative(outDir,snapshotPath),pending);
  let moved;
  if (fs.existsSync(dbPath)&&!fs.lstatSync(dbPath).isSymbolicLink()) {moved=path.join(versionDir,'previous-unified.sqlite');fs.renameSync(dbPath,moved);}
  try {fs.renameSync(pending,dbPath);}catch(error){if(moved)fs.renameSync(moved,dbPath);throw error;}
  return {...result,dbPath,snapshotPath,versionDir,rejectedCount:rejected.length};
}

export function main(argv=process.argv.slice(2)) {
  const args={};
  for (const argument of argv) {
    const match=argument.match(/^--(out|input|demo-dir)=(.+)$/);
    if (!match||Object.hasOwn(args,match[1])) throw new Error(`Invalid argument: ${argument}`);
    args[match[1]]=match[2];
  }
  const sourceDir=path.resolve(args['demo-dir']??path.join(ROOT,'data/sources_demo'));
  const inputs=args.input?[path.resolve(args.input)]:['open5e_v2_slice.json','dnd5eapi_2024_slice.json','foundry_srd521_slice.json','errata_2025_override.json'].map(filename=>path.join(sourceDir,filename));
  const raw=inputs.flatMap(filename=>JSON.parse(fs.readFileSync(filename,'utf8')));
  const merged=mergeIncomingRecords(raw);
  const result=writeUnifiedDatabase({outDir:path.resolve(ROOT,args.out??'data/unified-srd-2024'),...merged});
  console.log(JSON.stringify({status:'ok',...result},null,2));return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try{main();}catch(error){console.error(JSON.stringify({status:'error',component:'unified-merge',message:error.message}));process.exitCode=1;}
}
