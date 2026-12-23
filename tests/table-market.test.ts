import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import type {Scene} from '../src/table-scene.ts'
import type {Config} from '../src/contract.ts'
import {matchCombatAction} from '../src/table-combat-intent.ts'
const config:Config={locale:'en-US',setting:'fantasy',strictDnd2024:true,heroName:'',archetype:'STRIKER',tone:'heroic',worldPrompt:'A frontier town',lines:'',veils:''}
for(const mode of ['shared_device','multi_device'] as const)for(const locale of ['ru-RU','en-US'] as const)test(`market from actual table ${mode} ${locale} shares stock but not money, equipment or turns`,async()=>{
 const dir=resolve('.local/party-market',randomUUID());mkdirSync(dir,{recursive:true});const file=resolve(dir,'table.sqlite');
 let store=openStore(file),version=0;const campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[];
 type Packet=Parameters<typeof store.table.handle>[0];
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],seat_token:mode==='shared_device'?tokens[0]:tokens[seat],turn_id:randomUUID(),state_version:version,...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2}:{}),...extra});
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const result=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return result};
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene}finally{db.close()}};
 const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config:{...config,locale,startLevel:3}}));tokens[0]=created.seat_token;
 if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale})).seat_token!;
 else players[1]=store.table.project(campaign,players[0]).seats[1].player_id;
 const act=async(action:string,seat:number)=>{
  const request=packet('TABLE_ACTION',seat,{action});await store.table.handle(request);version=store.table.project(campaign,players[0]).state_version;
  const s=read(),pending=s.shared?.plans.find(p=>p.seat===seat+1);
  if(pending){const commit=packet('STAKE_CONFIRM',seat,{proposal_id:pending.id,accept:true});await store.table.handle(commit);version=store.table.project(campaign,players[0]).state_version;return commit}
  return request;
 };
 try{
  for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:{heroName:seat?'South':'North',playerRealName:'QA '+seat,classId:'fighter',speciesId:'human',backgroundId:'soldier'}});
  await send('TABLE_START')
  const before=read(),world=before.campaign!,path=[[world.current]],seen=new Set<string>()
  for(let next=path.shift();next;next=path.shift()){
   const node=world.graph.nodes.find(n=>n.id===next.at(-1))!
   if(node.role==='market'){
    for(const key of next.slice(1))await act('travel:'+key,players.indexOf(read().floor))
    break
   }
   seen.add(node.id)
   for(const key of node.links)if(!seen.has(key))path.push([...next,key])
  }
  const key=read().campaign!.current
  assert.equal(world.graph.nodes.find(n=>n.id===key)?.role,'market')
  const owner=players.indexOf(read().floor),other=1-owner,a=players[owner],b=players[other]
  const first=read()
  await send('TABLE_PROPOSE',owner,{text:locale==='ru-RU'?'Покажи товары':'Browse goods',intent_mode:'declaration'})
  const open=read(),stock=open.campaign!.markets![key].goods.dagger!
  assert.ok(stock>=2)
  assert.doesNotMatch(open.gm,/кошел|purse|\d+ GP|\d+ зм/u)
  const purchase=packet('TABLE_PROPOSE',owner,{text:locale==='ru-RU'?'Покупаю кинжал':'I buy a dagger',intent_mode:'declaration'})
  await store.table.handle(purchase);version=store.table.project(campaign,players[0]).state_version
  const bought=read()
  assert.equal(bought.campaign!.markets![key].goods.dagger,stock-1)
  assert.equal(bought.actors[a].society!.market!.held.dagger,1)
  assert.equal(bought.actors[b].hero.gold,first.actors[b].hero.gold)
  assert.ok(bought.actors[a].hero.gold<first.actors[a].hero.gold)
  assert.equal(bought.shared?.plans.length??0,0)
  store.close();store=openStore(file)
  assert.equal((await store.table.handle(purchase)).result,'duplicate')
  assert.deepEqual(read(),bought)
  await act('market:equip:stow',owner);await act('market:equip:dagger',owner)
  assert.equal(read().actors[a].pilot!.sheet.equipment!.weapon,'dagger')
  await act('market:back',owner)
  await send('FLOOR_PASS',owner,{target_player_id:b})
  await act('market:open',other)
  assert.equal(read().campaign!.markets![key].goods.dagger,stock-1)
  await act('market:buy:dagger',other)
  const shared=read()
  assert.equal(shared.campaign!.markets![key].goods.dagger,stock-2)
  assert.equal(shared.actors[a].hero.gold,bought.actors[a].hero.gold)
  assert.equal(shared.actors[b].society!.market!.held.dagger,1)
 }finally{store.close()}
})
test('an offhand declaration is never silently changed to a main-hand attack',()=>{
 const target=[{id:'foe',name:'Watcher',side:'enemy'}]
 const actions=['attack:foe','light-attack:foe'].map(id=>({id,label:id}))
 for(const text of ['Я бью второй рукой Watcher','Offhand attack Watcher']){
  assert.equal(matchCombatAction(text,actions,target,'a')?.id,'light-attack:foe')
  assert.equal(matchCombatAction(text,actions.slice(0,1),target,'a'),undefined)
 }
})
