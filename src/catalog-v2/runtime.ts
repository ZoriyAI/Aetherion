import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import Database from 'better-sqlite3'
import {srdSnapshot} from '../srd-catalog/runtime.ts'
import {REGISTRY_SHA256} from './registry.ts'

type SourceIdentity={snapshotSha256:string;bilingualSha256?:string}
export function openVerifiedCatalog(path:string,expectedHash:string,source:SourceIdentity|undefined){
 if(!/^[0-9a-f]{64}$/.test(expectedHash))throw Error('catalog_v2_expected_sha256_required')
 // Open exactly the bytes just measured. Never follow a replaced link or an adjacent WAL afterwards.
 const image=readFileSync(path)
 const snapshotSha256=createHash('sha256').update(image).digest('hex')
 if(snapshotSha256!==expectedHash)throw Error('catalog_v2_snapshot_mismatch')
 const db=new Database(image,{readonly:true})
 try{
  db.pragma('foreign_keys = ON')
  db.pragma('temp_store = MEMORY')
  db.pragma('query_only = ON')
  db.pragma('trusted_schema = OFF')
  if(db.pragma('user_version',{simple:true})!==2||db.pragma('integrity_check',{simple:true})!=='ok'||(db.pragma('foreign_key_check') as unknown[]).length)throw Error('invalid_catalog_v2')
  const meta=Object.fromEntries(db.prepare('SELECT key,value FROM catalog_meta').raw().all() as [string,string][])
  if(meta.registrySha256!==REGISTRY_SHA256)throw Error('catalog_v2_registry_mismatch')
  if(!source?.bilingualSha256)throw Object.assign(Error('catalog_v2_source_mismatch: AETHERION_CATALOG_V2 requires a verified bilingual SRD source; configure matching AETHERION_SRD_DB and AETHERION_SRD_SHA256'),{code:'catalog_v2_source_mismatch'})
  if(source.snapshotSha256!==meta.catalogSnapshotSha256||source.bilingualSha256!==meta.unifiedSnapshotSha256)throw Object.assign(Error('catalog_v2_source_mismatch: AETHERION_SRD_DB and AETHERION_SRD_SHA256 must identify the SRD source used to build AETHERION_CATALOG_V2'),{code:'catalog_v2_source_mismatch'})
  const identity=Object.freeze({snapshotSha256,registrySha256:REGISTRY_SHA256})
  return {db,identity,close:()=>db.close()}
 }catch(error){db.close();throw error}
}
let current:ReturnType<typeof openVerifiedCatalog>|undefined
export function initializeCatalogV2(){
 const path=process.env.AETHERION_CATALOG_V2, hash=process.env.AETHERION_CATALOG_V2_SHA256
 if(current)throw Error('catalog_v2_already_open')
 if(!path&&!hash)return
 if(!path||!hash)throw Error('catalog_v2_requires_file_and_sha256')
 current=openVerifiedCatalog(path,hash,srdSnapshot())
}
export function activeCatalogIdentity(){return current?.identity}
export function closeCatalogV2(){current?.close();current=undefined}

import {queryCatalog,type CatalogQuery} from './query.ts'
/** Server-only reference data. Always absent when catalog v2 has not been selected. */
export function selectTemplates(query:CatalogQuery){
 return current&&queryCatalog(current.db,query)
}
export function catalogReferenceTargets(key:string):string[]|undefined{
 if(!current)return
 return current.db.prepare('SELECT entity_id FROM canonical_key_aliases WHERE legacy_key=? ORDER BY entity_id').pluck().all(key) as string[]
}
// Translate identity, never display names. The public index additionally namespaces
// taxonomies by category. An unresolved book key must not fall through to FTS.
export function catalogPublicKey(id:string):string|undefined{
 if(!current)return id
 if(id.startsWith('market:')){
  return current.db.prepare('SELECT offer_id FROM trade_offers WHERE offer_id=?').pluck().get(id) as string|undefined
 }
 const entry=current.db.prepare(`SELECT legacy_key,domain,category FROM catalog_entities
  WHERE entity_id=? AND admission IN ('accepted','reference')`).get(id) as
  {legacy_key:string;domain:string;category:string}|undefined
 if(!entry)return
 const slug=entry.legacy_key.slice(entry.legacy_key.indexOf(':')+1)
 return entry.domain==='rule_taxonomy'?'rule_taxonomy:'+entry.category+':'+slug:entry.legacy_key
}
export function offerTarget(id:string):{entityId:string|null;ru:string|null;en:string|null}|undefined{
 if(!current)return
 const row=current.db.prepare(`SELECT o.entity_id AS entityId,e.name_ru AS ru,e.name_en AS en
  FROM trade_offers o LEFT JOIN catalog_entities e USING(entity_id) WHERE o.offer_id=?`).get('market:'+id)
 if(!row)throw Error('unmapped catalog offer')
 return row as {entityId:string|null;ru:string|null;en:string|null}
}
