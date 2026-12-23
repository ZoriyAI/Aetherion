import fs from 'node:fs';
import {createHash} from 'node:crypto';
import type Database from 'better-sqlite3';

/** Immutable input identity. This grants storage precedence, never rule activation. */
export const CANONICAL_BOOKS_SOURCE_SHA256='66c552f6ff9109b25bfb3c92335fadb3ccebf3f10603ab0a3b890a9d4be6bd71';
export const CANONICAL_BOOKS_SOURCE_PATH=new URL('../../data/aetherion-canonical-books2024.json',import.meta.url);
export interface CanonicalBookRecord {
 entity_key:string;entity_type:string;slug:string;name_en:string;name_ru:string;name_en_norm:string;name_ru_norm:string;
 short_hint_ru:string;short_hint_en:string;source_system:string;source_priority:number;
 taxonomy:Record<string,unknown>;book_citation:Record<string,unknown>;payload:Record<string,unknown>;content_hash:string;
}
export interface CanonicalBooksBundle {
 records:CanonicalBookRecord[];source_priority_table:Record<string,number>;total_records:number;counts_by_type:Record<string,number>;
 [key:string]:unknown;
}
function ordered(value:unknown):unknown {
 if(Array.isArray(value))return value.map(ordered);
 if(value!==null&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,entry])=>[key,ordered(entry)]));
 return value;
}
export const canonicalBookJson=(value:unknown):string=>JSON.stringify(ordered(value));
export const canonicalBookPayloadHash=(payload:unknown):string=>createHash('sha256').update(JSON.stringify(payload)).digest('hex');
export const canonicalBookRecordHash=(record:CanonicalBookRecord):string=>createHash('sha256').update(canonicalBookJson(record)).digest('hex');
export function readCanonicalBooksSource():CanonicalBooksBundle {
 const bytes=fs.readFileSync(CANONICAL_BOOKS_SOURCE_PATH);
 if(createHash('sha256').update(bytes).digest('hex')!==CANONICAL_BOOKS_SOURCE_SHA256)throw new Error('CANONICAL_SOURCE_FILE_CHANGED');
 const bundle=JSON.parse(bytes.toString('utf8')) as CanonicalBooksBundle;
 if(bundle.total_records!==110||!Array.isArray(bundle.records)||bundle.records.length!==110)throw new Error('CANONICAL_SOURCE_COUNT_INVALID');
 const keys=new Set<string>();const counts:Record<string,number>={};
 for(const record of bundle.records){
  if(keys.has(record.entity_key)||record.entity_key!==`${record.entity_type}:${record.slug}`||record.payload.id!==record.slug)throw new Error('CANONICAL_SOURCE_IDENTITY_INVALID');
  if(record.source_system!=='canonical-books-2024'||record.source_priority!==bundle.source_priority_table[record.source_system])throw new Error('CANONICAL_SOURCE_PRIORITY_INVALID');
  if(canonicalBookPayloadHash(record.payload)!==record.content_hash)throw new Error('CANONICAL_SOURCE_PAYLOAD_HASH_INVALID');
  keys.add(record.entity_key);counts[record.entity_type]=(counts[record.entity_type]??0)+1;
 }
 if(canonicalBookJson(counts)!==canonicalBookJson(bundle.counts_by_type))throw new Error('CANONICAL_SOURCE_COUNTS_INVALID');
 return bundle;
}
export function canonicalBookProjection(record:CanonicalBookRecord):Record<string,string|number> {
 return {
  entity_key:record.entity_key,entity_type:record.entity_type,slug:record.slug,name_en:record.name_en,name_ru:record.name_ru,
  name_en_norm:record.name_en_norm,name_ru_norm:record.name_ru_norm,short_hint_ru:record.short_hint_ru,short_hint_en:record.short_hint_en,
  source_system:record.source_system,source_priority:record.source_priority,taxonomy_json:JSON.stringify(record.taxonomy),
  book_citation_json:JSON.stringify(record.book_citation),aetherion_native_json:JSON.stringify(record.payload),raw_json:JSON.stringify(record),
  content_hash:record.content_hash,record_hash:canonicalBookRecordHash(record),admission_status:'reference',
 };
}
export function assertCanonicalBookRow(row:Record<string,unknown>,record:CanonicalBookRecord):void {
 for(const [column,value] of Object.entries(canonicalBookProjection(record)))if(row[column]!==value)throw new Error(`CANONICAL_STORED_FACT_CONFLICT:${record.entity_key}:${column}`);
 if(canonicalBookPayloadHash(JSON.parse(String(row.aetherion_native_json)))!==row.content_hash)throw new Error('CANONICAL_STORED_PAYLOAD_HASH_INVALID');
 if(canonicalBookRecordHash(JSON.parse(String(row.raw_json)))!==row.record_hash)throw new Error('CANONICAL_STORED_RECORD_HASH_INVALID');
}
/** Pure read-only check; immutable source facts remain reference-only. */
export function assertCanonicalBooksIntegrity(db:Database.Database):{recordCount:number;payloadHashesVerified:number;recordHashesVerified:number;sourceSha256:string;referenceOnly:true} {
 const bundle=readCanonicalBooksSource();
 const rows=db.prepare("SELECT * FROM aetherion_native_entities WHERE source_system='canonical-books-2024' ORDER BY entity_key").all() as Array<Record<string,unknown>>;
 if(rows.length!==bundle.records.length)throw new Error('CANONICAL_STORED_COUNT_INVALID');
 const expected=new Map(bundle.records.map(record=>[record.entity_key,record]));
 for(const row of rows){const record=expected.get(String(row.entity_key));if(!record)throw new Error('CANONICAL_STORED_IDENTITY_INVALID');assertCanonicalBookRow(row,record);}
 return {recordCount:rows.length,payloadHashesVerified:rows.length,recordHashesVerified:rows.length,sourceSha256:CANONICAL_BOOKS_SOURCE_SHA256,referenceOnly:true};
}
