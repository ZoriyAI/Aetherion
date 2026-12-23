#!/usr/bin/env node
/** Offline native projection upgrade for an existing typed SRD snapshot.
 * Authoritative typed rows, source timestamps and search tables are never edited.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
import {compileNative,writeNativeIndex} from './srd-native-projection.mjs';
import {excludedItems} from '../src/srd-catalog/book-corrections.ts';
import {reviewedSpells} from './srd-reviewed-fields.mjs';
import {WeaponSchema,ArmorSchema,GearSchema,MagicItemSchema,SpellSchema,MonsterSchema,TaxonomyEntrySchema,canonicalCatalogJson} from '../src/srd-catalog/schema.ts';
import {verifyNativeIndex} from '../src/srd-catalog/native-index.ts';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const DEFAULT_DB=path.join(ROOT,'data/srd-2024/aetherion-srd-2024.sqlite');
const GROUPS={weapon:'weapons',armor:'armor',gear:'gear',magic_item:'magicItems',spell:'spells',monster:'monsters',weapon_mastery:'taxonomies',condition:'taxonomies',damage_type:'taxonomies'};
const SCHEMAS={weapon:WeaponSchema,armor:ArmorSchema,gear:GearSchema,magic_item:MagicItemSchema,spell:SpellSchema,monster:MonsterSchema,weapon_mastery:TaxonomyEntrySchema,condition:TaxonomyEntrySchema,damage_type:TaxonomyEntrySchema};
const sha=(bytes)=>crypto.createHash('sha256').update(bytes).digest('hex');
const fail=(code)=>{const error=new Error(code);error.code=code;throw error;};
const hasTable=(db,name)=>Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name));
const inodeEquals=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
function noSymlinkComponents(filename,allowMissing=false){
 const resolved=path.resolve(filename),parts=resolved.slice(path.parse(resolved).root.length).split(path.sep);
 let current=path.parse(resolved).root;
 for(const part of parts){current=path.join(current,part);let stat;try{stat=fs.lstatSync(current);}catch(error){if(allowMissing&&error.code==='ENOENT')return resolved;throw error;}if(stat.isSymbolicLink())fail('SYMLINK_TARGET_FORBIDDEN');}
 return resolved;
}
function protectedPath(filename){return filename===ROOT.slice(0,-1)||filename.startsWith(ROOT.endsWith(path.sep)?ROOT:ROOT+path.sep);}
function assertNoOpenDescriptors(stat){
 // Only descriptors referring to this exact inode matter. Unrelated processes
 // disappearing or hiding their descriptors do not block an offline copy.
 for(const pid of fs.readdirSync('/proc').filter(name=>/^\d+$/.test(name))){
  let descriptors;
  try{descriptors=fs.readdirSync(`/proc/${pid}/fd`);}catch(error){if(['ENOENT','EACCES','EPERM'].includes(error.code))continue;throw error;}
  for(const descriptor of descriptors){
   let opened;
   try{opened=fs.statSync(`/proc/${pid}/fd/${descriptor}`,{bigint:true});}catch(error){if(['ENOENT','EACCES','EPERM','ESRCH'].includes(error.code))continue;throw error;}
   if(opened.isFile()&&inodeEquals(stat,opened))fail('DATABASE_IN_USE');
  }
 }
}
function assertOffline(filename){
 const resolved=noSymlinkComponents(filename),stat=fs.statSync(resolved,{bigint:true});
 if(!stat.isFile()||stat.nlink!==1n)fail('REGULAR_PRIVATE_COPY_REQUIRED');
 if(protectedPath(resolved))fail('PROJECT_SNAPSHOT_FORBIDDEN');
 for(const protectedDb of [DEFAULT_DB,process.env.AETHERION_SRD_DB].filter(Boolean)){
  let active;try{active=fs.statSync(protectedDb,{bigint:true});}catch(error){if(error.code==='ENOENT')continue;throw error;}
  if(inodeEquals(stat,active))fail('ACTIVE_SNAPSHOT_FORBIDDEN');
 }
 assertNoOpenDescriptors(stat);
 const fd=fs.openSync(resolved,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const header=Buffer.alloc(100),count=fs.readSync(fd,header,0,100,0);
  if(count<100||header.subarray(0,16).toString('binary')!=='SQLite format 3\0')fail('SQLITE_HEADER_INVALID');
  if(header[18]===2||header[19]===2)fail('OFFLINE_WAL_NOT_SUPPORTED');
 }finally{fs.closeSync(fd);}
 for(const suffix of ['-wal','-shm'])if(fs.lstatSync(resolved+suffix,{throwIfNoEntry:false}))fail('SQLITE_SIDECAR_PRESENT');
 const journalStat=fs.lstatSync(resolved+'-journal',{throwIfNoEntry:false});
 if(journalStat){
  if(!journalStat.isFile()||journalStat.nlink!==1)fail('UNSAFE_SQLITE_JOURNAL');
  const journal=fs.openSync(resolved+'-journal','r');
  try{const header=Buffer.alloc(8);fs.readSync(journal,header,0,8,0);if(header.some(byte=>byte!==0))fail('SQLITE_HOT_JOURNAL');}finally{fs.closeSync(journal);}
 }
 return {filename:resolved,stat};
}
function readTypedSource(filename){
 const db=new Database(filename,{readonly:true,fileMustExist:true});
 try{
  if(!hasTable(db,'catalog_sync_rows')||!hasTable(db,'sync_meta'))fail('TYPED_SNAPSHOT_REQUIRED');
  if(db.pragma('integrity_check',{simple:true})!=='ok')fail('SOURCE_INTEGRITY_FAILED');
  const meta=Object.fromEntries(db.prepare('SELECT key,value FROM sync_meta').all().map(row=>[row.key,row.value]));
  if(meta.schemaVersion!=='1'||meta.license!=='CC-BY-4.0'||!['5.2','5.2.1'].includes(meta.srdVersion)||!/^[a-f0-9]{64}$/.test(meta.snapshotSha256??''))fail('TYPED_METADATA_INVALID');
  const payload=Object.fromEntries([...new Set(Object.values(GROUPS))].map(group=>[group,[]])),rawRows=new Map();
  const sourceRows=db.prepare('SELECT entity_type,slug,payload_json FROM catalog_sync_rows WHERE active=1 ORDER BY entity_type,slug').all();
  if(!sourceRows.length)fail('EMPTY_TYPED_SNAPSHOT');
  for(const stored of sourceRows){
   if(!Object.hasOwn(GROUPS,stored.entity_type))fail('UNSUPPORTED_TYPED_KIND');
   let raw;try{raw=JSON.parse(stored.payload_json);}catch{fail('TYPED_JSON_INVALID');}
   const parsed=SCHEMAS[stored.entity_type].safeParse(raw);
   if(!parsed.success||parsed.data.kind!==stored.entity_type||parsed.data.slug!==stored.slug||parsed.data.license!=='CC-BY-4.0'||parsed.data.srdVersion&&parsed.data.srdVersion!==meta.srdVersion)fail('TYPED_PAYLOAD_INVALID');
   rawRows.set(`${stored.entity_type}:${stored.slug}`,raw);payload[GROUPS[stored.entity_type]].push(parsed.data);
  }
  if(sha(canonicalCatalogJson(payload))!==meta.snapshotSha256)fail('SOURCE_DIGEST_MISMATCH');
  const labels=new Map();
  for(const [table,fixedKind] of [['items',null],['spells','spell'],['monsters','monster']]){
   if(!hasTable(db,table))continue;
   const columns=db.pragma(`table_info(${table})`),active=columns.some(column=>column.name==='active')?' WHERE active=1':'';
   for(const row of db.prepare(`SELECT slug,name_en,name_ru${fixedKind?'':',kind'} FROM ${table}${active}`).all()){
    const kind=fixedKind??row.kind;
    if(typeof row.name_ru==='string'&&row.name_ru.trim()&&row.name_ru.toLowerCase()!==row.name_en.toLowerCase())labels.set(`${kind}:${row.slug}`,{name:row.name_ru});
   }
  }
  return {meta,payload,rawRows,lookup:row=>labels.get(`${row.kind}:${row.slug}`)};
 }finally{db.close();}
}
function reportPath(requested,filename){
 const candidate=path.resolve(requested??`${filename}.native-quarantine.json`),parent=path.dirname(candidate);
 noSymlinkComponents(parent,true);fs.mkdirSync(parent,{recursive:true});noSymlinkComponents(parent);
 if(!fs.existsSync(candidate)&&!fs.lstatSync(candidate,{throwIfNoEntry:false}))return candidate;
 const extension=path.extname(candidate),stem=candidate.slice(0,candidate.length-extension.length);
 return `${stem}.${crypto.randomUUID()}${extension}`;
}
function saveReport(filename,report){fs.writeFileSync(filename,`${JSON.stringify(report,null,2)}\n`,{flag:'wx',mode:0o600});if(JSON.parse(fs.readFileSync(filename,'utf8')).migration.sourceSha256!==report.migration.sourceSha256)fail('REPORT_READBACK_FAILED');}
function sourceFingerprint(db){
 const meta=db.prepare("SELECT key,value FROM sync_meta WHERE key NOT IN ('nativeSha256') ORDER BY key").all();
 const rows=db.prepare('SELECT * FROM catalog_sync_rows ORDER BY entity_type,slug').all();
 return sha(JSON.stringify({meta,rows}));
}

export function migrateSqliteDatabase(dbPath,quarantineOutPath=null){
 const offline=assertOffline(dbPath),beforeBytes=fs.readFileSync(offline.filename),fileSha256=sha(beforeBytes);
 const source=readTypedSource(offline.filename);
 const reviewed=reviewedSpells(structuredClone(source.payload));
 const reviewedCastingTimeChanges=reviewed.spells.filter(row=>row.castingTime!==source.rawRows.get(`spell:${row.slug}`).castingTime).map(row=>({slug:row.slug,...row.provenance.castingTimeCorrection}));
 const compiled=compileNative(reviewed,source.lookup,source.meta.snapshotSha256,{rawRows:source.rawRows});
 const stats={processed:compiled.rows.length,insertedOrUpdated:0,unchangedSkipped:0,quarantined:compiled.summary.notAdmitted,rejected:compiled.summary.rejected,retired:0,totalChanges:0};
 // Keep the ten independently reviewed unsupported variants quarantined. A new
 // rejection or even an edited payload with the same slug still blocks rollout.
 const excluded=compiled.rows.filter(r=>r.kind==='magic_item'&&excludedItems.has(r.slug)&&
  r.status==='rejected'&&r.value_json===null&&r.issues_json==='["BOOK_MELEE_ONLY"]');
 const prior=excluded.map(r=>source.rawRows.get('magic_item:'+r.slug));
 const knownSet=prior.length===10&&sha(canonicalCatalogJson({excluded:prior}))==='5c61a09f994260f1d37e88b0f3d16a286d10bc8c36ff894253072add60a6b30f';
 stats.reviewedExclusions=knownSet?excluded.length:0;
 const exclusions=excluded.map(({kind,slug,status,issues_json})=>({kind,slug,status,issues:JSON.parse(issues_json)}));
 stats.quarantined+=exclusions.length;
 const quarantinePath=reportPath(quarantineOutPath,offline.filename);
 const report={...compiled.report,stats,migration:{sourceSha256:source.meta.snapshotSha256,sourceFileSha256:fileSha256,sourceUnchanged:true,reviewedCastingTimeChanges,backupPath:null,status:'blocked'},quarantine:[...compiled.report.nonAdmitted,...exclusions]};
 if(compiled.summary.rejected!==stats.reviewedExclusions){saveReport(quarantinePath,report);return {status:'blocked',stats,quarantine:report.quarantine,corrections:report.corrections,quarantinePath,backupPath:null};}
 assertOffline(offline.filename);
 if(sha(fs.readFileSync(offline.filename))!==fileSha256)fail('SOURCE_CHANGED_DURING_VALIDATION');
 const backupPath=`${offline.filename}.pre-native-${crypto.randomUUID()}.sqlite`;
 fs.copyFileSync(offline.filename,backupPath,fs.constants.COPYFILE_EXCL);
 if(sha(fs.readFileSync(backupPath))!==fileSha256)fail('BACKUP_HASH_MISMATCH');
 const backupDb=new Database(backupPath,{readonly:true,fileMustExist:true});
 try{if(backupDb.pragma('integrity_check',{simple:true})!=='ok')fail('BACKUP_INTEGRITY_FAILED');}finally{backupDb.close();}
 const db=new Database(offline.filename,{fileMustExist:true});
 try{
  if(!inodeEquals(offline.stat,fs.statSync(offline.filename,{bigint:true})))fail('TARGET_IDENTITY_CHANGED');
  db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');db.pragma('foreign_keys=ON');db.pragma('synchronous=FULL');
  const originalSource=sourceFingerprint(db);
  const previous=hasTable(db,'srd_native')?db.prepare('SELECT * FROM srd_native').all():[];
  const byIdentity=new Map(previous.map(row=>[`${row.kind}:${row.slug}`,row])),desired=new Set(compiled.rows.map(row=>`${row.kind}:${row.slug}`));
  stats.unchangedSkipped=compiled.rows.filter(row=>{const old=byIdentity.get(`${row.kind}:${row.slug}`);return old?.active===1&&Object.entries(row).every(([key,value])=>old[key]===value);}).length;
  stats.retired=previous.filter(row=>row.active===1&&!desired.has(`${row.kind}:${row.slug}`)).length;
  const changesBefore=db.prepare('SELECT total_changes() count').get().count;
  db.transaction(()=>{
   stats.insertedOrUpdated=writeNativeIndex(db,compiled);
   const expected=compiled.rows.length-stats.unchangedSkipped+stats.retired;
   if(stats.insertedOrUpdated!==expected)fail('NATIVE_CHANGE_COUNT_MISMATCH');
   db.prepare("INSERT INTO sync_meta(key,value) VALUES('nativeSha256',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value IS NOT excluded.value").run(compiled.summary.nativeSha256);
   verifyNativeIndex(db,compiled.summary.nativeSha256,compiled.rows.length);
   if(sourceFingerprint(db)!==originalSource)fail('SOURCE_ROWS_CHANGED');
   if(db.pragma('integrity_check',{simple:true})!=='ok')fail('MIGRATED_INTEGRITY_FAILED');
  }).immediate();
  stats.totalChanges=db.prepare('SELECT total_changes() count').get().count-changesBefore;
 }finally{db.close();}
 const verified=new Database(offline.filename,{readonly:true,fileMustExist:true});
 try{verifyNativeIndex(verified,compiled.summary.nativeSha256,compiled.rows.length);}finally{verified.close();}
 report.migration={...report.migration,backupPath,status:'migrated'};saveReport(quarantinePath,report);
 return {status:'migrated',stats,quarantine:report.quarantine,corrections:report.corrections,quarantinePath,backupPath,nativeSha256:compiled.summary.nativeSha256};
}

export function main(argv=process.argv.slice(2)){
 const args={};
 for(let index=0;index<argv.length;index++){
  const argument=argv[index],match=argument.match(/^--(db|quarantine-out)(?:=(.+))?$/);
  if(!match||Object.hasOwn(args,match[1]))fail('INVALID_ARGUMENTS');
  const value=match[2]??argv[++index];if(!value||value.startsWith('--'))fail('MISSING_ARGUMENT_VALUE');args[match[1]]=value;
 }
 if(!args.db)fail('EXPLICIT_OFFLINE_DB_REQUIRED');
 const result=migrateSqliteDatabase(args.db,args['quarantine-out']??null);
 console.log(JSON.stringify(result,null,2));if(result.status==='blocked')process.exitCode=1;return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{main();}catch(error){console.error(JSON.stringify({status:'error',component:'sqlite-native-migration',code:error.code??'MIGRATION_FAILED',message:error.message}));process.exitCode=1;}
}
