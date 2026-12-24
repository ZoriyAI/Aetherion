import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import test from 'node:test'
import {buildCatalogV2} from '../scripts/build-catalog-v2.mjs'
import {openVerifiedCatalog,initializeCatalogV2,activeCatalogIdentity} from '../src/catalog-v2/runtime.ts'

mkdirSync('.local',{recursive:true})
const base=mkdtempSync(resolve('.local/catalog-startup-diagnostic-'))
const built=buildCatalogV2(base)
const manifest=JSON.parse(readFileSync('docs/srd-review/manifest.json','utf8'))
const source={snapshotSha256:manifest.catalogSnapshotSha256,bilingualSha256:manifest.unifiedSnapshotSha256}
const assertSourceError=(run:()=>unknown)=>assert.throws(run,(err:unknown)=>{
  assert.ok(err instanceof Error)
  assert.equal((err as Error & {code:string}).code,'catalog_v2_source_mismatch')
  assert.match(err.message,/^catalog_v2_source_mismatch:.*AETHERION_SRD_DB.*AETHERION_SRD_SHA256/)
  assert.ok(err.message.includes('AETHERION_CATALOG_V2'))
  for(const privateValue of [built.path,base,built.sha256,source.snapshotSha256,source.bilingualSha256])assert.ok(!err.message.includes(privateValue))
  return true
})

test('missing or non-bilingual SRD source explains the required pair without leaking paths or hashes',()=>{
  assertSourceError(()=>openVerifiedCatalog(built.path,built.sha256,undefined))
  assertSourceError(()=>openVerifiedCatalog(built.path,built.sha256,{snapshotSha256:source.snapshotSha256}))
})

test('either mismatched SRD identity preserves the stable error code and explains source pairing',()=>{
  for(const identity of [{...source,snapshotSha256:'0'.repeat(64)},{...source,bilingualSha256:'0'.repeat(64)}])
    assertSourceError(()=>openVerifiedCatalog(built.path,built.sha256,identity))
})

test('startup propagates the diagnostic and never activates a catalog without a verified SRD source',()=>{
  const previous={path:process.env.AETHERION_CATALOG_V2,hash:process.env.AETHERION_CATALOG_V2_SHA256}
  try{
    process.env.AETHERION_CATALOG_V2=built.path;process.env.AETHERION_CATALOG_V2_SHA256=built.sha256
    assertSourceError(()=>initializeCatalogV2())
    assert.equal(activeCatalogIdentity(),undefined)
  }finally{
    if(previous.path===undefined)delete process.env.AETHERION_CATALOG_V2;else process.env.AETHERION_CATALOG_V2=previous.path
    if(previous.hash===undefined)delete process.env.AETHERION_CATALOG_V2_SHA256;else process.env.AETHERION_CATALOG_V2_SHA256=previous.hash
  }
})

test('catalog corruption remains a snapshot failure and a matching SRD source still opens',()=>{
  const bytes=readFileSync(built.path);bytes[bytes.length-1]^=1
  const corrupted=join(base,'corrupted.sqlite');writeFileSync(corrupted,bytes)
  assert.throws(()=>openVerifiedCatalog(corrupted,built.sha256,undefined),/^Error: catalog_v2_snapshot_mismatch$/)
  assert.throws(()=>openVerifiedCatalog(built.path,'0'.repeat(64),source),/^Error: catalog_v2_snapshot_mismatch$/)
  const catalog=openVerifiedCatalog(built.path,built.sha256,source)
  try{assert.equal(catalog.identity.snapshotSha256,createHash('sha256').update(readFileSync(built.path)).digest('hex'))}
  finally{catalog.close()}
})
