import {installCampaignSchema} from './campaign-schema.ts'
import type Database from 'better-sqlite3'
import {activeCatalogIdentity} from './runtime.ts'

export type CatalogIdentity={snapshotSha256:string;registrySha256:string}
export type CatalogIdentityProvider=()=>CatalogIdentity|undefined
export type CampaignCatalogPin={campaignId:string;catalogSchemaVersion:number;catalogSnapshotSha256:string;registryVersion:number;registrySha256:string}
const sha256=/^[a-f0-9]{64}$/

/** A mismatch never rewrites the save's pin. Restore the named verified snapshot
 * and registry, configure the catalog runtime to open them, then reopen the save. */
export class CampaignCatalogPinError extends Error{
 readonly code='campaign_catalog_pin_mismatch'
 readonly required:CampaignCatalogPin
 readonly active:CatalogIdentity|undefined
 constructor(required:CampaignCatalogPin,active:CatalogIdentity|undefined){
  super(`campaign_catalog_pin_mismatch: campaign ${required.campaignId} requires catalog schema ${required.catalogSchemaVersion}, snapshot SHA256 ${required.catalogSnapshotSha256}, registry v${required.registryVersion} SHA256 ${required.registrySha256}. Restore these exact verified catalog/registry files, configure the catalog runtime to use them, and reopen the campaign; the pin has not changed.`)
  this.name='CampaignCatalogPinError';this.required=required;this.active=active
 }
}
function validIdentity(identity:CatalogIdentity|undefined){
 if(identity&&(!sha256.test(identity.snapshotSha256)||!sha256.test(identity.registrySha256)))throw new Error('invalid_catalog_identity')
 return identity&&{...identity}
}
function matches(pin:CampaignCatalogPin,identity:CatalogIdentity|undefined){
 return pin.catalogSchemaVersion===2&&pin.registryVersion===2&&identity?.snapshotSha256===pin.catalogSnapshotSha256&&identity.registrySha256===pin.registrySha256
}

/** Version 1 of the additive campaign-side pin schema. All references are local:
 * catalog identity is checked explicitly because the catalog is a separate DB. */
export function openCampaignCatalogPins(db:Database.Database,identityProvider:CatalogIdentityProvider=activeCatalogIdentity){
 installCampaignSchema(db,`CREATE TABLE campaign_catalog_pins(
  campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id),
  catalog_schema_version INTEGER NOT NULL CHECK(catalog_schema_version=2),
  catalog_snapshot_sha256 TEXT NOT NULL CHECK(length(catalog_snapshot_sha256)=64 AND catalog_snapshot_sha256 NOT GLOB '*[^0-9a-f]*'),
  registry_version INTEGER NOT NULL CHECK(registry_version=2),
  registry_sha256 TEXT NOT NULL CHECK(length(registry_sha256)=64 AND registry_sha256 NOT GLOB '*[^0-9a-f]*'),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
 )`)
 // REPLACE can bypass SQLite delete triggers when recursive_triggers is off.
 // Check the installed definitions too: IF NOT EXISTS alone accepts a no-op trigger.
 db.transaction(()=>{
  for(const [suffix,operation,guard] of [
   ['no_delete','DELETE',''],
   ['no_update','UPDATE',''],
   ['no_replace','INSERT',' WHEN EXISTS (SELECT 1 FROM campaign_catalog_pins WHERE campaign_id=NEW.campaign_id)']
  ]){
   const name='campaign_catalog_pins_'+suffix
   const sql=`CREATE TRIGGER ${name} BEFORE ${operation} ON campaign_catalog_pins${guard}
    BEGIN SELECT RAISE(ABORT, 'immutable_catalog_pin'); END`
   const existing=db.prepare('SELECT sql FROM sqlite_schema WHERE name=? COLLATE NOCASE').pluck().get(name)
   if(existing===undefined)db.exec(sql)
   else if(String(existing).replace(/\s+/g,' ')!==sql.replace(/\s+/g,' '))throw Error('campaign catalog schema conflict: '+name)
  }
 })()
 const columns='campaign_id AS campaignId,catalog_schema_version AS catalogSchemaVersion,catalog_snapshot_sha256 AS catalogSnapshotSha256,registry_version AS registryVersion,registry_sha256 AS registrySha256'
 const find=db.prepare(`SELECT ${columns} FROM campaign_catalog_pins WHERE campaign_id=?`)
 const get=(campaignId:string)=>find.get(campaignId) as CampaignCatalogPin|undefined
 const capture=()=>validIdentity(identityProvider())
 function verify(campaignId:string){
  const pin=get(campaignId)
  const active=pin?capture():undefined
  if(pin&&!matches(pin,active))throw new CampaignCatalogPinError(pin,active)
  return pin
 }
 function isCompatible(campaignId:string){
  const pin=get(campaignId)
  return !pin||matches(pin,capture())
 }
 function verifyAll(){
  const pins=db.prepare(`SELECT ${columns} FROM campaign_catalog_pins`).all() as CampaignCatalogPin[]
  if(!pins.length)return
  const active=capture()
  for(const pin of pins)if(!matches(pin,active))throw new CampaignCatalogPinError(pin,active)
 }
 function verifyCaptured(campaignId:string,identity:CatalogIdentity|undefined){
  const current=capture()
  if(identity?.snapshotSha256===current?.snapshotSha256&&identity?.registrySha256===current?.registrySha256)return
  const required:CampaignCatalogPin={campaignId,catalogSchemaVersion:2,catalogSnapshotSha256:identity?.snapshotSha256??'',registryVersion:2,registrySha256:identity?.registrySha256??''}
  if(!identity)throw new Error('campaign_catalog_changed_during_creation: retry creation with the active verified catalog')
  throw new CampaignCatalogPinError(required,current)
 }
 function pinNew(campaignId:string,identity:CatalogIdentity|undefined){
  // Call only in the transaction that inserts a genuinely new campaigns row.
  // A missing catalog leaves no manufactured pin; a preexisting pin is never replaced.
  verifyCaptured(campaignId,identity)
  if(!identity)return
  db.prepare('INSERT INTO campaign_catalog_pins(campaign_id,catalog_schema_version,catalog_snapshot_sha256,registry_version,registry_sha256) VALUES(?,2,?,2,?)')
   .run(campaignId,identity.snapshotSha256,identity.registrySha256)
 }
 return {get,capture,verify,isCompatible,verifyAll,verifyCaptured,pinNew}
}
export type CampaignCatalogPins=ReturnType<typeof openCampaignCatalogPins>
