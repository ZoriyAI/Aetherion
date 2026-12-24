import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,copyFileSync} from 'node:fs'
import {resolve} from 'node:path'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import {openCampaignCatalogPins,CampaignCatalogPinError,type CatalogIdentity} from '../src/catalog-v2/campaign-pins.ts'
import {createBalanceHero,beginEncounter} from '../src/game.ts'
import {startSession} from '../src/session.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import type {Config} from '../src/contract.ts'

const originalEndpoint=process.env.AETHERION_LLM_URL
before(()=>{process.env.AETHERION_LLM_URL=''})
after(()=>{if(originalEndpoint===undefined)Reflect.deleteProperty(process.env,'AETHERION_LLM_URL');else process.env.AETHERION_LLM_URL=originalEndpoint})
const first:CatalogIdentity={snapshotSha256:'a'.repeat(64),registrySha256:'b'.repeat(64)}
const second:CatalogIdentity={snapshotSha256:'c'.repeat(64),registrySha256:'b'.repeat(64)}
const config:Config={locale:'en-US',scope:'campaign',setting:'fantasy',heroName:'Pin QA',archetype:'VANGUARD',tone:'heroic',worldPrompt:'A frontier town with guarded roads',lines:'',veils:''}
const retainedFile=()=>resolve(mkdtempSync(resolve('.local/catalog-campaign-pins-')),'campaigns.sqlite')
function read(file:string){
 const db=new Database(file,{readonly:true})
 try{return {campaigns:db.prepare('SELECT * FROM campaigns ORDER BY id').all(),pins:db.prepare('SELECT * FROM campaign_catalog_pins ORDER BY campaign_id').all(),turns:db.prepare('SELECT * FROM turn_logs ORDER BY campaign_id,turn_id').all()}}
 finally{db.close()}
}
const mismatch=(error:unknown)=>error instanceof CampaignCatalogPinError&&error.code==='campaign_catalog_pin_mismatch'&&error.required.catalogSnapshotSha256===first.snapshotSha256&&/Restore these exact verified/.test(error.message)

test('additive local-FK pin migration preserves old saves, creates no legacy pin, and refuses repinning',()=>{
 const file=retainedFile(),db=new Database(file)
 try{
  db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY; CREATE TABLE campaigns(id TEXT PRIMARY KEY,state TEXT); INSERT INTO campaigns VALUES('legacy','{\"old\":true}')")
  let active:CatalogIdentity|undefined=first
  const pins=openCampaignCatalogPins(db,()=>active)
  assert.equal(pins.verify('legacy'),undefined)
  assert.deepEqual(db.prepare('SELECT * FROM campaigns').all(),[{id:'legacy',state:'{"old":true}'}])
  db.prepare('INSERT INTO campaigns VALUES(?,?)').run('new','{}')
  pins.pinNew('new',pins.capture())
  const original=pins.get('new')
  assert.equal(original?.registrySha256,first.registrySha256)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  assert.ok((db.prepare('PRAGMA foreign_key_list(campaign_catalog_pins)').all() as {table:string}[]).every(row=>row.table==='campaigns'))
  assert.throws(()=>pins.pinNew('new',first),/immutable_catalog_pin/)
  active=second;assert.throws(()=>pins.verify('new'),mismatch);assert.deepEqual(pins.get('new'),original)
  active={...first,registrySha256:'d'.repeat(64)};assert.throws(()=>pins.verify('new'),mismatch)
  active=undefined;assert.throws(()=>pins.verifyAll(),mismatch)
  active=first;assert.deepEqual(pins.verify('new'),original)
  openCampaignCatalogPins(db,()=>active);assert.deepEqual(pins.get('new'),original)
 }finally{db.close()}
})

test('solo creation pins atomically; mismatch blocks resume and resource use, exact restored copy resumes',async()=>{
 const file=retainedFile();let active:CatalogIdentity|undefined=first
 let store=openStore(file,()=>active)
 const identity={campaign_id:randomUUID(),player_id:randomUUID()}
 const request=(type:string,extra:Record<string,unknown>={})=>({type,...identity,turn_id:randomUUID(),state_version:1,action:'',...extra})
 try{
  await store.handle(request('CREATE',{config,offline:true,state_version:0}))
  const original=read(file);assert.equal(original.pins.length,1)
  for(const changed of [second,{...first,registrySha256:'d'.repeat(64)},undefined]){
   active=changed
   await assert.rejects(store.handle(request('RESUME')),mismatch)
   await assert.rejects(store.handle(request('TURN',{action:'short-rest'})),mismatch)
   assert.throws(()=>store.worldPatch(identity.campaign_id,{}),mismatch)
   assert.throws(()=>store.observer.query(identity.campaign_id,'place',{role:'gm'}),mismatch)
   assert.deepEqual(read(file),original)
  }
  store.close();active=second
  store=openStore(file,()=>active)
  await assert.rejects(store.handle(request('RESUME')),mismatch)
  store.close()
  assert.deepEqual(read(file),original)
  const restored=resolve(mkdtempSync(resolve('.local/catalog-campaign-pins-restored-')),'restored.sqlite')
  copyFileSync(file,restored)
  active=first;store=openStore(restored,()=>active)
  const resumed=await store.handle(request('RESUME'));assert.equal(resumed.state_version,1)
  const rested=await store.handle(request('TURN',{action:'short-rest'}));assert.equal(rested.state_version,2);assert.equal(rested.view.rules?.hitDice,1)
  assert.deepEqual(read(restored).pins,original.pins)
 }finally{store.close()}
})

test('solo draft pins once; legacy and catalog-absent creation remain honestly unpinned',async()=>{
 const file=retainedFile();let active:CatalogIdentity|undefined
 let store=openStore(file,()=>active)
 const identity={campaign_id:randomUUID(),player_id:randomUUID()}
 const request=(type:string)=>({type,...identity,turn_id:randomUUID(),state_version:0,action:'',config,offline:true,player_count:1})
 try{
  await store.draft(request('SESSION_CREATE'));assert.deepEqual(read(file).pins,[])
  active=first
  await store.draft(request('RESUME_DRAFT'));assert.deepEqual(read(file).pins,[])
  await store.handle(request('FORGE'));assert.deepEqual(read(file).pins,[])
  store.close();store=openStore(file,()=>active)
  await store.handle(request('RESUME'));assert.deepEqual(read(file).pins,[])
  const fresh={...request('SESSION_CREATE'),campaign_id:randomUUID()}
  await store.draft(fresh);const pinned=read(file)
  assert.equal(pinned.pins.length,1)
  active=second
  await assert.rejects(store.draft({...fresh,type:'RESUME_DRAFT',turn_id:randomUUID()}),mismatch)
  assert.deepEqual(read(file),pinned)
 }finally{store.close()}
})

for(const mode of ['shared_device','multi_device'] as const)test(`table ${mode} pins new saves and checks restore/actions before any saved state changes`,async()=>{
 const file=retainedFile();let active:CatalogIdentity|undefined=first
 let store=openStore(file,()=>active)
 const campaign_id=randomUUID(),player_id=randomUUID()
 type Packet=Parameters<typeof store.table.handle>[0]
 const packet=(type:string,extra:Partial<Packet>={}):Packet=>({type,campaign_id,player_id,turn_id:randomUUID(),state_version:0,...extra})
 try{
  const created=await store.table.create(packet('SESSION_CREATE',{offline:true,player_count:mode==='shared_device'?1:2,table_mode:mode,config}))
  const before=read(file);assert.equal(before.pins.length,1)
  const ready=packet('SEAT_READY',{seat_token:created.seat_token,...(mode==='shared_device'?{seat_index:1 as const}:{}),hero:{heroName:'Pin QA',playerRealName:'Pin Tester',classId:'fighter',speciesId:'human',backgroundId:'soldier'}})
  active=second
  assert.throws(()=>store.table.project(campaign_id,player_id),mismatch)
  assert.throws(()=>store.table.deadline(campaign_id),mismatch)
  await assert.rejects(store.table.handle(ready),mismatch)
  assert.deepEqual(read(file),before)
  active=first;await store.table.handle(ready)
  const prepared=read(file);assert.notDeepEqual(prepared.campaigns,before.campaigns);assert.deepEqual(prepared.pins,before.pins)
  store.close();store=openStore(file,()=>active)
  assert.equal(store.table.project(campaign_id,player_id).seats[0].hero_name,'Pin QA')
  active=undefined
  await assert.rejects(store.table.handle(packet('TABLE_ACTION',{seat_token:created.seat_token,action:'market:buy:dagger',seat_index:1,state_version:1})),mismatch)
  assert.deepEqual(read(file),prepared)
 }finally{store.close()}
})

test('capture protects async creation from changed catalog and never leaves a partial campaign',async()=>{
 const file=retainedFile();let calls=0
 const store=openStore(file,()=>++calls===1?first:second)
 try{
  await assert.rejects(store.handle({type:'CREATE',campaign_id:randomUUID(),player_id:randomUUID(),turn_id:randomUUID(),state_version:0,action:'',config,offline:true}),mismatch)
  assert.deepEqual(read(file),{campaigns:[],pins:[],turns:[]})
 }finally{store.close()}
})

test('table without a catalog remains unpinned when a verified catalog later becomes available',async()=>{
 const file=retainedFile();let active:CatalogIdentity|undefined
 const store=openStore(file,()=>active),campaign_id=randomUUID(),player_id=randomUUID()
 try{
  await store.table.create({type:'SESSION_CREATE',campaign_id,player_id,turn_id:randomUUID(),state_version:0,offline:true,player_count:1,table_mode:'shared_device',config})
  assert.deepEqual(read(file).pins,[])
  active=first
  assert.equal(store.table.project(campaign_id,player_id).phase,'lobby')
  assert.deepEqual(read(file).pins,[])
 }finally{store.close()}
})

test('startup migrates only compatible campaigns; a different pinned version remains intact and cannot block its neighbour',async()=>{
 const file=retainedFile();let active:CatalogIdentity=first
 openStore(file,()=>active).close()
 const oldId=randomUUID(),currentId=randomUUID(),owner=randomUUID()
 const low=(min:number)=>min
 const combatConfig:Config={...config,classId:'wizard',speciesId:'human',backgroundId:'soldier',archetype:'CASTER',strictDnd2024:true}
 combatConfig.worldRoster=buildWorldRoster(combatConfig,'pin-migration-world')
 const combat=beginEncounter(startSession(createBalanceHero('CASTER',7,low,0,combatConfig)),'low',low)
 const retained=JSON.stringify(combat,(key,value)=>key==='tacticalScene'||key==='gridZoneSnapshot'?undefined:value)
 const db=new Database(file)
 try{
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY')
  const pins=openCampaignCatalogPins(db,()=>active)
  const insert=db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,4,?)')
  insert.run(oldId,owner,retained);pins.pinNew(oldId,pins.capture())
  active=second;insert.run(currentId,owner,retained);pins.pinNew(currentId,pins.capture())
 }finally{db.close()}
 const store=openStore(file,()=>active)
 try{
  const rows=read(file).campaigns as {id:string;state:string;state_version:number}[]
  assert.equal(rows.find(row=>row.id===oldId)?.state,retained)
  const upgraded=rows.find(row=>row.id===currentId)!
  assert.equal(upgraded.state_version,4);assert.ok(JSON.parse(upgraded.state).enemy.tacticalScene)
  const req=(campaign_id:string)=>({type:'RESUME',campaign_id,player_id:owner,turn_id:randomUUID(),state_version:4,action:''})
  await assert.rejects(store.handle(req(oldId)),mismatch)
  assert.equal((await store.handle(req(currentId))).state_version,4)
  assert.equal((read(file).campaigns as {id:string;state:string}[]).find(row=>row.id===oldId)?.state,retained)
 }finally{store.close()}
})
