import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,existsSync,copyFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import Database from 'better-sqlite3'
import {buildCatalogV2} from '../scripts/build-catalog-v2.mjs'
import {replaceUnifiedProjection} from '../scripts/merge-unified-srd.mjs'
import {openVerifiedCatalog,initializeCatalogV2,activeCatalogIdentity,catalogReferenceTargets,closeCatalogV2,offerTarget} from '../src/catalog-v2/runtime.ts'
import {queryCatalog} from '../src/catalog-v2/query.ts'
import {openCampaignCatalogPins} from '../src/catalog-v2/campaign-pins.ts'
import {facetedReference,worldHabitatHints} from '../src/catalog-v2/selection.ts'
import {initializeSrdCatalog,closeSrdCatalog,defaultCatalogPath} from '../src/srd-catalog/runtime.ts'
import {rulesReference} from '../src/srd-catalog/gm.ts'
import {openStore} from '../src/store.ts'
import {marketDefinition} from '../src/campaign-market.ts'

mkdirSync('.local',{recursive:true})
const base=mkdtempSync(resolve('.local/catalog-v2-test-'))
const built=buildCatalogV2(base)
const manifest=JSON.parse(readFileSync('docs/srd-review/manifest.json','utf8'))
const source={snapshotSha256:manifest.catalogSnapshotSha256,bilingualSha256:manifest.unifiedSnapshotSha256}
const digest=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex')
const copy=()=>{const dest=join(base,randomUUID()+'.sqlite');copyFileSync(built.path,dest);return dest}

test('separate, reproducible catalog binds exactly 2282 + 110 with reviewed exceptions and no fabricated mechanics',()=>{
 const next=buildCatalogV2(base)
 assert.notEqual(next.path,built.path);assert.equal(next.sha256,built.sha256)
 assert.deepEqual([built.entities,built.books,built.unresolved.length,built.many],[2282,110,14,['monster:goblin']])
 const backup=copy(),catalog=openVerifiedCatalog(backup,built.sha256,source)
 try{
  const db=catalog.db
  const one=(sql:string)=>db.prepare(sql).pluck().get()
  assert.equal(one('SELECT count(*) FROM catalog_entities'),2282)
  assert.equal(one('SELECT count(*) FROM canonical_reference_books'),110)
  assert.equal(one("SELECT count(*) FROM canonical_key_aliases WHERE legacy_key='rule:light'"),0)
  assert.equal(one("SELECT count(*) FROM canonical_key_aliases WHERE legacy_key='monster:goblin'"),3)
  assert.equal(one("SELECT count(*) FROM trade_offers WHERE entity_id IS NOT NULL"),14)
  assert.equal(one("SELECT count(*) FROM catalog_entities WHERE legacy_key LIKE 'gear:%' AND domain='magic_item' AND admission='reference'"),3)
  assert.equal(one("SELECT fixed_damage FROM mech_equipment WHERE entity_id='weapon:blowgun'"),1)
  assert.equal(one("SELECT count(*) FROM mech_spells"),339)
  assert.equal(one("SELECT count(*) FROM mech_monsters"),331)
  assert.equal(one("SELECT count(*) FROM mech_monsters m WHERE NOT EXISTS(SELECT 1 FROM entity_facets f WHERE f.entity_id=m.entity_id AND axis='environment')"),3)
  assert.throws(()=>db.exec('CREATE TABLE forbidden(x TEXT)'),/readonly/)
 }finally{catalog.close()}
 assert.equal(digest(backup),built.sha256)
})
test('type, habitat, independent movement and name filters precede limits; unsupported or unknown criteria cannot disappear',()=>{
 const {db,close}=openVerifiedCatalog(built.path,built.sha256,source)
 try{
  const swamp=queryCatalog(db,{domain:'monster',all:['env:swamp'],limit:128})
  assert.equal(swamp.length,42)
  const swimming=queryCatalog(db,{domain:'monster',all:['env:swamp'],minSwimFt:10,limit:128})
  assert.ok(swimming.length>0&&swimming.length<swamp.length)
  for(const row of swimming)assert.ok(swamp.some(s=>s.entityId===row.entityId))
  for(const domain of ['armor','spell'] as const)assert.equal(queryCatalog(db,{domain,name:'Щит',limit:1})[0]?.entityId,domain+':shield')
  assert.deepEqual(queryCatalog(db,{domain:'armor',name:'Shield',magicNature:'confirmed_no'}),[])
  assert.equal(queryCatalog(db,{domain:'spell',name:'Shield',spellLevel:1,ritual:false})[0]?.match,'exact')
  assert.equal(queryCatalog(db,{domain:'rule_taxonomy',all:['rulekind:skill']}).length,18)
  assert.equal(queryCatalog(db,{domain:'rule_taxonomy',all:['rulekind:class']}).length,12)
  assert.throws(()=>queryCatalog(db,{domain:'gear',activeMagicEffectOnly:true} as never))
  assert.throws(()=>queryCatalog(db,{domain:'monster',all:['mat:fake']} as never))
  assert.equal(queryCatalog(db,{domain:'armor',all:['obj:wearable']}).length,13)
 }finally{close()}
})
test('modified bytes, drifted upstream and missing registry identity fail before loading content',()=>{
 const file=copy(),bytes=readFileSync(file)
 bytes[bytes.length-1]^=1;writeFileSync(file,bytes)
 assert.throws(()=>openVerifiedCatalog(file,built.sha256,source),/snapshot_mismatch/)
 assert.throws(()=>openVerifiedCatalog(built.path,built.sha256,{...source,bilingualSha256:'0'.repeat(64)}),/source_mismatch/)
 const changed=copy(),db=new Database(changed)
 db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY')
 db.prepare("UPDATE catalog_meta SET value='invalid' WHERE key='registrySha256'").run();db.close()
 assert.throws(()=>openVerifiedCatalog(changed,digest(changed),source),/registry_mismatch/)
})
test('v2 rejects mismatched axes, cross-domain stat blocks, self/cyclic relations on insert or update',()=>{
 const db=new Database(copy())
 try{
  db.pragma('foreign_keys=ON');db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY')
  assert.throws(()=>db.exec("INSERT INTO entity_facets VALUES('armor:shield','environment','mat:wood')"),/FOREIGN KEY/)
  assert.throws(()=>db.exec("INSERT INTO mech_monsters(entity_id,cr,ac,hp) VALUES('armor:shield',1,10,10)"),/FOREIGN KEY/)
  for(const kind of ['part_of','is_a']){
   const edge=db.prepare('INSERT INTO entity_relations VALUES(?,?,?)')
   edge.run('armor:shield',kind,'weapon:club');edge.run('weapon:club',kind,'weapon:dagger')
   assert.throws(()=>edge.run('weapon:dagger',kind,'armor:shield'),/cycle/)
   assert.throws(()=>edge.run('weapon:dagger',kind,'weapon:dagger'),/cycle/)
   assert.throws(()=>db.prepare("UPDATE entity_relations SET target='armor:shield' WHERE source='weapon:club' AND kind=?").run(kind),/immutable/)
  }
 }finally{db.close()}
})
test('legacy rebuild refuses to move an external FK and migration refuses conflicting schemas',()=>{
 const db=new Database(':memory:')
 try{
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE entities(id TEXT PRIMARY KEY);CREATE TABLE external_ref(id TEXT REFERENCES entities(id))')
  assert.throws(()=>replaceUnifiedProjection(db,[]),/dependent foreign key/)
  assert.equal((db.pragma('foreign_key_list(external_ref)') as {table:string}[])[0].table,'entities')
  db.exec('CREATE TABLE campaign_catalog_pins(campaign_id TEXT)')
  assert.throws(()=>openCampaignCatalogPins(db),/schema conflict/)
 }finally{db.close()}
})
const path=process.env.AETHERION_SRD_TEST_DB||defaultCatalogPath
test('verified SRD + v2 → actual offline campaign → saved pin → privacy-safe resume → deny missing v2 → restore', {skip:!existsSync(path)},async()=>{
 const prev=process.env.AETHERION_CATALOG_V2,priorHash=process.env.AETHERION_CATALOG_V2_SHA256
 const original=digest(path),file=join(base,'campaigns.sqlite')
 const campaign_id=randomUUID(),player_id=randomUUID()
 const msg=(type:string)=>({campaign_id,player_id,turn_id:randomUUID(),type,action:'',state_version:1})
 let store:ReturnType<typeof openStore>|undefined
 try{
  process.env.AETHERION_CATALOG_V2=built.path;process.env.AETHERION_CATALOG_V2_SHA256=built.sha256
  initializeSrdCatalog(path);initializeCatalogV2()
  assert.equal(activeCatalogIdentity()?.snapshotSha256,built.sha256)
  assert.deepEqual(catalogReferenceTargets('rule:light'),[])
  assert.equal(catalogReferenceTargets('monster:goblin')?.length,3)
  const index=new Database(built.path,{readonly:true})
  try{
   const links=index.prepare('SELECT legacy_key,entity_id FROM canonical_key_aliases ORDER BY legacy_key').all() as {legacy_key:string;entity_id:string}[]
   assert.equal(links.length,85)
   for(const locale of ['ru-RU','en-US'] as const)for(const {legacy_key,entity_id} of links){
    const direct=rulesReference(locale,'SRD '+entity_id)!
    const linked=rulesReference(locale,'SRD '+legacy_key)!
    assert.match(direct,/^SRD /,entity_id)
    if(catalogReferenceTargets(legacy_key)!.length===1)assert.equal(linked,direct,legacy_key)
    else assert.ok(linked.includes('('+entity_id+')'),legacy_key)
   }
  }finally{index.close()}
  const reference=(key:string)=>rulesReference('en-US','SRD '+key)!
  assert.match(reference('spell:shield'),/Shield · Level 1/)
  assert.match(reference('armor:shield'),/Shield · .*AC/)
  assert.match(reference('market:shield'),/Shield · base cost/)
  assert.match(reference('armor:half-plate'),/Half Plate/)
  assert.match(reference('rule:condition-blinded'),/Blinded/)
  assert.match(reference('rule:light'),/^No entry/)
  assert.match(reference('monster:shield'),/^No entry/)
  const goblins=reference('monster:goblin')
  assert.match(goblins,/Choose an entry/)
  for(const id of catalogReferenceTargets('monster:goblin')!){
   assert.ok(goblins.includes(id))
   assert.match(reference(id),/^SRD .*Goblin/)
  }
  assert.match(rulesReference('ru-RU','СРД monster:goblin')!,/Уточните запись/)
  assert.equal(offerTarget('shield')?.entityId,'armor:shield')
  assert.equal(offerTarget('pearl')?.entityId,null)
  assert.equal(marketDefinition('pearl').lb,null)
  assert.equal(marketDefinition('leather').cp,1000)
  assert.match(rulesReference('ru-RU','СРД Существо / Болото / Зверь')!,/^Справочник · .+/)
  assert.match(facetedReference('Creature / invalid','en-US')!,/clarify/)
  assert.deepEqual(worldHabitatHints(['Biome: swamp']),worldHabitatHints(['Биом: Болото']))
  assert.ok(worldHabitatHints(['Biome: swamp'])![0].examples.length)
  assert.equal(worldHabitatHints(['No swamps in this world']),undefined)
  store=openStore(file)
  const created=await store.handle({...msg('CREATE'),state_version:0,offline:true,config:{locale:'en-US',scope:'campaign',setting:'fantasy',heroName:'Warden',archetype:'VANGUARD',tone:'heroic',worldPrompt:'A town',lines:'',veils:''}})
  const current=created.view.nodes.find(node=>node.current)!.id
  store.observer.upsertInstance(campaign_id,{locationId:current,instanceId:'opaque-1',entityId:'magic_item:cloak-of-protection',
   name:{ru:'Плащ',en:'Cloak'},visibility:'public',visibleToActorIds:[],apparentParts:[],parts:[],apparentTypeConceptIds:['obj:cloak'],typeConceptIds:['obj:cloak'],
   magicNature:'confirmed_yes',activeMagicEffect:'confirmed_yes',magicSuppressed:false})
  store.observer.setAlias(campaign_id,{instanceId:'opaque-1',scope:'personal',actorId:'other',name:'Other player secret',locale:'en'})
  store.close();store=undefined;closeCatalogV2()
  store=openStore(file)
  await assert.rejects(store.handle(msg('RESUME')),/campaign_catalog_pin_mismatch/)
  store.close();store=undefined
  process.env.AETHERION_CATALOG_V2=copy();initializeCatalogV2();store=openStore(file)
  const restored=await store.handle(msg('RESUME'))
  const initial=(created.view as {sceneObjects?:string[]}).sceneObjects
  assert.ok(initial?.length)
  assert.deepEqual((restored.view as {sceneObjects?:string[]}).sceneObjects?.toSorted(),[...initial!,'Cloak'].sort())
  assert.doesNotMatch(JSON.stringify(restored.view),/magic_item:cloak|Other player secret|opaque-1/)
  assert.equal(digest(path),original)
 }finally{
  store?.close();closeCatalogV2();closeSrdCatalog()
  for(const [key,val] of [['AETHERION_CATALOG_V2',prev],['AETHERION_CATALOG_V2_SHA256',priorHash]] as const)if(val===undefined)Reflect.deleteProperty(process.env,key);else process.env[key]=val
 }
})
