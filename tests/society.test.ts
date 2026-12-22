import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {createGame,act,view,type Game} from '../src/game.ts'
import {activeAllies,deed,haggle,settlePrices,societyView,restPolicy} from '../src/society.ts'
import {openStore} from '../src/store.ts'
import type {Config} from '../src/contract.ts'
const cfg:Config={heroName:'Эра',setting:'fantasy',tone:'heroic',worldPrompt:'Острова над морем',lines:'',veils:'',locale:'ru-RU',archetype:'CASTER',classId:'wizard'}
const high=(lo:number,hi:number)=>hi
const low=(lo:number)=>lo
const scene=()=>act(createGame(cfg),'travel:market',undefined,high)
const shop=()=>act(scene(),'market:open')
const offered=(g:Game,id:string)=>view(g).actions.some(a=>a.id===id)

test('shop settlement enforces both price caps even at one GP and odd crafting costs',()=>{
 for(const basePriceGp of [1,2,3,5,7,11,50,100,400,10000,200000]){
  const p={basePriceGp,attitude:'Friendly' as const,renownRank:4,haggleSuccess:true}
  const {buy,sell}=settlePrices(p)
  assert.ok(Math.round(buy*100)>=80*basePriceGp)
  assert.ok(Math.round(sell*100)<=65*basePriceGp)
  assert.ok(settlePrices({...p,isCrafted:true}).sell<=basePriceGp/2)
 }
 assert.equal(settlePrices({basePriceGp:3,attitude:'Friendly',renownRank:4,haggleSuccess:true,isCrafted:true}).sell,1.5)
})
test('actual market settles both sides, stock retained and no profit',()=>{
 const g=shop(),sold=act(g,'market:sell'),bought=act(sold,'market:buy')
 assert.equal(bought.inventory.potion,g.inventory.potion)
 assert.equal(bought.society!.stock,g.society!.stock)
 assert.ok(bought.hero.gold<g.hero.gold)
 assert.throws(()=>act(scene(),'market:sell'))
 assert.throws(()=>act(scene(),'buy'))
})
test('theft is a one-shot check; covert success has no ripple, caught imposes city hostility',()=>{
 const s=shop()
 for(const rng of [high,low]){
  const g=act(act(s,'market:steal',undefined,rng),'roll',undefined,rng),info=societyView(g)
  assert.throws(()=>act(g,'market:steal'))
  if(rng===high){
   assert.deepEqual(info.factions.map(f=>f.standing),[0,0,30]);assert.equal(info.bounty,0)
   assert.equal(g.inventory.potion,s.inventory.potion+1)
  }else{
   assert.equal(info.bounty,100);assert.equal(info.moral,-25);assert.equal(info.infamy.length,1)
   assert.equal(info.factions[0].attitude,'Вражда');assert.equal(info.factions[1].attitude,'Вражда')
   assert.equal(g.inventory.potion,s.inventory.potion)
   const donated=act(act(g,'market:back'),'donate')
   assert.equal(societyView(donated).infamy.length,1)
  }
 }
})
test('public choices ripple once; duplicate reinforcement sources do not fill support slots',()=>{
 const g=act(scene(),'donate')
 assert.deepEqual(societyView(g).factions.map(f=>f.standing),[30,8,-15])
 assert.throws(()=>act(g,'donate'))
 for(const deedId of ['s1','s1','s2'])deed(g,{deedId,category:'RESCUE_OR_MERCY',targetFactionId:'order_light',magnitude:1,isPublic:true})
 const result=activeAllies(g)
 assert.equal(g.society!.social.factionStandings.order_light,60)
 assert.equal(result.activeCombatAllyIds.length,1);assert.equal(result.offFieldSupport.length,0)
})
test('24h locks are exact over midnight, a long visit still permits only one haggle',()=>{
 const g=act(act(shop(),'market:haggle',undefined,low),'roll',undefined,low)
 g.society!.lastHaggle=g.lastLongRest=1001
 g.minutes=1001+1440
 assert.equal(haggle(g,20).reason,'ONCE_PER_VISIT')
 g.society!.haggled=false
 assert.equal(haggle(g,20).allowed,true);assert.equal(restPolicy(g).allowed,true)
 g.minutes--
 assert.equal(haggle(g,20).reason,'LOCKOUT_24H');assert.equal(restPolicy(g).allowed,false)
 assert.equal(offered(g,'market:haggle'),false)
})
test('market pending die and 24h lock survive SQLite restart, receipts and repeated turn ids',async()=>{
 const path='.local/trade-'+randomUUID()
 mkdirSync(path,{recursive:true})
 const file=path+'/campaign.sqlite'
 const player_id=randomUUID(),campaign_id=randomUUID()
 let db=openStore(file)
 const packet=(action:string,state_version:number)=>({player_id,campaign_id,turn_id:randomUUID(),state_version,offline:true,action,type:action?'TURN':'RESUME'})
 try{
  const first=await db.handle({...packet('',0),type:'CREATE',config:cfg})
  const town=await db.handle(packet('travel:market',first.state_version))
  const merchant=await db.handle(packet('market:open',town.state_version))
  const pending=await db.handle(packet('market:haggle',merchant.state_version))
  assert.ok(pending.view.pendingRoll)
  db.close();db=openStore(file)
  const resumed=await db.handle(packet('',pending.state_version))
  assert.deepEqual(resumed.view.pendingRoll,pending.view.pendingRoll)
  const roll=packet('roll',resumed.state_version),done=await db.handle(roll)
  assert.deepEqual((await db.handle(roll)).view.lastRoll,done.view.lastRoll)
  db.close();db=openStore(file)
  const again=await db.handle(packet('',done.state_version))
  assert.equal(again.view.actions.some(a=>a.id==='market:haggle'),false)
  await assert.rejects(()=>db.handle(packet('market:haggle',again.state_version)))
 }finally{db.close()}
})
test('one public or covert pledge applies exactly one benefit on the boss encounter',()=>{
 const town=act(scene(),'talk')
 for(const id of ['order_light','shadow_guild','merchants']){
  const g=act(town,'pledge:'+id)
  assert.throws(()=>act(g,'pledge:order_light'))
  assert.equal(societyView(g).code,id==='order_light'?'NG':id==='shadow_guild'?'NE':'N')
  const loaded=JSON.parse(JSON.stringify(g)) as Game
  const target={...loaded,node:'spire'}
  // Give the hero the first turn so an enemy attack cannot consume the ward.
  let draws=0
  const fight=act(target,'boss',undefined,(lo,hi)=>++draws===1?hi:lo)
  assert.equal(fight.society!.benefitUsed,true)
  assert.equal(fight.inventory.potion,g.inventory.potion+(id==='shadow_guild'?0:1))
  if(id==='merchants'){
   assert.equal(fight.enemy!.hp,Math.floor(fight.enemy!.maxHp*.88))
   assert.deepEqual(societyView(fight).factions.map(f=>f.standing),[0,45,0])
  }else assert.equal(fight.tempHP,id==='order_light'?14:10)
 }
})
