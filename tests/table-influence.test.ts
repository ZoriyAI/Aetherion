import test from 'node:test'
import assert from 'node:assert/strict'
import {createBalanceHero,type RNG} from '../src/game.ts'
import {startSession} from '../src/session.ts'
import {makeScene,resolveExploration,sceneActions} from '../src/table-scene.ts'
import {proposeInfluence,influenceAction,resolveInfluence} from '../src/table-influence.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import type {Config} from '../src/contract.ts'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import type {Scene} from '../src/table-scene.ts'
const low:RNG=lo=>lo
const noRoll:RNG=()=>{throw Error('This social outcome must not consume a die')}
function fixture(locale:'ru-RU'|'en-US'='en-US'){
 const config:Config={locale,setting:'fantasy',strictDnd2024:true,heroName:'Ivy',archetype:'STRIKER',classId:'fighter',speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'Frontier',lines:'',veils:''}
 config.worldRoster=buildWorldRoster(config,'influence-proof')
 const s=makeScene(config,3,true);s.phase='explore';s.floor='hero';s.actors.hero=startSession(createBalanceHero('STRIKER',3,low,0,config))
 const npc=structuredClone(s.actors.hero.npcs.find(n=>n.node===s.campaign!.current)!)
 assert.ok(npc);npc.name={ru:'Орин, курьер',en:'Orin, courier'};npc.intelligence=18;npc.attitude=0
 s.influence={npcs:{[s.campaign!.current]:[npc]},blocked:{}}
 return {s,npc}
}
function proposal(s:ReturnType<typeof fixture>['s'],line:string){const p=proposeInfluence(s,'hero',line);assert.ok(p&&'action'in p,line);return p}
test('RU/EN requests name a real NPC and expose willingness and honest DC before any roll or mutation',()=>{
 for(const locale of ['ru-RU','en-US'] as const){const {s}=fixture(locale),before=structuredClone(s)
  const p=proposal(s,locale==='ru-RU'?'Убеждаю Орина помочь группе':'I persuade Orin to help the party')
  assert.ok(proposal(s,locale==='ru-RU'?'Орин, пожалуйста помоги группе':'Orin, please help the party'))
  assert.match(p.stake,/18/);assert.deepEqual(s,before);assert.ok(influenceAction(s,'hero',p.action))
  assert.ok(!sceneActions(s,'hero').some(a=>a.id==='negotiate'));assert.ok(sceneActions(s,'hero').some(a=>a.id==='social:courier'))
 }
})
test('Willing rumor and repugnant requests produce meaningful compliance or refusal without a die or invented DC',()=>{
 const {s}=fixture();const willing=proposal(s,'I ask Orin to tell the rumor')
 resolveInfluence(s,'hero',willing.action,noRoll);assert.equal(s.influence!.last!.success,true);assert.equal(s.influence!.last!.dc,null);assert.deepEqual(s.influence!.last!.faces,[]);assert.ok(s.solution)
 const refused=proposal(s,'I persuade Orin to betray the refugees');const previous=s.solution
 resolveInfluence(s,'hero',refused.action,noRoll);assert.equal(s.influence!.last!.success,false);assert.equal(s.influence!.last!.dc,null);assert.equal(s.solution,previous);assert.equal(s.lastPublicRoll,undefined)
})
test('Friendly/Hostile attitude and Help cancel correctly; failed approach is persisted for24 hours',()=>{
 for(const [attitude,aid,count,success] of [[40,false,2,true],[-40,false,2,false],[-40,true,1,false]] as const){const {s,npc}=fixture();npc.attitude=attitude;if(aid)s.help={ally:'hero',skill:'persuasion'}
  const p=proposal(s,'I persuade Orin to help the party'),faces=[1,20];let rolls=0
  resolveInfluence(s,'hero',p.action,()=>faces[rolls++]);assert.equal(rolls,count);assert.equal(s.influence!.last!.success,success);assert.equal(s.influence!.last!.dc,18)
  if(!success){const saved=JSON.parse(JSON.stringify(s));assert.equal(influenceAction(saved,'hero',p.action),undefined);saved.actors.hero.minutes+=1440;assert.ok(influenceAction(saved,'hero',p.action))}
 }
})
test('Different approaches choose their actual ability and unsupported or unsafe speech never guesses',()=>{
 const {s,npc}=fixture();npc.attitude=0
 for(const [line,skill] of [['I deceive Orin to get help','deception'],['Запугиваю Орина, чтобы он помог','intimidation'],['I entertain Orin to get help','performance']] as const){const p=proposal(s,line);resolveInfluence(s,'hero',p.action,()=>20);assert.equal(s.influence!.last!.approach,skill)}
 for(const line of ['Не убеждаю Орина помочь','I persuade Orin to help or tell a rumor','I persuade the dragon to help','I persuade Orin to give me a kingdom','I calm Orin to get help'])assert.ok(!('action'in(proposeInfluence(s,'hero',line)??{})),line)
 s.influence!.npcs[s.campaign!.current].push({...structuredClone(npc),id:'other',name:{ru:'Орин',en:'Orin'}})
 assert.ok(!('action'in(proposeInfluence(s,'hero','I persuade Orin to help')??{})))
})
test('Encoded requests cannot inject DC, success, willingness, another NPC or off-turn execution',()=>{
 const {s}=fixture(),p=proposal(s,'I persuade Orin to help')
 for(const value of [['courier','persuasion','aid',0],['courier','persuasion','win'],['missing','persuasion','aid'],['courier','unknown','aid']])assert.equal(influenceAction(s,'hero','influence:'+Buffer.from(JSON.stringify(value)).toString('base64url')),undefined)
 const before=structuredClone(s);s.floor='other';assert.throws(()=>resolveInfluence(s,'hero',p.action,noRoll),/unavailable/);s.floor='hero';assert.deepEqual(s,before)
 s.influence!.npcs[s.campaign!.current][0].intelligence=19
 assert.equal(influenceAction(s,'hero',p.action),undefined,'changed NPC DC invalidates the old proposal instead of changing its stake')
 resolveExploration(s,['hero'],'hero','social:courier');assert.equal(s.influence!.last,undefined)
})
test('Animal Handling uses Wisdom only for an authored Beast or Monstrosity',()=>{
 const {s,npc}=fixture();Object.assign(npc,{creatureType:'Beast'});const p=proposal(s,'I calm Orin to get help')
 resolveInfluence(s,'hero',p.action,()=>20);assert.equal(s.influence!.last!.approach,'animalHandling')
 const g=s.actors.hero;assert.equal(s.influence!.last!.bonus,Math.floor((g.hero.stats.wis-10)/2)+(g.hero.skillProficiencies?.includes('animalHandling')?g.pilot!.sheet.proficiencyBonus:0))
})
for(const mode of ['shared_device','multi_device'] as const)for(const locale of ['ru-RU','en-US'] as const)test(`Real retained SQLite ${mode} ${locale}: natural social proposal, no-roll and check execute once and reconnect`,async()=>{
 const dir=resolve('.local/table-influence',randomUUID());mkdirSync(dir,{recursive:true});const file=resolve(dir,'table.sqlite')
 let store=openStore(file),version=0;const campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[]
 type Packet=Parameters<typeof store.table.handle>[0]
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],seat_token:mode==='shared_device'?tokens[0]:tokens[seat],turn_id:randomUUID(),state_version:version,...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2}:{}),...extra})
 const config={...fixture(locale).s.config,heroName:'',startLevel:5}
 const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config}));tokens[0]=created.seat_token
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const r=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return r}
 if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale})).seat_token!
 else players[1]=store.table.project(campaign,players[0]).seats[1].player_id
 for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:{heroName:seat?'South':'North',playerRealName:seat?'QA Two':'QA One',classId:'fighter',speciesId:'human',backgroundId:'soldier'}})
 await send('TABLE_START')
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene}finally{db.close()}}
 const s=read(),npc=structuredClone(s.actors[players[0]].npcs.find(n=>n.node===s.campaign!.current)!)
 npc.name={ru:'Орин, курьер',en:'Orin, courier'};npc.intelligence=15;s.influence={npcs:{[s.campaign!.current]:[npc]},blocked:{}}
 for(const g of Object.values(s.actors)){g.hero.stats.cha=30;g.hero.skillProficiencies=['persuasion'];g.hero.expertiseSkills=['persuasion'];g.hero.exhaustion=0}
 store.close();const seed=new Database(file);seed.pragma('journal_mode=PERSIST');seed.pragma('temp_store=MEMORY');seed.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(s),campaign);seed.close();store=openStore(file)
 try{
  for(const [seat,line,roll] of [[0,locale==='ru-RU'?'Прошу Орина рассказать слухи':'I ask Orin to tell a rumor',false],[1,locale==='ru-RU'?'Убеждаю Орина помочь группе':'I persuade Orin to help the party',true]] as const){
   const before=read();await send('TABLE_PROPOSE',seat,{text:line,intent_mode:'draft'});const proposed=read(),plan=proposed.shared?.plans[0]??proposed.proposal
   assert.ok(plan);assert.deepEqual(proposed.influence!.last,before.influence!.last)
   assert.match(plan.stake,roll?/15/:locale==='ru-RU'?/без броска/:/no roll/)
   const commit=packet('STAKE_CONFIRM',seat,{proposal_id:plan.id,accept:true});assert.equal((await store.table.handle(commit)).result,'ok');version=store.table.project(campaign,players[0]).state_version
   const after=read();assert.equal(after.influence!.last!.success,true);assert.equal(after.influence!.last!.dc,roll?15:null);assert.equal(after.influence!.last!.faces.length,roll?1:0);assert.equal(after.shared?.plans.length??0,0);assert.equal(after.proposal,undefined)
   store.close();store=openStore(file);assert.equal((await store.table.handle(commit)).result,'duplicate');assert.deepEqual(read(),after)
  }
 }finally{store.close()}
})
