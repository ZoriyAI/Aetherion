import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import type {Config} from '../src/contract.ts'
import type {Scene} from '../src/table-scene.ts'
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts'

type Store=ReturnType<typeof openStore>
type Packet=Parameters<Store['table']['handle']>[0]
const hero={heroName:'Кассандра / North',playerRealName:'Аня QA',classId:'wizard' as const,speciesId:'elf',backgroundId:'sage'}
const second={heroName:'Друг / South',playerRealName:'Борис QA',classId:'cleric' as const,speciesId:'human',backgroundId:'acolyte'}
const config:Config={heroName:'',archetype:'SPECIALIST',locale:'ru-RU',worldPrompt:'Детективный город под дождём. Свидетель ищет убежище.',setting:'noir',tone:'mystery',scope:'campaign',lines:'',veils:'',strictDnd2024:true}
function retained(){const dir=resolve('.local/alpha4/locale-tests',randomUUID());mkdirSync(dir,{recursive:true,mode:0o700});return resolve(dir,'table.sqlite')}
function read(file:string,campaign:string){const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene}finally{db.close()}}
function gameplay(s:Scene){
 const result=structuredClone(s)
 delete result.locales;delete result.rostersByLocale
 for(const c of [result.config,...Object.values(result.actors).map(a=>a.config)]){
  delete (c as Partial<Config>).locale;delete c.worldRoster
 }
 if(result.combat){delete result.combat.locale;for(const id of ['npc-guard','npc-mage'])if(result.combat.profiles[id])result.combat.profiles[id].name='canonical enemy role'}
 return result
}
async function table(mode:'shared_device'|'multi_device'='shared_device',topLocale?:Config['locale']){
 const file=retained(),campaign=randomUUID(),players=[randomUUID(),randomUUID()],tokens:string[]=[]
 let store=openStore(file),version=0
 const packet=(type:string,seat=1,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat-1],turn_id:randomUUID(),state_version:version,
  seat_token:mode==='shared_device'?tokens[0]:tokens[seat-1],...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat as 1|2}:{}),...extra})
 const created=await store.table.create(packet('SESSION_CREATE',1,{player_count:2,table_mode:mode,offline:true,config:{...config,startLevel:5},locale:topLocale}));tokens[0]=created.seat_token
 if(mode==='multi_device'){const joined=await store.table.handle(packet('SEAT_JOIN',2,{invite_code:created.invite_code,locale:'ru-RU'}));tokens[1]=joined.seat_token!}
 async function send(type:string,seat=1,extra:Partial<Packet>={}){const result=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return result}
 const view=(seat=1)=>store.table.project(campaign,players[mode==='shared_device'?0:seat-1])
 return {file,campaign,players,tokens,created,packet,send,view,read:()=>read(file,campaign),store:()=>store,
  reopen(){store.close();store=openStore(file)},close(){store.close()}}
}

test('top-level creation locale wins; lobby switching preserves drafted hero, world identity and all resources',async()=>{
 const t=await table('shared_device','en-US')
 try{
  assert.equal(t.created.locale,'en-US');assert.equal(t.created.config.locale,'en-US')
  await t.send('SEAT_READY',1,{hero})
  const before=t.read(),identity=before.config.worldId,version=t.view().state_version
  const result=await t.send('SEAT_RESUME',1,{locale:'ru-RU'})
  assert.equal(result.audience,'self');assert.equal(t.view().state_version,version)
  assert.equal(t.view().locale,'ru-RU');assert.equal(t.view().content_locale,'ru-RU')
  assert.equal(t.read().config.worldId,identity);assert.deepEqual(gameplay(t.read()),gameplay(before))
  assert.equal(t.view().seats[0].hero_name,hero.heroName);assert.equal(t.view().seats[0].player_name,hero.playerRealName)
  assert.ok(t.view().seats[0].ac!>0);assert.ok(t.view().seats[0].slots);assert.ok(t.view().seats[0].resources)
  assert.deepEqual(t.view().self_actor!.slots,t.view().seats[0].slots!.standard)
  assert.match(t.view().world.classes[0].name,/[а-яё]/i)
  assert.equal(t.read().gm,before.gm,'existing GM statement is not rewritten')
  t.reopen();assert.equal(t.view().locale,'ru-RU');assert.deepEqual(gameplay(t.read()),gameplay(before))
 }finally{t.close()}
})

test('shared live locale switch preserves stakes, world/history/private ownership; subsequent event uses stored locale',async()=>{
 const t=await table()
 try{
  await t.send('SEAT_READY',1,{hero});await t.send('SEAT_READY',2,{hero:second});await t.send('TABLE_START')
  await t.send('TABLE_ACTION',1,{action:'inspect'})
  const inspection=t.view().plans![0]
  await t.send('STAKE_CONFIRM',1,{proposal_id:inspection.id,accept:true})
  const privateBefore=await t.send('PRIVATE_REVEAL',1)
  assert.ok(privateBefore.privateInfo?.observations.length)
  await t.send('TABLE_PROPOSE',1,{text:'Я исследую следы'})
  const before=t.read(),snapshot=t.view(),plan=snapshot.plans![0]
  assert.ok(plan);assert.match(plan.stake,/[а-яё]/i)
  await t.send('SEAT_RESUME',1,{locale:'en-US',state_version:0})
  const english=t.view()
  assert.equal(english.state_version,snapshot.state_version);assert.deepEqual(gameplay(t.read()),gameplay(before))
  assert.equal(english.locale,'en-US');assert.equal(english.content_locale,'en-US')
  assert.notEqual(english.campaign!.current.title,snapshot.campaign!.current.title)
  assert.notEqual(english.world.classes[0].name,snapshot.world.classes[0].name)
  assert.deepEqual(english.plans,snapshot.plans);assert.equal(english.gm,snapshot.gm);assert.deepEqual(english.log,snapshot.log)
  assert.deepEqual((await t.send('PRIVATE_REVEAL',1)).privateInfo,privateBefore.privateInfo)
  assert.ok(!JSON.stringify(english).includes(privateBefore.privateInfo!.observations[0]))
  assert.deepEqual((await t.send('PRIVATE_REVEAL',2)).privateInfo!.observations,[])
  assert.equal(english.world.prompt,config.worldPrompt);assert.equal(english.seats[0].hero_name,hero.heroName)
  assert.deepEqual(english.seats.map(s=>({hp:s.hp,ac:s.ac,slots:s.slots,resources:s.resources})),snapshot.seats.map(s=>({hp:s.hp,ac:s.ac,slots:s.slots,resources:s.resources})))
  t.reopen();assert.deepEqual(t.view(),english)
  await t.send('STAKE_CONFIRM',1,{proposal_id:plan.id,accept:false})
  assert.match(t.view().gm,/Plan cancelled/);assert.deepEqual(t.view().log.slice(0,-1),snapshot.log)
  assert.ok(!JSON.stringify(t.view()).includes('rostersByLocale'));assert.deepEqual(t.view().observations,[])
  console.log(JSON.stringify({proof:'locale-shared-retained',database:t.file,reopen:'exact',stakes:'preserved',new_event_locale:'en-US'}))
 }finally{t.close()}
})

test('separate players keep independent locales, private messages and proposal ownership across reconnect',async()=>{
 const t=await table('multi_device')
 try{
  await t.send('SEAT_READY',1,{hero});await t.send('SEAT_READY',2,{hero:second});await t.send('TABLE_START')
  await t.send('TABLE_PROPOSE',1,{text:'Я исследую следы'})
  await t.send('TABLE_SAY',2,{text:'Личное сообщение QA',mode:'whisper',target_player_id:t.players[0]})
  const before=t.read(),stake=t.view(1).proposal
  await t.send('SEAT_RESUME',2,{locale:'en-US'})
  assert.equal(t.view(2).locale,'en-US');assert.equal(t.view(1).locale,'ru-RU')
  assert.equal(t.view(1).content_locale,'en-US');assert.deepEqual(t.view(1).proposal,stake);assert.equal(t.view(2).proposal,undefined)
  assert.deepEqual(gameplay(t.read()),gameplay(before));assert.equal(t.view(2).world.prompt,config.worldPrompt)
  assert.equal((t.view(1).whispers[0] as {text:string}).text,'Личное сообщение QA')
  assert.ok(!('resources' in t.view(2).seats[0]),'another player does not gain a private sheet resource projection')
  const own=t.view(2).self_actor!;assert.ok(own.ac>0);assert.ok(own.resources);assert.ok(own.spell_slots)
  const beforeReject=JSON.stringify(t.read())
  await assert.rejects(t.store().table.handle(t.packet('SEAT_RESUME',2,{player_id:t.players[0],locale:'en-US'})),/seat_denied/)
  await assert.rejects(t.store().table.handle(t.packet('SEAT_RESUME',2,{locale:'fr-FR' as Config['locale']})),/invalid_locale/)
  assert.equal(JSON.stringify(t.read()),beforeReject)
  t.reopen();assert.equal(t.view(1).locale,'ru-RU');assert.equal(t.view(2).locale,'en-US');assert.deepEqual(t.view(1).proposal,stake)
 }finally{t.close()}
})

test('switching during an actual combat window changes available labels, never reaction state, deadlines or resources',async()=>{
 const t=await table()
 try{
  await t.send('SEAT_READY',1,{hero});await t.send('SEAT_READY',2,{hero:second});await t.send('TABLE_START')
  // Retained isolated fixture enters a real reducer-generated reaction window deterministically.
  const scene=t.read();scene.combat=beginPartyCombat(scene.actors,(min)=>min);scene.phase='combat';scene.floor='';scene.campaign!.battles=1
  for(let i=0;i<40&&!scene.combat.window&&!scene.combat.outcome;i++){
   const active:string|null=partyCombatView(scene.combat,scene.actors,t.players[0]).active
   assert.ok(active);partyCombatStep(scene.combat,scene.actors,active,'end-turn',(min)=>min)
  }
  assert.ok(scene.combat.window,'fixture must contain a real pending cast/Shield window')
  scene.deadline={id:scene.combat.window.id,at:1}
  const db=new Database(t.file);db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(scene),t.campaign);db.close()
  const before=t.read(),old=t.view(),windowId=old.combat!.window!.id
  await t.send('SEAT_RESUME',1,{locale:'en-US'})
  const next=t.view();assert.equal(next.combat!.window!.id,windowId);assert.equal(next.window?.expires_at_ms,old.window?.expires_at_ms)
  assert.deepEqual(gameplay(t.read()),gameplay(before));assert.deepEqual(next.combat!.participants.map(p=>({id:p.id,hp:p.hp,ac:p.ac})),old.combat!.participants.map(p=>({id:p.id,hp:p.hp,ac:p.ac})))
  assert.equal(next.state_version,old.state_version)
  assert.ok(next.reactions!.flatMap(r=>r.options).some(a=>/Shield|Counterspell|Opportunity|readied/.test(a.label)))
  assert.deepEqual(next.combat!.log,old.combat!.log)
  assert.ok(next.combat!.participants.filter(p=>p.side==='enemy').every(p=>!/Дозорный|Маг у ворот/.test(p.name)))
  assert.deepEqual(next.combat!.self.slots,old.combat!.self.slots)
  assert.deepEqual(next.combat!.self.resources,old.combat!.self.resources)
 }finally{t.close()}
})
