import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {copyFileSync,mkdtempSync} from 'node:fs'
import {resolve,join} from 'node:path'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import {openCatalogObserver,observerInstanceReference} from '../src/catalog-v2/observer.ts'
import {openLiveCatalogObserver} from '../src/catalog-v2/observer-live.ts'
import {openCampaignCatalogPins,type CatalogIdentity} from '../src/catalog-v2/campaign-pins.ts'
import {createBalanceHero} from '../src/game.ts'
import {startSession} from '../src/session.ts'
import type {Config} from '../src/contract.ts'
import type {Session} from '../src/session.ts'

const pin:CatalogIdentity={snapshotSha256:'a'.repeat(64),registrySha256:'b'.repeat(64)}
const config:Config={locale:'en-US',scope:'campaign',setting:'fantasy',heroName:'Observer QA',archetype:'VANGUARD',tone:'heroic',worldPrompt:'A frontier town',lines:'',veils:''}
const retained=()=>join(mkdtempSync(resolve('.local/catalog-observer-live-')),'campaign.sqlite')
function read(file:string){const db=new Database(file,{readonly:true});try{return {
 campaigns:db.prepare('SELECT * FROM campaigns ORDER BY id').all(),
 instances:db.prepare('SELECT * FROM catalog_observer_instances ORDER BY campaign_id,instance_id').all() as {campaign_id:string,truth_json:string}[],
 knowledge:db.prepare('SELECT * FROM catalog_observer_knowledge ORDER BY campaign_id,actor_id,instance_id').all(),
 aliases:db.prepare('SELECT * FROM catalog_observer_aliases ORDER BY campaign_id,instance_id,actor_id,locale').all(),
 turns:db.prepare('SELECT * FROM turn_logs ORDER BY campaign_id,turn_id').all()
 }}finally{db.close()}}

for(const [setting,worldPrompt,locale]of [
 ['fantasy','A forest city of living bridges','ru-RU'],['dieselpunk','An industrial harbor beneath smoke','en-US'],
 ['science fiction','An orbital colony with damaged docks','en-US'],['dark fantasy','A marsh settlement beneath eternal rain','ru-RU'],
 ['desert','An oasis guarded by caravans','ru-RU'],['noir','A glass city under a moonlit sky','en-US']
] as const)test(`v2 ${setting} ${locale}: actual solo CREATE materializes observations; aliases survive turns, restart and restore`,async()=>{
 const file=retained(),campaign_id=randomUUID(),player_id=randomUUID()
 let store=openStore(file,()=>pin)
 type Packet=Parameters<typeof store.handle>[0]
 const msg=(type:string,extra:Partial<Packet>={}):Packet=>({type,campaign_id,player_id,turn_id:randomUUID(),state_version:1,action:'',...extra})
 try{
  const created=await store.handle(msg('CREATE',{offline:true,state_version:0,config:{...config,setting,worldPrompt,locale}}))
  assert.ok(read(file).instances.length>0);assert.ok(read(file).knowledge.length>0)
  const instance=created.view.sceneInstances![0];assert.ok(instance);assert.match(instance.id,/^observed:[a-f0-9]{64}$/)
  assert.equal(instance.magicNature,'unknown');assert.deepEqual(Object.keys(instance).sort(),['activeMagicEffect','id','magicNature','name'])
  const rename=msg('OBSERVER_ALIAS',{observer_alias:{instanceId:instance.id,name:'Only mine',locale}})
  const named=await store.handle(rename);assert.equal(named.state_version,2);assert.ok(named.view.sceneObjects!.includes('Only mine'))
  assert.equal((await store.handle(rename)).result,'duplicate');assert.equal(read(file).aliases.length,1)
  assert.equal((await store.handle(msg('OBSERVER_ALIAS',{observer_alias:{instanceId:instance.id,name:'Stale rename',locale}}))).result,'stale')
  await assert.rejects(store.handle(msg('OBSERVER_ALIAS',{state_version:2,player_id:randomUUID(),observer_alias:{instanceId:instance.id,name:'Intruder',locale}})),/missing/)
  await assert.rejects(store.handle(msg('OBSERVER_ALIAS',{state_version:2,observer_alias:{instanceId:instance.id,name:'Forged',locale,actorId:'forged'} as never})),/invalid_observer_alias/)
  await assert.rejects(store.handle(msg('OBSERVER_ALIAS',{state_version:2,observer_alias:{instanceId:instance.id,name:'Bad locale',locale:'fr-FR'} as never})),/invalid_observer_alias/)
  await assert.rejects(store.handle(msg('OBSERVER_ALIAS',{state_version:2,observer_alias:{instanceId:'live:missing',name:'Unknown',locale}})),/not_visible/)
  const searched=await store.handle(msg('TURN',{state_version:2,action:'search'}));assert.ok(searched.view.sceneObjects!.includes('Only mine'))
  const before=read(file);store.close();store=openStore(file,()=>pin)
  const resumed=await store.handle(msg('RESUME'));assert.ok(resumed.view.sceneObjects!.includes('Only mine'));assert.deepEqual(read(file),before)
  store.close();const backup=file+'.restored';copyFileSync(file,backup);store=openStore(backup,()=>pin)
  assert.deepEqual((await store.handle(msg('RESUME'))).view,resumed.view)
 }finally{store.close()}
})

test('v1 saves remain unpinned and do not acquire observer rows when v2 becomes available',async()=>{
 const file=retained();let active:CatalogIdentity|undefined
 let store=openStore(file,()=>active)
 const campaign_id=randomUUID(),player_id=randomUUID(),message={campaign_id,player_id,turn_id:randomUUID(),state_version:0,action:'',offline:true,config}
 try{
  const created=await store.handle({...message,type:'CREATE'});assert.equal(created.view.sceneInstances,undefined)
  const before=read(file);assert.deepEqual(before.instances,[])
  store.close();active=pin;store=openStore(file,()=>active)
  await store.handle({...message,type:'RESUME',turn_id:randomUUID()});assert.deepEqual(read(file),before)
  await assert.rejects(store.handle({...message,type:'OBSERVER_ALIAS',turn_id:randomUUID(),state_version:1,observer_alias:{instanceId:'any',name:'Forbidden',locale:'en-US'}}),/requires_catalog_v2/)
 }finally{store.close()}
})

test('additive backfill of an existing v2 save is atomic, preserves learned knowledge and aliases, hides retired sources without deletion',()=>{
 const db=new Database(':memory:');db.pragma('foreign_keys=ON')
 db.exec('CREATE TABLE campaigns(id TEXT PRIMARY KEY)');db.prepare('INSERT INTO campaigns VALUES(?)').run('c')
 const pins=openCampaignCatalogPins(db,()=>pin);pins.pinNew('c',pin)
 const observer=openCatalogObserver(db,id=>pins.verify(id)),live=openLiveCatalogObserver(db,observer,pins)
 const g=startSession(createBalanceHero('VANGUARD',1)) as Session
 g.pois=[]
 g.npcs=[{id:'guide',node:g.node,name:{ru:'Проводник',en:'Guide'},goal:{ru:'Цель',en:'Goal'},secret:{ru:'СЕКРЕТ',en:'SECRET'},attitude:0,intelligence:10,voice:'',willing:[],hesitant:[],unwilling:[],blockedUntil:0,talked:false,helped:false}]
 try{
  db.exec("CREATE TRIGGER reject_knowledge BEFORE INSERT ON catalog_observer_knowledge BEGIN SELECT RAISE(ABORT,'observer_test_rollback'); END")
  assert.throws(()=>live.solo('c',g,'p'),/observer_test_rollback/)
  assert.equal(db.prepare('SELECT count(*) FROM catalog_observer_instances').pluck().get(),0)
  // Use an independent base database; leave the failing rule and its evidence intact.
  const recovered=new Database(':memory:');recovered.exec('CREATE TABLE campaigns(id TEXT PRIMARY KEY);INSERT INTO campaigns VALUES(\'c\')')
  const p=openCampaignCatalogPins(recovered,()=>pin);p.pinNew('c',pin)
  const o=openCatalogObserver(recovered,id=>p.verify(id)),l=openLiveCatalogObserver(recovered,o,p)
  try{
   l.solo('c',g,'p');const current=o.query('c',g.node,{role:'player',actorId:'p'})[0]
   o.mergeKnowledge('c','p',current.instanceId,{magicNature:'confirmed_no'})
   assert.throws(()=>l.personalAlias('c',g.node,'p',{instanceId:current.instanceId,locale:'en-US',name:'Raw key'}),/not_visible/)
   l.personalAlias('c',g.node,'p',{instanceId:observerInstanceReference('c',current.instanceId),locale:'en-US',name:'My guide'})
   l.solo('c',g,'p');assert.equal(o.query('c',g.node,{role:'player',actorId:'p'})[0].magicNature,'confirmed_no')
   assert.equal(o.query('c',g.node,{role:'player',actorId:'p'})[0].aliases.en,'My guide')
   assert.equal(JSON.stringify(o.query('c',g.node,{role:'public'})).includes('My guide'),false)
   g.npcs=[];l.solo('c',g,'p');assert.deepEqual(o.query('c',g.node,{role:'player',actorId:'p'}),[])
   assert.equal(recovered.prepare('SELECT count(*) FROM catalog_observer_instances').pluck().get(),1)
   assert.equal(recovered.prepare('SELECT count(*) FROM catalog_observer_aliases').pluck().get(),1)
   g.npcs=[{id:'guide',node:g.node,name:{ru:'Проводник',en:'Guide'},goal:{ru:'',en:''},secret:{ru:'',en:''},attitude:0,intelligence:10,voice:'',willing:[],hesitant:[],unwilling:[],blockedUntil:0,talked:false,helped:false}]
   l.solo('c',g,'p');assert.equal(o.query('c',g.node,{role:'player',actorId:'p'})[0].aliases.en,'My guide')
  }finally{recovered.close()}
 }finally{db.close()}
})

for(const mode of ['shared_device','multi_device'] as const)for(const locale of ['ru-RU','en-US'] as const)test(`${mode} ${locale}: live table instances, private alias receipts and reopen preserve recipient boundaries`,async()=>{
 const file=retained(),campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[]
 let store=openStore(file,()=>pin),version=0
 type Packet=Parameters<typeof store.table.handle>[0]
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],turn_id:randomUUID(),state_version:version,seat_token:tokens[mode==='shared_device'?0:seat],...(mode==='shared_device'?{seat_index:seat+1 as 1|2}:{}),...extra})
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const result=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return result}
 try{
  const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config:{...config,locale}}));tokens[0]=created.seat_token
  if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code})).seat_token!
  else players[1]=store.table.project(campaign,players[0]).seats[1].player_id
  for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:{heroName:seat===0?'North':'South',classId:'fighter',speciesId:'human',backgroundId:'soldier',playerRealName:'QA'}})
  await send('TABLE_START')
  const projected=store.table.project(campaign,players[0]),instance=projected.sceneInstances![0]
  assert.ok(instance);assert.ok(read(file).instances.length>0);assert.ok(read(file).knowledge.length>0)
  const rename=packet('TABLE_OBSERVER_ALIAS',0,{observer_alias:{instanceId:instance.id,locale,name:'Private North'}})
  const before=read(file)
  await assert.rejects(store.table.handle({...rename,turn_id:randomUUID(),seat_token:'forged'}),/seat_denied/);assert.deepEqual(read(file),before)
  assert.equal((await store.table.handle({...rename,state_version:version-1})).result,'stale');assert.deepEqual(read(file),before)
  assert.equal((await store.table.handle(rename)).audience,'self');version=store.table.project(campaign,players[0]).state_version
  assert.equal((await store.table.handle(rename)).result,'duplicate');assert.equal(read(file).aliases.length,1)
  const visible=store.table.project(campaign,players[0])
  if(mode==='multi_device'){
   assert.ok(visible.sceneObjects!.includes('Private North'))
   assert.equal(JSON.stringify(store.table.project(campaign,players[1])).includes('Private North'),false)
  }else{
   assert.equal(JSON.stringify(visible).includes('Private North'),false)
   assert.ok((await send('PRIVATE_REVEAL',0)).privateInfo!.sceneInstances!.some(i=>i.name==='Private North'))
   assert.equal(JSON.stringify((await send('PRIVATE_REVEAL',1)).privateInfo).includes('Private North'),false)
  }
  const saved=read(file);store.close();store=openStore(file,()=>pin);await send('SEAT_RESUME')
  assert.deepEqual(read(file),saved)
  if(mode==='shared_device')assert.ok((await send('PRIVATE_REVEAL',0)).privateInfo!.sceneInstances!.some(i=>i.name==='Private North'))
  else assert.ok(store.table.project(campaign,players[0]).sceneObjects!.includes('Private North'))
 }finally{store.close()}
})

test('actual solo ritual completion promotes only owner artifact knowledge and survives restore without exposing curse or sentience',async()=>{
 const file=retained(),campaign_id=randomUUID(),player_id=randomUUID()
 let store=openStore(file,()=>pin),version=0
 type Packet=Parameters<typeof store.handle>[0]
 const msg=(type:string,extra:Partial<Packet>={}):Packet=>({type,campaign_id,player_id,turn_id:randomUUID(),state_version:version,action:'',...extra})
 const send=async(action:string)=>{const reply=await store.handle(msg('TURN',{action}));version=reply.state_version;return reply}
 try{
  const made=await store.handle(msg('CREATE',{offline:true,config:{...config,classId:'wizard',archetype:'CASTER',speciesId:'dwarf',backgroundId:'sage'}}));version=made.state_version
  store.close()
  const db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY')
  try{
   const g=JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id) as {state:string}).state) as Session
   g.pilot!.gear.items=[{id:'sealed-ring',templateId:'magic_item:secret-ring',name:'Canonical secret ring',rarity:'common',requiresAttunement:false,charges:2,maxCharges:3,curse:{bound:false,revealed:false},sentience:{purpose:'PRIVATE PURPOSE',egoCharisma:10,alignment:'PRIVATE ALIGNMENT'}}]
   ;(g.campaignRituals??={}).pearl={owned:true,valueGp:100}
   db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(g),campaign_id)
  }finally{db.close()}
  store=openStore(file,()=>pin)
  const initial=(await store.handle(msg('RESUME'))).view
  assert.equal(JSON.stringify(initial).includes('Canonical secret ring'),false,'unidentified canonical name must not leak through legacy actions')
  const before=initial.sceneInstances!.find(i=>i.name==='Unidentified item')!
  assert.ok(before);assert.equal(before.magicNature,'unknown')
  assert.equal(store.observer.query(campaign_id,(await store.handle(msg('RESUME'))).view.nodes.find(n=>n.current)!.id,{role:'player',actorId:randomUUID()}).some(i=>observerInstanceReference(campaign_id,i.instanceId)===before.id),false)
  await send('ritual:book:identify');await send('ritual:stow-focus')
  const casting=await send('ritual:cast:wizard:identify:sealed-ring')
  assert.equal(casting.view.sceneInstances!.find(i=>i.id===before.id)!.magicNature,'unknown')
  const completed=await send('ritual:complete'),known=completed.view.sceneInstances!.find(i=>i.id===before.id)!
  assert.equal(known.magicNature,'confirmed_yes');assert.equal(known.name,'Canonical secret ring');assert.equal(known.activeMagicEffect,'unknown')
  assert.equal(JSON.stringify(completed.view.sceneInstances).includes('PRIVATE'),false)
  assert.equal(JSON.stringify(completed.view.sceneInstances).includes('secret-ring'),false)
  const local=read(file);store.close();store=openStore(file,()=>pin)
  assert.deepEqual((await store.handle(msg('RESUME'))).view.sceneInstances,completed.view.sceneInstances);assert.deepEqual(read(file),local)
 }finally{store.close()}
})
