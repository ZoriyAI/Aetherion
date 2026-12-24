import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdirSync,mkdtempSync,copyFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import Database from 'better-sqlite3'
import {buildCatalogV2} from '../scripts/build-catalog-v2.mjs'
import {populateCatalogStructure} from '../scripts/catalog-v2-structure.mjs'
import {registry} from '../src/catalog-v2/registry.ts'
import {openVerifiedCatalog} from '../src/catalog-v2/runtime.ts'

mkdirSync('.local',{recursive:true})
const base=mkdtempSync(resolve('.local/catalog-structure-test-'))
const built=buildCatalogV2(base)
const overlay=JSON.parse(readFileSync('data/catalog-v2/reviewed-structure.json','utf8'))
const manifest=JSON.parse(readFileSync('docs/srd-review/manifest.json','utf8'))
const identity={snapshotSha256:manifest.catalogSnapshotSha256,bilingualSha256:manifest.unifiedSnapshotSha256}
const rows=Object.keys(manifest.counts.byDomain).flatMap(domain=>readFileSync(`docs/srd-review/entities.${domain}.jsonl`,'utf8').trim().split('\n').map(s=>JSON.parse(s)))
const legacy=new Map(rows.map(r=>[r.entityKey,r.entityKey]))
const writable=()=>{const path=join(base,randomUUID()+'.sqlite');copyFileSync(built.path,path);const db=new Database(path);db.pragma('foreign_keys=ON');db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');return db}

test('reviewed structure is reproducible in separate retained candidates and bound to source evidence',()=>{
 const next=buildCatalogV2(base)
 assert.notEqual(next.path,built.path)
 assert.equal(next.sha256,built.sha256)
 assert.equal(built.parts,7);assert.equal(built.relations,16)
 const {db,close}=openVerifiedCatalog(built.path,built.sha256,identity)
 try{
  assert.equal(db.pragma('integrity_check',{simple:true}),'ok')
  assert.deepEqual(db.pragma('foreign_key_check'),[])
  assert.equal(db.prepare("SELECT value FROM catalog_meta WHERE key='structureSha256'").pluck().get(),createHash('sha256').update(readFileSync('data/catalog-v2/reviewed-structure.json')).digest('hex'))
  for(const [table,count] of [['entity_part_evidence',7],['entity_relation_evidence',16]] as const){
   const proofs=db.prepare(`SELECT v.*, e.legacy_key, e.source_hash AS entity_source_hash FROM ${table} v JOIN catalog_entities e ON e.entity_id=v.source_entity_id`).all() as Record<string,string>[]
   assert.equal(proofs.length,count)
   for(const proof of proofs){
    const r=rows.find(r=>r.entityKey===proof.legacy_key)!
    assert.equal(proof.source_hash,r.content_sha256)
    assert.equal(proof.source_hash,proof.entity_source_hash)
    assert.ok(r[proof.source_field].includes(proof.excerpt))
    assert.deepEqual(JSON.parse(proof.provenance_json),r.provenance)
    assert.ok(JSON.parse(proof.rationale_json).ru&&JSON.parse(proof.rationale_json).en)
   }
  }
 }finally{close()}
})

test('parts preserve material uncertainty and never promote a part material or temporary effect to the whole',()=>{
 const {db,close}=openVerifiedCatalog(built.path,built.sha256,identity)
 try{
  const parts=db.prepare('SELECT part_id,role_id,material_id,structural FROM entity_parts WHERE entity_id=? ORDER BY part_id')
  assert.deepEqual(parts.all('magic_item:iron-flask'),[
   {part_id:'flask-body',role_id:'part:core',material_id:'mat:iron',structural:1},
   {part_id:'stopper',role_id:'part:clasp',material_id:null,structural:0}
  ])
  assert.equal((parts.get('magic_item:efreeti-bottle') as {material_id:string|null}).material_id,null)
  assert.deepEqual(parts.all('magic_item:sun-blade'),[{part_id:'hilt',role_id:'part:hilt',material_id:null,structural:1}])
  assert.deepEqual(parts.all('magic_item:dagger-of-venom'),[{part_id:'blade',role_id:'part:blade',material_id:null,structural:1}])
  assert.equal(db.prepare("SELECT count(*) FROM entity_facets WHERE axis='material'").pluck().get(),0)
  assert.equal(db.prepare("SELECT count(*) FROM entity_parts WHERE entity_id LIKE 'armor:%'").pluck().get(),0)
  assert.equal(db.prepare("SELECT count(*) FROM entity_relations WHERE kind<>'is_a'").pluck().get(),0)
  assert.deepEqual(db.prepare("SELECT source,kind,target FROM entity_relations WHERE source='magic_item:frost-brand-glaive'").get(),{source:'magic_item:frost-brand-glaive',kind:'is_a',target:'weapon:glaive'})
  assert.equal(db.prepare("SELECT count(*) FROM entity_relations WHERE source='magic_item:sun-blade'").pluck().get(),0)
  assert.equal(db.prepare("SELECT magic_nature FROM catalog_entities WHERE entity_id='magic_item:dagger-of-venom'").pluck().get(),'confirmed_yes')
  assert.equal(db.prepare("SELECT base_cost_cp FROM mech_equipment WHERE entity_id='magic_item:dagger-of-venom'").pluck().get(),null)
 }finally{close()}
})

test('stale evidence, absent excerpts, wrong axes and unsupported variant targets fail before any write',()=>{
 for(const mutate of [
  (d:any)=>{d.parts[0].evidence.sourceHash='0'.repeat(64)},
  (d:any)=>{d.parts[0].evidence.excerpt='unverified armor anatomy'},
  (d:any)=>{d.parts[0].roleId='mat:steel'},
  (d:any)=>{d.relations[0].target='weapon:longbow'},
  (d:any)=>{d.parts.push(d.parts[0])},
  (d:any)=>{d.parts[0].invented=true}
 ]){
  const db=writable()
  try{
   const changed=structuredClone(overlay);mutate(changed)
   const before=db.prepare('SELECT count(*) FROM entity_parts').pluck().get()
   assert.throws(()=>populateCatalogStructure(db,rows,legacy,registry,changed))
   assert.equal(db.prepare('SELECT count(*) FROM entity_parts').pluck().get(),before)
  }finally{db.close()}
 }
})

test('populated DAG still rejects reverse cycles; graph failure rolls back all part and evidence writes',()=>{
 const db=writable()
 try{
  assert.throws(()=>db.prepare("INSERT INTO entity_relations VALUES('weapon:dagger','is_a','magic_item:dagger-of-venom')").run(),/relation cycle/)
  const changed=structuredClone(overlay)
  changed.parts=changed.parts.map((p:any)=>({...p,partId:p.partId+'-new'}))
  const before=db.prepare('SELECT count(*) FROM entity_parts').pluck().get()
  assert.throws(()=>populateCatalogStructure(db,rows,legacy,registry,changed),/UNIQUE/)
  assert.equal(db.prepare('SELECT count(*) FROM entity_parts').pluck().get(),before)
  assert.equal(db.prepare('SELECT count(*) FROM entity_part_evidence').pluck().get(),before)
 }finally{db.close()}
})
