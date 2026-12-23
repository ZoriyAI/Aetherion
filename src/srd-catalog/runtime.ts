import {UnifiedSrdCatalogService} from '../srd-unified/catalog-service.ts'
import {lstatSync,realpathSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {SrdCatalogService} from './catalog-service.ts'

export const defaultCatalogPath=fileURLToPath(new URL('../../data/srd-2024/aetherion-srd-2024.sqlite',import.meta.url))
type CatalogIdentity=ReturnType<SrdCatalogService['assertCatalogIntegrity']>
let current: {service:SrdCatalogService,unified?:UnifiedSrdCatalogService,identity:Readonly<CatalogIdentity & {bilingualSha256?:string}>}|undefined

/** One pinned read-only file per server lifetime. Publishing a newer snapshot never hot-swaps an active table. */
export function initializeSrdCatalog(path=process.env.AETHERION_SRD_DB||defaultCatalogPath): SrdCatalogService|undefined {
 if(current)throw new Error('SRD catalog is already initialized')
 // The embedded rules can still be tested in a source checkout without running an import.
 // A broken link or an explicit path must never cause silent fallback.
 if(path===defaultCatalogPath&&!process.env.AETHERION_SRD_DB&&!process.env.AETHERION_SRD_SHA256&&!lstatSync(path,{throwIfNoEntry:false}))return undefined
 const snapshot=realpathSync(path)
 const service=new SrdCatalogService(snapshot)
 let unified:UnifiedSrdCatalogService|undefined
 try{
  const identity=Object.freeze(service.assertCatalogIntegrity())
  if(process.env.AETHERION_SRD_SHA256&&identity.snapshotSha256!==process.env.AETHERION_SRD_SHA256)throw new Error('Unexpected SRD snapshot')
  if(service.hasBilingualIndex())unified=new UnifiedSrdCatalogService(snapshot)
  const bilingualSha256=unified?.assertCatalogIntegrity().snapshotSha256
  current={service,unified,identity:Object.freeze({...identity,bilingualSha256})}
  return service
 }catch(err){unified?.close();service.close();throw err}
}
export function srdCatalog(){return current?.service}
export function srdSnapshot(){return current?.identity}
export function bilingualSrd(){return current?.unified}
export function closeSrdCatalog(){current?.unified?.close();current?.service.close();current=undefined}

/** Old saves have no revision. Bind these on their first committed write, never on the client. */
export function bindSrdSnapshot(state:object){
 const revision=srdSnapshot()?.snapshotSha256
 const saved=(state as {srdSnapshotSha256?:string}).srdSnapshotSha256
 if(saved!==undefined&&saved!==revision)throw new Error('srd_snapshot_mismatch')
 if(revision)Object.assign(state,{srdSnapshotSha256:revision})
}
