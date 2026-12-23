import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openCatalogObserver,projectObserverInstance,filterObserverInstances,type ObserverInstance,type ObserverPart,type CatalogObserver} from '../src/catalog-v2/observer.ts'
const wood:ObserverPart={partId:'core',roleConceptId:'part:core',materialConceptId:'mat:wood',materialTruth:'confirmed_yes',structural:true}
const silver:ObserverPart={partId:'clasp',roleConceptId:'part:clasp',materialConceptId:'mat:silver',materialTruth:'confirmed_yes',structural:false}
const iron:ObserverPart={...wood,materialConceptId:'mat:iron'}
function instance(overrides:Partial<ObserverInstance>={}):ObserverInstance{return {
 instanceId:'i1',locationId:'room1',entityId:'magic_item:hidden-cloak',name:{en:'Unexamined cloak',ru:'Неосмотренный плащ'},visibility:'public',visibleToActorIds:[],
 apparentTypeConceptIds:['obj:cloak'],apparentParts:[],typeConceptIds:['obj:cloak'],parts:[wood,silver],magicNature:'confirmed_yes',activeMagicEffect:'confirmed_yes',magicSuppressed:false,...overrides
}}
function fixture(file=':memory:'){
 const db=new Database(file);db.pragma('foreign_keys=ON');db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY')
 db.exec("CREATE TABLE IF NOT EXISTS campaigns(id TEXT PRIMARY KEY); INSERT OR IGNORE INTO campaigns(id) VALUES ('c1'),('c2');")
 const store=openCatalogObserver(db);return {db,store}
}
const player:CatalogObserver={role:'player',actorId:'p1'}
test('unidentified projection withholds canonical identity, domain, hidden materials and magic while GM/generator see truth',()=>{
 const raw=instance();const before=JSON.stringify(raw)
 const view=projectObserverInstance(raw,player)!
 assert.equal('entityId' in view,false);assert.equal('domain' in view,false);assert.equal(view.magicNature,'unknown');assert.deepEqual(view.parts,[])
 for(const role of ['gm','generator'] as const){const truth=projectObserverInstance(raw,{role})!;assert.equal(truth.entityId,raw.entityId);assert.equal(truth.magicNature,'confirmed_yes');assert.deepEqual(truth.parts,[wood,silver])}
 assert.equal(JSON.stringify(raw),before);view.typeConceptIds.push('fake');assert.deepEqual(raw.apparentTypeConceptIds,['obj:cloak'])
})
test('all player filters consume only projection; changed hidden state cannot change output, count, order or filter membership',()=>{
 const {db,store}=fixture();try{
  store.upsertInstance('c1',instance({apparentParts:[iron]}))
  const filters=[{}, {structuralMaterialConceptId:'mat:wood'},{anyPartMaterialConceptId:'mat:silver'}, {magicFilter:'explicitly_non_magical' as const}, {magicFilter:'active_magic_effect_only' as const}, {name:'hidden-cloak'}]
  const before=filters.map(f=>store.query('c1','room1',player,f))
  assert.throws(()=>store.upsertInstance('c1',instance({entityId:'gear:ordinary'})),/identity_changed/)
  store.upsertInstance('c2',instance({entityId:'gear:ordinary',parts:[],magicNature:'confirmed_no',activeMagicEffect:'confirmed_no',magicSuppressed:true,apparentParts:[iron]}))
  assert.deepEqual(filters.map(f=>store.query('c2','room1',player,f)),before)
  assert.equal(store.query('c1','room1',player,{structuralMaterialConceptId:'mat:iron'}).length,1)
  assert.equal(store.query('c1','room1',player,{anyPartMaterialConceptId:'mat:wood'}).length,0)
 }finally{db.close()}
})
test('hidden and actor-only instances respect visibility before filtering and role cannot be forged accidentally',()=>{
 const {db,store}=fixture();try{
  store.upsertInstance('c1',instance({visibility:'hidden'}));store.upsertInstance('c1',instance({instanceId:'i2',visibility:'actors',visibleToActorIds:['p2']}))
  assert.deepEqual(store.query('c1','room1',player),[]);assert.equal(store.query('c1','room1',{role:'player',actorId:'p2'}).length,1)
  assert.equal(store.query('c1','room1',{role:'gm'}).length,2)
  assert.throws(()=>projectObserverInstance(instance(),{role:'admin'} as unknown as CatalogObserver),/invalid_observer_role/)
 }finally{db.close()}
})
test('material hierarchy uses projected structural parts, silver clasp does not make whole cloak silver; unknown retained explicitly',()=>{
 const wool:ObserverPart={...wood,materialConceptId:'mat:wool'}
 const view=projectObserverInstance(instance({parts:[wool,silver]}),{role:'gm'})!
 const matches=(child:string,parent:string)=>child===parent||(parent==='mat:textile'&&child==='mat:wool')||(parent==='mat:metal'&&child==='mat:silver')
 assert.equal(filterObserverInstances([view],{structuralMaterialConceptId:'mat:textile'},matches).length,1)
 assert.equal(filterObserverInstances([view],{structuralMaterialConceptId:'mat:silver'},matches).length,0)
 assert.equal(filterObserverInstances([view],{anyPartMaterialConceptId:'mat:metal'},matches).length,1)
 const unknown=projectObserverInstance(instance(),player)!
 assert.equal(filterObserverInstances([unknown],{structuralMaterialConceptId:'mat:wood'}).length,0)
 assert.equal(filterObserverInstances([unknown],{structuralMaterialConceptId:'mat:wood',includeUnknownMaterial:true}).length,1)
})
test('absence of aura never establishes nonmagic nature; identity does not imply live aura or material knowledge',()=>{
 const raw=instance({magicSuppressed:true})
 const absentAura=projectObserverInstance(raw,player,{identityKnown:true,activeMagicEffect:'confirmed_no'})!
 assert.equal(absentAura.entityId,raw.entityId);assert.equal(absentAura.magicNature,'unknown');assert.deepEqual(absentAura.parts,[])
 assert.equal(filterObserverInstances([absentAura],{magicFilter:'explicitly_non_magical'}).length,0)
 const knownMagic=projectObserverInstance(raw,player,{magicNature:'confirmed_yes',activeMagicEffect:'confirmed_no'})!
 assert.equal(filterObserverInstances([knownMagic],{magicFilter:'active_magic_effect_only'}).length,0)
 const mundane=projectObserverInstance(raw,player,{magicNature:'confirmed_no',activeMagicEffect:'confirmed_no'})!
 assert.equal(filterObserverInstances([mundane],{magicFilter:'explicitly_non_magical'}).length,1)
 assert.equal(projectObserverInstance(raw,{role:'gm'})!.activeMagicEffect,'confirmed_no')
})
test('knowledge, aliases, exact locations and instance IDs are isolated across campaigns and actors; aliases can be deactivated without deletion',()=>{
 const {db,store}=fixture();try{
  store.upsertInstance('c1',instance());store.upsertInstance('c2',instance())
  store.upsertInstance('c1',instance({instanceId:'remote',locationId:'room2'}))
  store.setKnowledge('c1','p1','i1',{identityKnown:true,magicNature:'confirmed_yes',parts:[wood]})
  store.setAlias('c1',{instanceId:'i1',scope:'personal',actorId:'p1',locale:'ru',name:'Мой плащ'})
  store.setAlias('c1',{instanceId:'i1',scope:'campaign',locale:'en',name:'Blue cloak'})
  assert.equal(store.query('c1','room1',player,{name:'мой'}).length,1)
  assert.equal(store.query('c1','room1',{role:'player',actorId:'p2'},{name:'мой'}).length,0)
  assert.equal(store.query('c2','room1',player,{name:'мой'}).length,0)
  assert.equal(store.query('c1','room2',player).length,1);assert.equal(store.query('c1','missing',player).length,0)
  assert.equal(store.query('c2','room1',player)[0].entityId,undefined)
  assert.equal(store.query('c1','room1',{role:'player',actorId:'p2'},{name:'blue',locale:'en'}).length,1)
  store.setAlias('c1',{instanceId:'i1',scope:'personal',actorId:'p1',locale:'ru',name:'Мой плащ',active:false})
  assert.equal(store.query('c1','room1',player,{name:'мой'}).length,0)
  assert.equal((db.prepare('SELECT count(*) n FROM catalog_observer_aliases').get() as {n:number}).n,2)
 }finally{db.close()}
})
test('knowledge and instances persist across close/reopen without changing hidden projection',()=>{
 const file=join(mkdtempSync(join(tmpdir(),'aetherion-observer-')),'campaign.sqlite')
 let f=fixture(file);f.store.upsertInstance('c1',instance());f.store.setKnowledge('c1','p1','i1',{magicNature:'confirmed_yes'})
 const before=f.store.query('c1','room1',player);f.db.close()
 f=fixture(file);try{assert.deepEqual(f.store.query('c1','room1',player),before);assert.equal(f.store.query('c1','room1',{role:'player',actorId:'p2'})[0].magicNature,'unknown')}finally{f.db.close()}
})
test('schema rejects orphan campaign/knowledge; invalid unknown data is rejected instead of invented defaults; guard precedes all reads and writes',()=>{
 const {db,store}=fixture();try{
  assert.throws(()=>store.upsertInstance('absent',instance()),/FOREIGN KEY/)
  assert.throws(()=>store.setKnowledge('c1','p1','missing',{}),/FOREIGN KEY/)
  assert.throws(()=>store.upsertInstance('c1',instance({magicNature:undefined as never})),/invalid_observer_truth/)
  assert.throws(()=>store.upsertInstance('c1',instance({parts:[{...wood,materialConceptId:null}]})),/invalid_observer_part/)
  const guarded=openCatalogObserver(db,()=>{throw new Error('pin_mismatch')})
  assert.throws(()=>guarded.query('c1','room1',player),/pin_mismatch/)
  assert.throws(()=>guarded.upsertInstance('c1',instance()),/pin_mismatch/)
  assert.throws(()=>guarded.setKnowledge('c1','p1','i1',{}),/pin_mismatch/)
  assert.throws(()=>guarded.setAlias('c1',{instanceId:'i1',scope:'campaign',locale:'en',name:'a'}),/pin_mismatch/)
 }finally{db.close()}
})
