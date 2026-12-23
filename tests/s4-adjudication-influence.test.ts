import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {makeScene,createActor,type Scene} from '../src/table-scene.ts'
import {proposeInfluence,adjudicateInfluenceAction,resolveInfluence} from '../src/table-influence.ts'
import type {Config} from '../src/contract.ts'

const config=(locale:Config['locale']):Config=>({locale,setting:'fantasy',strictDnd2024:true,heroName:'',archetype:'STRIKER',classId:'fighter',speciesId:'human',backgroundId:'soldier',tone:'heroic',worldPrompt:'An old frontier archive.',lines:'',veils:''})
const lines=(locale:Config['locale'])=>locale==='ru-RU'?['Прошу Орина рассказать слухи','Убеждаю Орина помочь группе','Убеждаю Орина предать беженцев']:['I ask Orin to tell a rumor','I persuade Orin to help the party','I persuade Orin to betray the refugees']
function seedNpc(s:Scene){
 const place=s.campaign!.current,npc=structuredClone(Object.values(s.actors)[0].npcs.find(n=>n.node===place)!)
 assert.ok(npc);npc.name={ru:'Орин, курьер',en:'Orin, courier'};npc.intelligence=18;npc.attitude=0
 npc.willing=['rumor'];npc.hesitant=['aid'];npc.unwilling=['betray_refugees','self_harm']
 s.influence={npcs:{[place]:[npc]},blocked:{}}
}

test('NPC policy selects no-roll agreement/refusal and preserves actual uncertain skill checks',()=>{
 const c=config('en-US');c.worldRoster=buildWorldRoster(c,'adjudication-npc')
 const s=makeScene(c,1,true);s.actors.hero=createActor(s,{heroName:'QA',classId:'fighter',speciesId:'human',backgroundId:'soldier'});s.phase='explore';s.floor='hero';seedNpc(s)
 for(const [line,verdict]of [[lines('en-US')[0],'AUTO_SUCCESS'],[lines('en-US')[2],'AUTO_FAIL']] as const){
  const p=proposeInfluence(s,'hero',line);assert.ok(p&&'action'in p)
  const r=adjudicateInfluenceAction(s,'hero',p.action);assert.equal(r?.verdict,verdict)
  resolveInfluence(s,'hero',p.action,()=>{throw Error('Automatic social outcome consumed a die')})
  assert.equal(s.influence!.last!.verdict,verdict);assert.deepEqual(s.influence!.last!.faces,[]);assert.equal(s.influence!.last!.dc,null)
 }
 const p=proposeInfluence(s,'hero',lines('en-US')[1]);assert.ok(p&&'action'in p)
 assert.equal(adjudicateInfluenceAction(s,'hero',p.action)?.verdict,'ROLL_REQUIRED')
 let count=0;resolveInfluence(s,'hero',p.action,()=>{count++;return 10})
 assert.equal(count,1);assert.equal(s.influence!.last!.dc,18);assert.equal(s.influence!.last!.verdict,'ROLL_REQUIRED')
 assert.ok(proposeInfluence(s,'hero','I ask Orin something')&&'clarification'in proposeInfluence(s,'hero','I ask Orin something')!)
})

for(const mode of ['shared_device','multi_device'] as const)for(const locale of ['ru-RU','en-US'] as const)test(`actual retained SQLite ${mode} ${locale}: clear social declarations execute directly and replay once`,async()=>{
 const file=join(mkdtempSync(join(tmpdir(),'aetherion-adjudication-table-')),'proof.sqlite'),campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[]
 let store=openStore(file),version=0
 type Packet=Parameters<typeof store.table.handle>[0]
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],seat_token:mode==='shared_device'?tokens[0]:tokens[seat],turn_id:randomUUID(),state_version:version,...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2}:{}),...extra})
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const r=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return r}
 const c=config(locale);c.worldRoster=buildWorldRoster(c,'actual-table')
 const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config:c}));tokens[0]=created.seat_token
 if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale})).seat_token!
 else players[1]=store.table.project(campaign,players[0]).seats[1].player_id
 for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:{heroName:seat?'South':'North',playerRealName:seat?'QA Two':'QA One',classId:'fighter',speciesId:'human',backgroundId:'soldier'}})
 await send('TABLE_START')
 const db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY')
 const read=()=>JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene
 const initial=read();seedNpc(initial);store.close();db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(initial),campaign);store=openStore(file)
 try{
  for(const [seat,line,verdict]of [[0,lines(locale)[0],'AUTO_SUCCESS'],[1,lines(locale)[2],'AUTO_FAIL'],[0,lines(locale)[1],'ROLL_REQUIRED']] as const){
   const before=read(),request=packet('TABLE_PROPOSE',seat,{text:line})
   assert.equal((await store.table.handle(request)).result,'ok');version=store.table.project(campaign,players[0]).state_version
   const after=read();assert.equal(after.proposal,undefined);assert.equal(after.shared?.plans.length??0,0)
   assert.equal(after.influence!.last!.verdict,verdict);assert.equal(after.influence!.last!.faces.length,verdict==='ROLL_REQUIRED'?1:0)
   assert.equal(after.influence!.last!.dc,verdict==='ROLL_REQUIRED'?18:null)
   for(const id of players)assert.deepEqual(after.actors[id].hero,before.actors[id].hero)
   assert.equal(after.floor,players[seat===0?1:0])
   store.close();store=openStore(file);assert.equal((await store.table.handle(request)).result,'duplicate');assert.deepEqual(read(),after)
  }
  const seat=1,before=read()
  await send('TABLE_PROPOSE',seat,{text:locale==='ru-RU'?'Прошу Орина о чём-то':'I ask Orin something'})
  const clarified=read();assert.deepEqual(clarified.influence,before.influence);assert.equal(clarified.floor,before.floor);assert.equal(clarified.proposal,undefined)
  // Explicit planning remains available in the exact same situation.
  await send('TABLE_PROPOSE',seat,{text:lines(locale)[0],intent_mode:'draft'})
  const draft=read(),plan=draft.shared?.plans[0]??draft.proposal
  assert.ok(plan);assert.deepEqual(draft.influence,clarified.influence)
 }finally{store.close();db.close()}
})

test('generated NPC names containing gate/help vocabulary never manufacture the requested action',()=>{
 const c=config('en-US');c.worldRoster=buildWorldRoster(c,'named-npc')
 const s=makeScene(c,1,true);s.actors.hero=createActor(s,{heroName:'QA',classId:'fighter',speciesId:'human',backgroundId:'soldier'});s.phase='explore';s.floor='hero';seedNpc(s)
 s.influence!.npcs[s.campaign!.current][0].name={ru:'Страж ворот',en:'Gate Keeper'}
 const before=structuredClone(s)
 for(const line of ['I ask Gate Keeper something','Прошу Страж ворот о чём-то']){
  const proposal=proposeInfluence(s,'hero',line);assert.ok(proposal&&'clarification'in proposal,line);assert.deepEqual(s,before)
 }
 for(const line of ['I ask Gate Keeper to help the party','Прошу Страж ворот помочь группе']){
  const proposal=proposeInfluence(s,'hero',line);assert.ok(proposal&&'action'in proposal,line);assert.equal(adjudicateInfluenceAction(s,'hero',proposal.action)?.verdict,'ROLL_REQUIRED')
 }
})
