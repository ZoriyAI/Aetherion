import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
import Database from 'better-sqlite3';
import {migrateSqliteDatabase} from '../scripts/migrate-existing-sqlite.mjs';
import {canonicalCatalogJson} from '../src/srd-catalog/schema.ts';
import {verifyNativeIndex} from '../src/srd-catalog/native-index.ts';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
// An isolated typed snapshot keeps this regression runnable before npm start, offline.
// Awaken is absent from the small starter set. SRD 5.2 p.111, CC BY 4.0.
import {buildSqliteFromCanonical} from '../scripts/sync-srd-2024.mjs';
function migrationFixture(){
 const awaken={kind:'spell',slug:'awaken',nameEn:'Awaken',sourceDocument:'srd-2024',
  license:'CC-BY-4.0',srdVersion:'5.2',level:5,school:'transmutation',castingTime:'8 hours',
  range:'Touch',components:['V','S','M'],materialComponent:'Agate, 1000+ GP, consumed',
  ritual:false,concentration:false,duration:'instantaneous',classes:['bard','druid'],
  descriptionEn:'Awakens a qualifying Beast or Plant.',higherLevelEn:null};
 const outDir=fs.mkdtempSync(path.join(os.tmpdir(),'aetherion-offline-source-'));
 const bundle={weapons:[],armor:[],gear:[],magicItems:[],spells:[awaken],monsters:[],taxonomies:[]};
 return buildSqliteFromCanonical({outDir,sourceMode:'open5e-v2',bundle}).dbPath;
}
const source=process.env.AETHERION_SRD_TEST_DB || migrationFixture();
const script=path.join(ROOT,'scripts/migrate-existing-sqlite.mjs');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
function copy(){const directory=fs.mkdtempSync(path.join(os.tmpdir(),'aetherion-native-migration-test-')),dbPath=path.join(directory,'offline-copy.sqlite');fs.copyFileSync(source,dbPath,fs.constants.COPYFILE_EXCL);return {directory,dbPath};}
function dbRun(filename,action,readonly=false){const db=new Database(filename,{readonly,fileMustExist:true});try{if(!readonly){db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');}return action(db);}finally{db.close();}}
function sourceRows(filename){return dbRun(filename,db=>{
 const result={};
 for(const table of ['catalog_sync_rows','items','spells','monsters','taxonomies','catalog_fts'])result[table]=db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
 result.meta=db.prepare("SELECT * FROM sync_meta WHERE key<>'nativeSha256' ORDER BY key").all();
 return result;
},true);}
const group={weapon:'weapons',armor:'armor',gear:'gear',magic_item:'magicItems',spell:'spells',monster:'monsters',condition:'taxonomies',damage_type:'taxonomies',weapon_mastery:'taxonomies'};
function mutateSpell(filename,slug,mutation){dbRun(filename,db=>{
 const raw=db.prepare("SELECT payload_json FROM catalog_sync_rows WHERE entity_type='spell' AND slug=? AND active=1").get(slug);
 assert.ok(raw,`Expected real spell ${slug}`);const row={...JSON.parse(raw.payload_json),...mutation};
 db.prepare("UPDATE catalog_sync_rows SET payload_json=?,content_sha256=? WHERE entity_type='spell' AND slug=?").run(JSON.stringify(row),sha(canonicalCatalogJson({row})),slug);
 db.prepare('UPDATE spells SET payload_json=? WHERE slug=?').run(JSON.stringify(row),slug);
 const payload=Object.fromEntries([...new Set(Object.values(group))].map(key=>[key,[]]));
 for(const stored of db.prepare('SELECT entity_type,payload_json FROM catalog_sync_rows WHERE active=1').all())payload[group[stored.entity_type]].push(JSON.parse(stored.payload_json));
 db.prepare("UPDATE sync_meta SET value=? WHERE key='snapshotSha256'").run(sha(canonicalCatalogJson(payload)));
});}

test('offline existing typed snapshot: reviewed metadata, untouched sources, exact backup and zero writes on repeat',()=>{
 const {directory,dbPath}=copy();mutateSpell(dbPath,'awaken',{castingTime:'1hour'});
 const originalBytes=fs.readFileSync(dbPath),originalSource=sourceRows(dbPath);
 const first=migrateSqliteDatabase(dbPath,path.join(directory,'quarantine.json'));
 assert.equal(first.status,'migrated');assert.ok(first.stats.processed>0);const denied=originalSource.catalog_sync_rows.filter(r=>r.entity_type==='magic_item'&&/^defender-(blowgun|dart|hand-crossbow|heavy-crossbow|light-crossbow|longbow|musket|pistol|shortbow|sling)$/.test(r.slug)&&r.active);
 assert.equal(first.stats.rejected,denied.length);
 assert.equal(first.stats.reviewedExclusions,denied.length);
 for(const item of denied){
  assert.ok(first.quarantine.some(q=>q.slug===item.slug&&q.status==='rejected'&&q.issues.includes('BOOK_MELEE_ONLY')));
  const row=dbRun(dbPath,db=>db.prepare("SELECT status,value_json FROM srd_native WHERE kind='magic_item' AND slug=?").get(item.slug),true);
  assert.deepEqual(row,{status:'rejected',value_json:null});
 }
 assert.deepEqual(fs.readFileSync(first.backupPath),originalBytes);
 assert.deepEqual(sourceRows(dbPath),originalSource);
 if(denied.length){
  const tampered=copy();
  dbRun(tampered.dbPath,db=>{
   const raw=JSON.parse(denied[0].payload_json);
   db.prepare("UPDATE catalog_sync_rows SET payload_json=? WHERE entity_type='magic_item' AND slug=?")
    .run(JSON.stringify({...raw,nameEn:raw.nameEn+' altered'}),raw.slug);
  });
  // Recompute the aggregate digest too. Identical slugs alone must never suffice.
  mutateSpell(tampered.dbPath,'awaken',{castingTime:'1hour'});
  const before=sha(fs.readFileSync(tampered.dbPath));
  const blocked=migrateSqliteDatabase(tampered.dbPath,path.join(tampered.directory,'review.json'));
  assert.equal(blocked.status,'blocked');
  assert.equal(blocked.stats.reviewedExclusions,0);
  assert.equal(blocked.stats.totalChanges,0);
  assert.equal(sha(fs.readFileSync(tampered.dbPath)),before);
 }
 const correction=first.corrections.find(row=>row.slug==='awaken');assert.equal(correction.original,'1hour');assert.equal(correction.corrected,'8 hours');
 dbRun(dbPath,db=>{
  const row=db.prepare("SELECT * FROM srd_native WHERE kind='spell' AND slug='awaken'").get();
  assert.equal(row.status,'accepted');assert.equal(JSON.parse(row.value_json).castingTimeMinutes,480);
  const raw=JSON.parse(row.raw_json);assert.equal(raw.casting_time??raw.castingTime,'1hour');assert.match(row.content_hash,/^[a-f0-9]{64}$/);
  verifyNativeIndex(db,first.nativeSha256,first.stats.processed);
 },true);
 const beforeRepeat=fs.readFileSync(dbPath),beforeNative=dbRun(dbPath,db=>db.prepare('SELECT * FROM srd_native ORDER BY kind,slug').all(),true);
 const second=migrateSqliteDatabase(dbPath,path.join(directory,'quarantine.json'));
 assert.equal(second.stats.insertedOrUpdated,0);assert.equal(second.stats.totalChanges,0);assert.equal(second.stats.unchangedSkipped,first.stats.processed);
 assert.deepEqual(fs.readFileSync(dbPath),beforeRepeat);assert.deepEqual(sourceRows(dbPath),originalSource);
 assert.deepEqual(dbRun(dbPath,db=>db.prepare('SELECT * FROM srd_native ORDER BY kind,slug').all(),true),beforeNative);
 assert.notEqual(first.quarantinePath,second.quarantinePath);assert.ok(fs.existsSync(first.quarantinePath));assert.ok(fs.existsSync(second.quarantinePath));
});

test('expected native rejection stops before database rollout and CLI exits nonzero with quarantine',()=>{
 const {directory,dbPath}=copy();mutateSpell(dbPath,'awaken',{castingTime:'unrecognized unsafe casting schedule'});
 const before=fs.readFileSync(dbPath),reportPath=path.join(directory,'failed-native.json');
 const result=spawnSync(process.execPath,[script,'--db',dbPath,'--quarantine-out',reportPath],{encoding:'utf8',cwd:os.tmpdir()});
 assert.equal(result.status,1,result.stderr);const outcome=JSON.parse(result.stdout);assert.equal(outcome.status,'blocked');
 assert.ok(outcome.stats.rejected>0);assert.equal(outcome.stats.insertedOrUpdated,0);assert.equal(outcome.backupPath,null);
 assert.deepEqual(fs.readFileSync(dbPath),before);assert.ok(JSON.parse(fs.readFileSync(reportPath)).quarantine.some(row=>row.slug==='awaken'));
});

test('foreign schema, symlink, hardlink, project database and open offline database are refused without changes',()=>{
 const {directory,dbPath}=copy(),before=fs.readFileSync(dbPath);
 const symlink=path.join(directory,'linked.sqlite');fs.symlinkSync(dbPath,symlink);
 assert.throws(()=>migrateSqliteDatabase(symlink),/SYMLINK_TARGET_FORBIDDEN/);
 const open=new Database(dbPath,{readonly:true,fileMustExist:true});
 try{assert.throws(()=>migrateSqliteDatabase(dbPath),/DATABASE_IN_USE/);}finally{open.close();}
 // Never attempt migration on a caller-provided source. Exercise the live path guard on a retained copy.
 const activeCopy=copy();
 const guarded=spawnSync(process.execPath,[script,'--db',activeCopy.dbPath],{encoding:'utf8',
  env:{...process.env,AETHERION_SRD_DB:activeCopy.dbPath}});
 assert.equal(guarded.status,1);assert.match(guarded.stderr,/ACTIVE_SNAPSHOT_FORBIDDEN/);
 assert.deepEqual(fs.readFileSync(activeCopy.dbPath),before);
 const separate=copy(),hard=path.join(separate.directory,'hard.sqlite');fs.linkSync(separate.dbPath,hard);
 assert.throws(()=>migrateSqliteDatabase(hard),/REGULAR_PRIVATE_COPY_REQUIRED/);
 const foreign=path.join(directory,'foreign.sqlite'),db=new Database(foreign);db.pragma('journal_mode=PERSIST');db.exec('CREATE TABLE foreign_data(value TEXT)');db.close();
 const foreignBytes=fs.readFileSync(foreign);assert.throws(()=>migrateSqliteDatabase(foreign),/TYPED_SNAPSHOT_REQUIRED/);assert.deepEqual(fs.readFileSync(foreign),foreignBytes);
 assert.deepEqual(fs.readFileSync(dbPath),before);
});

test('CLI accepts equals arguments from any cwd; second process migration changes zero rows',()=>{
 const {directory,dbPath}=copy();
 const first=JSON.parse(execFileSync(process.execPath,[script,`--db=${dbPath}`,`--quarantine-out=${path.join(directory,'cli.json')}`],{encoding:'utf8',cwd:os.tmpdir()}));
 const second=JSON.parse(execFileSync(process.execPath,[script,`--db=${dbPath}`,`--quarantine-out=${path.join(directory,'cli.json')}`],{encoding:'utf8',cwd:'/'}));
 assert.equal(first.status,'migrated');assert.equal(second.stats.insertedOrUpdated,0);assert.equal(second.stats.totalChanges,0);
 assert.equal(second.nativeSha256,first.nativeSha256);
 const failure=spawnSync(process.execPath,[script],{encoding:'utf8',cwd:'/'});assert.equal(failure.status,1);assert.match(failure.stderr,/EXPLICIT_OFFLINE_DB_REQUIRED/);
});
