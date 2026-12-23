#!/usr/bin/env node
/** Upsert immutable book source facts into a separate reference-only table. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
import {CANONICAL_BOOKS_SOURCE_PATH,CANONICAL_BOOKS_SOURCE_SHA256,readCanonicalBooksSource,canonicalBookJson,canonicalBookPayloadHash,canonicalBookProjection,assertCanonicalBookRow,assertCanonicalBooksIntegrity} from '../src/srd-adapter/books-integrity.ts';
import {CANONICAL_BOOKS_V1_TO_V2,assertCanonicalBookV1ToV2Transition} from './srd-book-transition.mjs';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
export {assertCanonicalBooksIntegrity};
const hasTable=(db,name)=>Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name));
function validateInput(bundle,trusted){
 if(!bundle||!Array.isArray(bundle.records)||!bundle.records.length)throw new Error('BOOK_RECORDS_REQUIRED');
 if(bundle.source_priority_table&&canonicalBookJson(bundle.source_priority_table)!==canonicalBookJson(trusted.source_priority_table))throw new Error('BOOK_PRIORITY_TABLE_FORGED');
 if(bundle.total_records!==undefined&&bundle.total_records!==bundle.records.length)throw new Error('BOOK_RECORD_COUNT_MISMATCH');
 if(bundle.records.some(record=>record?.source_system==='canonical-books-2024'))for(const [key,value] of Object.entries(bundle))if(key!=='records'&&(!Object.hasOwn(trusted,key)||canonicalBookJson(value)!==canonicalBookJson(trusted[key])))throw new Error('BOOK_BUNDLE_METADATA_FORGED');
 const expected=new Map(trusted.records.map(record=>[record.entity_key,record])),seen=new Set();
 for(const record of bundle.records){
  if(!record||typeof record.entity_key!=='string'||record.entity_key!==`${record.entity_type}:${record.slug}`||!record.payload||typeof record.payload!=='object'||Array.isArray(record.payload)||record.payload.id!==record.slug)throw new Error('BOOK_RECORD_IDENTITY_INVALID');
  if(seen.has(record.entity_key))throw new Error('BOOK_DUPLICATE_ENTITY_KEY');seen.add(record.entity_key);
  if(!Object.hasOwn(trusted.source_priority_table,record.source_system)||record.source_priority!==trusted.source_priority_table[record.source_system])throw new Error('BOOK_SOURCE_PRIORITY_FORGED');
  const payloadHash=canonicalBookPayloadHash(record.payload);
  if(record.content_hash!==undefined&&record.content_hash!==payloadHash)throw new Error('BOOK_PAYLOAD_HASH_FORGED');
  if(record.source_system==='canonical-books-2024'){
   if(!expected.has(record.entity_key)||canonicalBookJson(record)!==canonicalBookJson(expected.get(record.entity_key)))throw new Error('BOOK_IMMUTABLE_SOURCE_CONFLICT');
  }
 }
 if(bundle.records.some(record=>record.source_system==='canonical-books-2024')&&(bundle.records.length!==trusted.records.length||bundle.records.some(record=>record.source_system!=='canonical-books-2024')))throw new Error('BOOK_CANONICAL_BUNDLE_INCOMPLETE');
}
export function ensureCanonicalBooksSchema(db){
 db.exec(`CREATE TABLE IF NOT EXISTS aetherion_native_entities (
 entity_key TEXT PRIMARY KEY,entity_type TEXT NOT NULL,slug TEXT NOT NULL,name_en TEXT NOT NULL,name_ru TEXT NOT NULL,
 name_en_norm TEXT NOT NULL,name_ru_norm TEXT NOT NULL,short_hint_ru TEXT NOT NULL,short_hint_en TEXT NOT NULL,
 source_system TEXT NOT NULL,source_priority INTEGER NOT NULL,taxonomy_json TEXT NOT NULL CHECK(json_valid(taxonomy_json)),
 book_citation_json TEXT NOT NULL CHECK(json_valid(book_citation_json)),aetherion_native_json TEXT NOT NULL CHECK(json_valid(aetherion_native_json)),
 raw_json TEXT NOT NULL CHECK(json_valid(raw_json)),content_hash TEXT NOT NULL,record_hash TEXT NOT NULL,
 admission_status TEXT NOT NULL CHECK(admission_status='reference'),updated_at TEXT NOT NULL)`);
 const columns=new Set(db.pragma('table_info(aetherion_native_entities)').map(column=>column.name));
 for(const [name,type] of [['taxonomy_json','TEXT'],['book_citation_json','TEXT'],['record_hash','TEXT'],['admission_status','TEXT']])if(!columns.has(name))db.exec(`ALTER TABLE aetherion_native_entities ADD COLUMN ${name} ${type}`);
 if(!columns.has('source_priority'))throw new Error('BOOK_EXISTING_PRIORITY_UNKNOWN');
 for(const [name,column] of [['idx_books_ru_norm','name_ru_norm'],['idx_books_en_norm','name_en_norm'],['idx_books_slug','slug'],['idx_books_type','entity_type']])db.exec(`CREATE INDEX IF NOT EXISTS ${name} ON aetherion_native_entities(${column})`);
}

/** Existing caller transactions receive a nested savepoint. No srd_native,
 * typed source, FTS or rule-engine table is read as an authority or modified.
 */
export function upsertCanonicalBooks(db,bundle){
 const trusted=readCanonicalBooksSource();validateInput(bundle,trusted);
 const stats={totalInBundle:bundle.records.length,inserted:0,overwrittenLowerPriority:0,updatedSamePriority:0,unchangedSkipped:0,protectedHigherPriority:0,rejectedByGate:0,changedRows:0};
 const overwrittenKeys=[],transitionedKeys=[];
 if(!db.inTransaction){db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');db.pragma('foreign_keys=ON');}
 db.transaction(()=>{
  const existing=hasTable(db,'aetherion_native_entities')?new Map(db.prepare('SELECT * FROM aetherion_native_entities').all().map(row=>[row.entity_key,row])):new Map();
  const decisions=[];
  for(const record of bundle.records){
   const old=existing.get(record.entity_key);
   if(old&&(!Object.hasOwn(trusted.source_priority_table,old.source_system)||old.source_priority!==trusted.source_priority_table[old.source_system]))throw new Error('BOOK_STORED_PRIORITY_CONFLICT');
   if(old&&old.source_priority>record.source_priority){stats.protectedHigherPriority++;continue;}
   if(record.source_system!=='canonical-books-2024')throw new Error('BOOK_UNTRUSTED_SOURCE_WRITE');
   if(old&&old.source_priority===record.source_priority){
    try{assertCanonicalBookRow(old,record);stats.unchangedSkipped++;continue;}
    catch(error){
     if(!error.message.startsWith('CANONICAL_STORED_FACT_CONFLICT:'))throw error;
     transitionedKeys.push(assertCanonicalBookV1ToV2Transition(old,record));
     stats.updatedSamePriority++;
    }
    decisions.push(record);continue;
   }
   if(old){stats.overwrittenLowerPriority++;overwrittenKeys.push({entity_key:record.entity_key,previousSource:old.source_system,previousPriority:old.source_priority,newSource:record.source_system,newPriority:record.source_priority});}
   else stats.inserted++;
   decisions.push(record);
  }
  if(decisions.length){
   ensureCanonicalBooksSchema(db);
   const columns=Object.keys(canonicalBookProjection(decisions[0])).concat('updated_at');
   const statement=db.prepare(`INSERT INTO aetherion_native_entities(${columns.join(',')}) VALUES (${columns.map(column=>'@'+column).join(',')}) ON CONFLICT(entity_key) DO UPDATE SET ${columns.filter(column=>column!=='entity_key').map(column=>`${column}=excluded.${column}`).join(',')}`);
   for(const record of decisions)stats.changedRows+=statement.run({...canonicalBookProjection(record),updated_at:new Date().toISOString()}).changes;
  }
  if(bundle.records.some(record=>record.source_system==='canonical-books-2024'))assertCanonicalBooksIntegrity(db);
 })();
 return {stats,overwrittenKeys,transitionedKeys,sourceTransition:transitionedKeys.length?CANONICAL_BOOKS_V1_TO_V2:null,rejected:[],sourceSha256:CANONICAL_BOOKS_SOURCE_SHA256,referenceOnly:true,hashCoverage:{content_hash:'payload JSON in original property order',record_hash:'complete immutable source record, sorted object keys'}};
}
function assertOfflineFile(filename){
 const resolved=path.resolve(filename),root=path.parse(resolved).root;let current=root;
 for(const segment of resolved.slice(root.length).split(path.sep)){current=path.join(current,segment);if(fs.lstatSync(current).isSymbolicLink())throw new Error('BOOK_CLI_SYMLINK_FORBIDDEN');}
 const stat=fs.statSync(resolved,{bigint:true});if(!stat.isFile()||stat.nlink!==1n)throw new Error('BOOK_CLI_PRIVATE_COPY_REQUIRED');
 if(resolved.startsWith(ROOT)||process.env.AETHERION_SRD_DB&&resolved===fs.realpathSync(process.env.AETHERION_SRD_DB))throw new Error('BOOK_CLI_ACTIVE_SNAPSHOT_FORBIDDEN');
 for(const pid of fs.readdirSync('/proc').filter(name=>/^\d+$/.test(name))){
  let files;try{files=fs.readdirSync(`/proc/${pid}/fd`);}catch(error){if(['ENOENT','EACCES','EPERM'].includes(error.code))continue;throw error;}
  for(const descriptor of files){let opened;try{opened=fs.statSync(`/proc/${pid}/fd/${descriptor}`,{bigint:true});}catch(error){if(['ENOENT','EACCES','EPERM','ESRCH'].includes(error.code))continue;throw error;}if(opened.isFile()&&opened.dev===stat.dev&&opened.ino===stat.ino)throw new Error('BOOK_CLI_DATABASE_IN_USE');}
 }
 const fd=fs.openSync(resolved,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{const header=Buffer.alloc(100);fs.readSync(fd,header,0,100,0);if(header[18]===2||header[19]===2)throw new Error('BOOK_CLI_WAL_FORBIDDEN');}finally{fs.closeSync(fd);}
 for(const suffix of ['-wal','-shm'])if(fs.lstatSync(resolved+suffix,{throwIfNoEntry:false}))throw new Error('BOOK_CLI_SIDECAR_PRESENT');
 const journal=fs.lstatSync(resolved+'-journal',{throwIfNoEntry:false});if(journal){if(!journal.isFile()||journal.nlink!==1)throw new Error('BOOK_CLI_UNSAFE_JOURNAL');const fd=fs.openSync(resolved+'-journal','r');try{const header=Buffer.alloc(8);fs.readSync(fd,header,0,8,0);if(header.some(byte=>byte!==0))throw new Error('BOOK_CLI_HOT_JOURNAL');}finally{fs.closeSync(fd);}}
 return resolved;
}
export function importCanonicalBooksJson(dbOrPath,jsonPath=CANONICAL_BOOKS_SOURCE_PATH,reportOutPath=null){
 const bundle=JSON.parse(fs.readFileSync(jsonPath,'utf8'));
 let db,owned=false;
 if(typeof dbOrPath==='string'){db=new Database(assertOfflineFile(dbOrPath),{fileMustExist:true});owned=true;}else db=dbOrPath;
 let result;try{result=upsertCanonicalBooks(db,bundle);}finally{if(owned)db.close();}
 if(reportOutPath){const target=path.resolve(reportOutPath);fs.mkdirSync(path.dirname(target),{recursive:true});const output=fs.lstatSync(target,{throwIfNoEntry:false})?`${target}.${crypto.randomUUID()}.json`:target;fs.writeFileSync(output,`${JSON.stringify(result,null,2)}\n`,{flag:'wx',mode:0o600});result.reportPath=output;}
 return result;
}
export function main(argv=process.argv.slice(2)){
 const args={};for(let index=0;index<argv.length;index++){const match=argv[index].match(/^--(db|json|report-out)(?:=(.+))?$/);if(!match||Object.hasOwn(args,match[1]))throw new Error('BOOK_CLI_ARGUMENT_INVALID');const value=match[2]??argv[++index];if(!value||value.startsWith('--'))throw new Error('BOOK_CLI_ARGUMENT_VALUE_REQUIRED');args[match[1]]=value;}
 if(!args.db)throw new Error('BOOK_CLI_EXPLICIT_OFFLINE_DB_REQUIRED');
 const result=importCanonicalBooksJson(args.db,args.json??CANONICAL_BOOKS_SOURCE_PATH,args['report-out']??null);console.log(JSON.stringify(result,null,2));return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{main();}catch(error){console.error(JSON.stringify({status:'error',component:'canonical-books-import',message:error.message}));process.exitCode=1;}}
