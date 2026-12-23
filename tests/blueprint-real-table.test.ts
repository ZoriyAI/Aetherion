import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import {routeSpeech} from '../src/director.ts'
import {sessionView,startSession,sessionAct} from '../src/session.ts'
import {createGame,milestone} from '../src/game.ts'
import type {Scene} from '../src/table-scene.ts'
import type {Config} from '../src/contract.ts'
import {tradeAction,enterMarket,marketActions} from '../src/society.ts'
import {campaignMarketCount,campaignMarketCarrying} from '../src/campaign-market.ts'

const config:Config={heroName:'Mira',archetype:'CASTER',classId:'wizard',backgroundId:'sage',speciesId:'elf',worldPrompt:'A lost library',locale:'en-US',setting:'fantasy',tone:'heroic',lines:'',veils:''}
type Command=Parameters<ReturnType<typeof openStore>['table']['handle']>[0]
for(const mode of ['shared_device','multi_device'] as const){
 for(const profile of [undefined,false,true])test(mode+' · explicit or omitted rules profile survives creation and resume: '+String(profile),async()=>{
  const store=openStore(':memory:')
  try{
   for(const count of mode==='shared_device'?[1,2,3,4]:[2,3,4]){
    const base={campaign_id:randomUUID(),player_id:randomUUID(),state_version:0}
    const created=await store.table.create({...base,turn_id:randomUUID(),type:'SESSION_CREATE',player_count:count,offline:true,table_mode:mode,
     config:{...config,...(profile===undefined?{}:{strictDnd2024:profile})}})
    assert.equal(created.config.strictDnd2024,profile??true)
    await store.table.handle({...base,turn_id:randomUUID(),type:'SEAT_RESUME',seat_token:created.seat_token})
    assert.equal(store.table.project(base.campaign_id,base.player_id).strictDnd2024,profile??true)
   }
  }finally{store.close()}
 })
 for(const locale of ['ru-RU','en-US']as const)test(mode+' '+locale+' · a spoken ritual is private, slotless and cannot settle twice after restart',async()=>{
  const ru=locale==='ru-RU',shared=mode==='shared_device'
  const file=join(mkdtempSync(join(tmpdir(),'aetherion-ritual-')),'state.sqlite')
  const id=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[]
  let store=openStore(file),version=0
  const project=(seat=0)=>store.table.project(id,players[shared?0:seat])
  const packet=(type:string,seat=0,props:Partial<Command>={}):Command=>({type,campaign_id:id,turn_id:randomUUID(),state_version:version,
   player_id:players[shared?0:seat],seat_token:tokens[shared?0:seat],...(shared&&type!=='SEAT_RESUME'?{seat_index:(seat+1)as 1|2}:{}),...props})
  const send=async(type:string,seat=0,props:Partial<Command>={})=>{const r=await store.table.handle(packet(type,seat,props));version=project().state_version;return r}
  const speak=(text:string)=>send('TABLE_PROPOSE',0,{text,intent_mode:'declaration'})
  const state=()=>{
   const db=new Database(file,{readonly:true})
   try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(id)as {state:string}).state)as Scene}
   finally{db.close()}
  }
  try{
   const room=await store.table.create(packet('SESSION_CREATE',0,{offline:true,table_mode:mode,player_count:2,config:{...config,locale}}))
   tokens[0]=room.seat_token
   if(shared)players[1]=project().seats[1].player_id
   else tokens[1]=(await send('SEAT_JOIN',1,{invite_code:room.invite_code,locale})).seat_token!
   for(const seat of [0,1])await send('SEAT_READY',seat,{hero:{playerRealName:seat?'Val':'Mira',heroName:seat?'South':'North',classId:'wizard',speciesId:'elf',backgroundId:'sage'}})
   await send('TABLE_START')
   const start=state(),caster=players[0],spell='detect-magic'
   const book=ru?'Выбираю Обнаружение магии в начальную книгу':'I add Detect Magic to my starting spellbook'
   await assert.rejects(send('TABLE_PROPOSE',1,{text:book}),/not_your_turn/)
   await speak(book+'?')
   assert.deepEqual(state().actors[caster].campaignRituals,start.actors[caster].campaignRituals)
   await send('TABLE_PROPOSE',0,{text:book,intent_mode:'draft'})
   const plan=state().proposal??state().shared?.plans[0]
   assert.ok(plan)
   assert.deepEqual(state().actors[caster].campaignRituals,start.actors[caster].campaignRituals)
   await send('STAKE_CONFIRM',0,{proposal_id:plan.id,accept:false})
   await speak(book)
   assert.deepEqual(state().actors[caster].campaignRituals!.wizardBook,[spell])
   await speak(ru?'Убираю фокус':'I stow my focus')
   await speak(ru?'Сотворяю Обнаружение магии как ритуал':'I cast Detect Magic as a ritual')
   const publicRoom=project()
   if(shared){
    assert.deepEqual(publicRoom.actions,[])
    assert.equal(publicRoom.panel_seat,1)
    assert.ok(!publicRoom.panels.rituals?.active[0].spell)
    const handoff=(await send('PRIVATE_REVEAL',0,{mode:'decision'})).privateInfo!
    assert.equal(handoff.panels!.rituals?.active[0].spell?.id,spell)
    assert.deepEqual(handoff.panelActions!.map(a=>a.id),['ritual:complete','ritual:cancel'])
    const other=(await send('PRIVATE_REVEAL',1,{mode:'decision'})).privateInfo!
    assert.deepEqual(other.panelActions,[]);assert.equal(other.panels!.rituals?.active[0].spell,undefined)
   }else assert.deepEqual(publicRoom.actions.map(a=>a.id),['ritual:complete','ritual:cancel'])
   assert.equal(state().actors[caster].minutes,start.actors[caster].minutes)
   store.close();store=openStore(file)
   await send('SEAT_RESUME')
   const finish=packet('TABLE_PROPOSE',0,{text:ru?'Завершаю ритуал':'I finish the ritual',intent_mode:'declaration'})
   assert.equal((await store.table.handle(finish)).result,'ok')
   version=project().state_version
   const end=state()
   for(const p of players){
    assert.ok(Math.abs(end.actors[p].minutes-start.actors[p].minutes-10.1)<1e-8)
    assert.deepEqual(end.actors[p].pilot!.sheet.slots,start.actors[p].pilot!.sheet.slots)
   }
   assert.equal(end.actors[caster].campaignRituals?.effects?.[0].spellId,spell)
   assert.equal((await store.table.handle(finish)).result,'duplicate')
   assert.equal((await store.table.handle({...finish,turn_id:randomUUID()})).result,'stale')
   assert.deepEqual(state(),end)
   const privateLine=ru?'маги[ию]':'magic'
   if(shared){
    assert.equal(project().self_actor?.campaignMagic,undefined)
    assert.deepEqual(project().observations,[])
    const first=await send('PRIVATE_REVEAL')
    const second=await send('PRIVATE_REVEAL',1)
    assert.match(JSON.stringify(first.privateInfo?.observations).toLowerCase(),new RegExp(privateLine))
    assert.deepEqual(second.privateInfo?.observations,[])
   }else{
    assert.equal(project().self_actor?.campaignMagic?.effects?.[0].spellId,spell)
    assert.equal(project(1).self_actor?.campaignMagic?.effects?.length??0,0)
    assert.deepEqual(project(1).observations,[])
   }
   assert.ok(!JSON.stringify(project().messages).includes(spell))
  }finally{store.close()}
 })
}
test('A level-up accepts a single explicit method, never guesses or uses a generic roll instruction',async()=>{
 const g=startSession(createGame({...config,strictDnd2024:true}))
 milestone(g,'level',100)
 const view=sessionView(g)
 for(const line of ['Бросить кость хитов?','Не бросаю кость хитов','Roll the Hit Die or take fixed HP','I wonder whether to roll','roll','Выбираю фиксированное значение или бросаю кость хитов']){
  assert.equal((await routeSpeech(view,line)).id,'say',line)
 }
 for(const line of ['Бросаю кость хитов','I roll my hit die'])assert.match((await routeSpeech(view,line)).id,/:roll$/)
 for(const line of ['Беру фиксированное значение','I take fixed HP'])assert.match((await routeSpeech(view,line)).id,/:fixed$/)
 const multi=structuredClone(view)
 multi.actions.push({...view.actions[0],id:'pilot:hp:wizard:3:roll',label:'Third level'})
 assert.equal((await routeSpeech(multi,'I roll my hit die')).id,'say')
 assert.equal((await routeSpeech(multi,view.actions[0].label)).id,view.actions[0].id)
})
test('Market tools and 100 GP pearl are possessions, not proficiencies, classes or invented starting items',()=>{
 const g=startSession(createGame({...config,strictDnd2024:true}))
 g.node='market';g.hero.gold=200;enterMarket(g,()=>4);tradeAction(g,'market:open')
 const weight=campaignMarketCarrying(g).gearWeightLb
 for(const id of ['thieves-tools','pearl']as const){
  assert.equal(campaignMarketCount(g,id),0)
  assert.ok(marketActions(g).some(a=>a.id==='market:buy:'+id))
  tradeAction(g,'market:buy:'+id)
  assert.equal(campaignMarketCount(g,id),1)
 }
 assert.equal(g.hero.gold,75)
 assert.equal(campaignMarketCarrying(g).gearWeightLb,weight+1)
 assert.ok(campaignMarketCarrying(g).unknownIds.includes('pearl'))
 tradeAction(g,'market:sell:pearl')
 assert.equal(campaignMarketCount(g,'pearl'),0)
 assert.ok(!campaignMarketCarrying(g).unknownIds.includes('pearl'))
 assert.throws(()=>sessionAct(g,'ritual:cast:wizard:identify:unknown'))
})
