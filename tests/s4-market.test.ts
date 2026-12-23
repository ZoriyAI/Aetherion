import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import Database from 'better-sqlite3'
import {makeScene,createActor,resolveExploration,type Scene} from '../src/table-scene.ts'
import {tableMarketView,tableMarketActions,tableTradeProposal} from '../src/table-market.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {campaignMarketCount,campaignMarketConsume,campaignMarketEquip} from '../src/campaign-market.ts'
import {validateEquipment,characterEquipment} from '../src/character-equipment.ts'
import {freeSpellHands} from '../src/party-spells.ts'
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts'
import {partyGrappleFreeHands} from '../src/party-grapple.ts'
import {act as soloAct} from '../src/game.ts'
import type {Session} from '../src/session.ts'
import {purseView,ensureHeroPurse} from '../src/economy-purse.ts'
import {openStore} from '../src/store.ts'
import type {Config} from '../src/contract.ts'
const low=(lo:number)=>lo
const config:Config={heroName:'',archetype:'VANGUARD',locale:'en-US',setting:'fantasy',worldPrompt:'A frontier town',tone:'heroic',lines:'',veils:'',strictDnd2024:true}
function scene(locale:Config['locale']='en-US'){
 const c={...config,locale};c.worldRoster=buildWorldRoster(c,'s4-market')
 const s=makeScene(c,3,true)
 s.actors.a=createActor(s,{heroName:'North',classId:'paladin',speciesId:'human',backgroundId:'soldier'})
 s.actors.b=createActor(s,{heroName:'South',classId:'wizard',speciesId:'elf',backgroundId:'sage'})
 s.phase='explore';s.floor='a';s.campaign!.current=s.campaign!.graph.nodes.find(n=>n.role==='market')!.id
 s.actors.a.hero.gold=200;s.actors.b.hero.gold=73.21
 act(s,'market:open');return s
}
function act(s:Scene,action:string,id=s.floor){resolveExploration(s,Object.keys(s.actors),id,action,low)}
function own(s:Scene,id='a'){const v=tableMarketView(s,id);assert.ok(v&&'private' in v);return v.private}
for(const locale of ['ru-RU','en-US'] as const)test(`S4 ${locale}: pack preserves both occupied hands; hand purchase stows only sword and keeps shield AC`,()=>{
 const s=scene(locale),g=s.actors.a,e=characterEquipment(g.pilot!.sheet),balance=g.hero.gold,ac=g.hero.ac,other=JSON.stringify(s.actors.b)
 act(s,'market:buy-pack:potion');assert.deepEqual(s.actors.a.pilot!.sheet.equipment,e)
 const price=balance-s.actors.a.hero.gold,stock=s.campaign!.markets![s.campaign!.current].potions
 const before=campaignMarketCount(s.actors.a,'potion')
 act(s,'market:buy-hand:potion')
 const updated=s.actors.a
 assert.equal(updated.hero.gold,balance-price*2);assert.equal(campaignMarketCount(updated,'potion'),before+1)
 assert.equal(updated.pilot!.sheet.equipment!.weapon,null);assert.equal(updated.pilot!.sheet.equipment!.shield,true)
 assert.deepEqual(updated.pilot!.sheet.equipment!.heldItem,{id:'potion',hand:'right'})
 assert.equal(updated.classCombat!.stowedWeapon!.weapon,'longsword');assert.equal(updated.hero.ac,ac)
 assert.equal(s.campaign!.markets![s.campaign!.current].potions,stock-1);assert.equal(JSON.stringify(s.actors.b),other)
 assert.equal(freeSpellHands(updated),0);validateEquipment(updated.pilot!.sheet.equipment!)
 assert.equal(tableMarketActions(s,'a').some(a=>a.id==='market:buy-hand:potion'),false)
 act(s,'market:equip:stow-held-item');assert.equal(freeSpellHands(s.actors.a),1)
 assert.equal(campaignMarketCount(s.actors.a,'potion'),before+1)
 const reloaded=JSON.parse(JSON.stringify(s)) as Scene;assert.deepEqual(own(reloaded).purse,own(s).purse)
})
test('S4 projection is pure, public contains no purse/inventory/hands/actions; each authenticated viewer sees only own private data',()=>{
 const s=scene();act(s,'market:buy-hand:potion');const before=JSON.stringify(s),pub=tableMarketView(s)!,a=own(s),b=own(s,'b')
 assert.equal(JSON.stringify(s),before);assert.ok(!('private' in pub))
 assert.doesNotMatch(JSON.stringify(pub),/totalCp|denominations|hands|inventory|actions|North|South/u)
 assert.equal(a.purse.totalCp,15000);assert.equal(a.purse.totalCp,a.purse.denominations.cp+a.purse.denominations.sp*10+a.purse.denominations.ep*50+a.purse.denominations.gp*100+a.purse.denominations.pp*1000);assert.equal(b.purse.totalCp,7321)
 assert.equal(a.actions.some(x=>x.id==='market:buy-pack:torch'),true);assert.deepEqual(b.actions,[])
 assert.equal(b.playerId,'b');assert.equal(b.inventory.some(x=>x.inHand),false)
 assert.equal(JSON.stringify(tableMarketView(s,'unknown')),JSON.stringify(pub));assert.deepEqual(a.offers.map(x=>x.quantity),pub.stock.map(x=>x.quantity))
})
test('S4 validates actual purse, stock, active seat and hands before spending and commits no partial state on rejection',()=>{
 for(const change of ['money','precision','stock','seat','hands'] as const){
  const s=scene(),g=s.actors.a
  if(change==='money')g.hero.gold=0
  if(change==='precision'){s.actors.a=structuredClone(g);s.actors.a.hero.purse!.cp=.001}
  if(change==='stock')s.campaign!.markets![s.campaign!.current].potions=0
  if(change==='seat')s.floor='b'
  if(change==='hands'){g.pilot!.sheet.equipment!.weapon=null;g.pilot!.sheet.equipment!.material={kind:'arcane-focus',form:'orb',access:'held',valueGp:20}}
  const snapshot=JSON.stringify(s)
  assert.throws(()=>act(s,'market:buy-hand:potion','a'));assert.equal(JSON.stringify(s),snapshot)
 }
})
test('S4 held supply must be owned; a held copy cannot be sold; consuming the copy releases the hand without inventing another copy',()=>{
 const s=scene(),g=s.actors.a;campaignMarketEquip(g,'stow')
 assert.throws(()=>campaignMarketEquip(g,'hold:torch'),/not owned/)
 act(s,'market:buy-hand:torch');const current=s.actors.a,before=campaignMarketCount(current,'torch')
 assert.equal(tableMarketActions(s,'a').some(a=>a.id==='market:sell:torch'),false)
 assert.throws(()=>act(s,'market:sell:torch'))
 campaignMarketConsume(current,'torch');assert.equal(campaignMarketCount(current,'torch'),before-1);assert.equal(current.pilot!.sheet.equipment!.heldItem,null)
 act(s,'market:buy-hand:potion');s.actors.a.hero.hp--
 const drank=soloAct(s.actors.a,'potion',undefined,low) as Session
 assert.equal(drank.pilot!.sheet.equipment!.heldItem,null)
})
test('S4 exact text destination has no repeated confirmation and a question/negation cannot spend',()=>{
 for(const [locale,line,id]of [['en-US','I buy a potion to my hand','market:buy-hand:potion'],['ru-RU','Покупаю зелье лечения в рюкзак','market:buy-pack:potion']] as const){
  const s=scene(locale),p=tableTradeProposal(s,'a',line);assert.ok(p&&'action'in p);assert.equal(p.action,id)
  for(const q of [line+'?',locale==='ru-RU'?'Не покупаю зелье лечения':'I do not buy a potion'])assert.ok('clarification'in(tableTradeProposal(s,'a',q)??{}))
 }
})
for(const mode of ['shared_device','multi_device'] as const)for(const legacy of [false,true])test(`S4 SQLite ${mode} legacy=${legacy}: direct buy-hand settles once and replay after restart does not spend or change the other seat`,async()=>{
 const dir=mkdtempSync(join(tmpdir(),'aetherion-s4-market-')),file=join(dir,'table.sqlite');let store=openStore(file),version=0
 const campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[]
 type Packet=Parameters<typeof store.table.handle>[0]
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],seat_token:mode==='shared_device'?tokens[0]:tokens[seat],turn_id:randomUUID(),state_version:version,...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2}:{}),...extra})
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const result=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return result}
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene}finally{db.close()}}
 const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config:{...config,startLevel:3}}));tokens[0]=created.seat_token
 if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale:'en-US'})).seat_token!
 else players[1]=store.table.project(campaign,players[0]).seats[1].player_id
 try{
  for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:{heroName:seat?'South':'North',playerRealName:'QA '+seat,classId:'paladin',speciesId:'human',backgroundId:'soldier'}})
  await send('TABLE_START')
  const world=read().campaign!,queue=[[world.current]],seen=new Set<string>();let route:string[]|undefined
  for(let next=queue.shift();next;next=queue.shift()){
   const n=world.graph.nodes.find(n=>n.id===next.at(-1))!;if(n.role==='market'){route=next;break}seen.add(n.id);for(const key of n.links)if(!seen.has(key))queue.push([...next,key])
  }
  assert.ok(route)
  for(const key of route.slice(1)){
   const seat=players.indexOf(read().floor);await send('TABLE_ACTION',seat,{action:'travel:'+key})
   const s=read(),plan=s.shared?.plans.find(p=>p.seat===seat+1)
   if(plan)await send('STAKE_CONFIRM',seat,{proposal_id:plan.id,accept:true})
  }
  const seat=players.indexOf(read().floor),other=1-seat;await send('TABLE_ACTION',seat,{action:'market:open'})
  if(legacy){
   const original=read();for(const actor of Object.values(original.actors)){const {purse:_p,purseMigration:_m,...oldHero}=actor.hero;actor.hero=oldHero}
   const db=new Database(file);try{db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(original),campaign)}finally{db.close()}
  }
  const before=read();for(const actor of Object.values(before.actors))ensureHeroPurse(actor.hero)
  const req=packet('TABLE_ACTION',seat,{action:'market:buy-hand:torch'})
  const result=await store.table.handle(req);assert.equal(result.result,'ok');version=store.table.project(campaign,players[0]).state_version
  const after=read(),g=after.actors[players[seat]]
  const coins=purseView(g.hero).denominations;assert.deepEqual(coins,{cp:9,sp:4,ep:1,gp:legacy?4:24,pp:legacy?2:0});assert.equal(g.hero.purseMigration?.source,legacy?'legacy-gold':undefined)
  assert.equal(after.shared?.plans.length??0,0);assert.equal(after.proposal,undefined)
  assert.equal(g.pilot!.sheet.equipment!.heldItem?.id,'torch');assert.equal(g.pilot!.sheet.equipment!.shield,true)
  assert.equal(campaignMarketCount(g,'torch'),campaignMarketCount(before.actors[players[seat]],'torch')+1)
  assert.deepEqual(after.actors[players[other]],before.actors[players[other]])
  assert.ok(g.hero.gold<before.actors[players[seat]].hero.gold)
  store.close();store=openStore(file);assert.equal((await store.table.handle(req)).result,'duplicate');assert.deepEqual(read(),after)
  assert.equal((await store.table.handle({...req,turn_id:randomUUID()})).result,'stale');assert.deepEqual(read(),after)
  const wrong=packet('TABLE_ACTION',other,{action:'market:buy-pack:torch'});await assert.rejects(()=>store.table.handle(wrong));assert.deepEqual(read(),after)
 }finally{store.close()}
})

test('S4 held supply occupies the real combat hand, stow uses the object interaction, and retained owned weapon can be drawn after consumption',()=>{
 const s=scene();act(s,'market:buy-hand:torch');const actor=s.actors.a,ac=actor.hero.ac;
 const first=()=>{let roll=0;return beginPartyCombat(s.actors,()=>[20,1,1,1][roll++]??1)}
 const c=first();assert.equal(partyCombatView(c,s.actors,'a').active,'a');
 assert.equal(freeSpellHands(actor),0);assert.equal(partyGrappleFreeHands(c,s.actors,'a'),0);
 assert.ok(partyCombatView(c,s.actors,'a').actions.some(a=>a.id==='stow-held-item'));
 assert.ok(!partyCombatView(c,s.actors,'a').actions.some(a=>a.id==='draw-retained-weapon'));
 partyCombatStep(c,s.actors,'a','stow-held-item',low);
 assert.equal(s.actors.a.pilot!.sheet.equipment!.heldItem,null);assert.notEqual(c.state.ledger.freeObject,null);
 assert.equal(campaignMarketCount(s.actors.a,'torch'),1);assert.equal(s.actors.a.hero.ac,ac);
 campaignMarketEquip(s.actors.a,'hold:torch');campaignMarketConsume(s.actors.a,'torch');
 const next=first();assert.ok(partyCombatView(next,s.actors,'a').actions.some(a=>a.id==='draw-retained-weapon'));
 partyCombatStep(next,s.actors,'a','draw-retained-weapon',low);
 assert.equal(s.actors.a.pilot!.sheet.equipment!.weapon,'longsword');assert.equal(s.actors.a.pilot!.sheet.equipment!.shield,true);
 assert.equal(s.actors.a.classCombat!.stowedWeapon,undefined);assert.equal(next.profiles.a.weapon.sides,8);
 assert.equal(s.actors.a.hero.ac,ac);
})
