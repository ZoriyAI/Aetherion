import type Database from 'better-sqlite3'
import {createHash} from 'node:crypto'

export interface NativeRow {
 kind:string; slug:string; status:'accepted'|'rejected'|'reference'; issues_json:string; value_json:string|null; raw_json:string; content_hash:string
}
export const nativeContentHash=(r:Omit<NativeRow,'content_hash'>)=>createHash('sha256')
 .update(JSON.stringify([r.kind,r.slug,r.status,r.issues_json,r.value_json,r.raw_json])).digest('hex')
export const nativeDigest=(rows:NativeRow[])=>createHash('sha256').update(JSON.stringify(rows.map(
 r=>[r.kind,r.slug,r.content_hash]))).digest('hex')

/** Called by the read-only runtime as well as by the publisher. Never mix two snapshot generations. */
export function verifyNativeIndex(db:Database.Database,expected:string,count:number){
 const rows=db.prepare('SELECT kind,slug,status,issues_json,value_json,raw_json,content_hash FROM srd_native WHERE active=1 ORDER BY kind,slug').all() as NativeRow[]
 if(rows.length!==count||rows.some(row=>nativeContentHash(row)!==row.content_hash)||nativeDigest(rows)!==expected)throw new Error('Native index digest or count mismatch')
 const orphan=db.prepare(`SELECT 1 FROM srd_native n LEFT JOIN catalog_sync_rows c
  ON c.entity_type=n.kind AND c.slug=n.slug AND c.active=1 WHERE n.active=1 AND c.slug IS NULL LIMIT 1`).get()
 if(orphan)throw new Error('Native index identity mismatch')
}
