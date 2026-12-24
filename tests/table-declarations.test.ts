import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import Database from 'better-sqlite3';
import {openStore} from '../src/store.ts';
import {partyFixtureJson} from './fixtures/tactical-state.ts';
import {runInNewContext} from 'node:vm';
import {createGame,type RNG} from '../src/game.ts';
import {startSession} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts';
import {hydratePartyGrid,partyFireballAim,partyGridTargets} from '../src/party-grid.ts';
import {partySpellSave} from '../src/party-spell-effects.ts';
import {matchCombatAction} from '../src/table-combat-intent.ts';
import {combatProposal,queuePlan,prepareDevice} from '../src/shared-device.ts';
import type {Scene} from '../src/table-scene.ts';
const low:RNG=min=>min;
function fixture(locale:'ru-RU'|'en-US'='en-US'){
 const hero=(name:string,classId:ClassId)=>{
  const g=startSession(createGame({heroName:name,setting:'fantasy',tone:'heroic',worldPrompt:'A city',lines:'',veils:'',locale,archetype:classToArchetype(classId),classId},low));
  g.pilot!.sheet=buildCharacter({classId,level:5});g.hero.level=5;g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.hero.stats={...g.pilot!.sheet.abilities};g.tempHP=0;return g;
 };
 const actors={caster:hero('Caster','wizard'),ally:hero('Ally','fighter')};actors.caster.pilot!.sheet.abilities.dex=30;
 const c=beginPartyCombat(actors,low),scene=hydratePartyGrid(c);
 for(const [id,x,y] of [['caster',-30,-30],['ally',0,30],['npc-guard',10,0],['npc-mage',50,50]] as const){Object.assign(scene.tokens[id],{x,y});c.positions[id]=x;}
 hydratePartyGrid(c);return {c,actors};
}
test('RU/EN table areas expose words and exact membership, preserve point addresses and do not mutate the encounter',()=>{
 for(const locale of ['ru-RU','en-US'] as const){
  const {c,actors}=fixture(locale);c.tacticalScene!.flammables=[{id:'crate',labelRu:'Ящик',labelEn:'Crate',x:100,y:100,wornOrCarried:false,ignited:false}];
  const before=JSON.stringify({c,actors}),actions=partyCombatView(c,actors,'caster').actions.filter(a=>a.id.startsWith('cast:fireball:'));
  assert.ok(actions.length);assert.equal(JSON.stringify({c,actors}),before);
  for(const action of actions){
   assert.doesNotMatch(action.label,/point=|center \(|центр \(|dir=/u);
   const aim=partyFireballAim(c,'caster',action.id.slice('cast:fireball:'.length))!;
   for(const id of partyGridTargets(aim,'caster'))assert.ok(action.label.includes(c.profiles[id].name));
   assert.ok(action.detail);assert.ok(action.declarations);assert.ok(action.confirmation);
  }
  assert.ok(actions.some(a=>a.label.includes(locale==='ru-RU'?'Поджечь: Ящик':'Ignite: Crate')));
 }
});
test('objects-only Fireball spends its ordinary spell resource, ignites, and has no damage dice, save dice or stale d20',()=>{
 const {c,actors}=fixture();c.tacticalScene!.flammables=[{id:'crate',labelRu:'Ящик',labelEn:'Crate',x:100,y:100,wornOrCarried:false,ignited:false}];
 c.lastRoll={actorId:'caster',kind:'attack',face:20,bonus:0,total:20,success:true};
 const slots=c.profiles.caster.standardSlots[2];
 partyCombatStep(c,actors,'caster','cast:fireball:point=100,100,0',()=>{throw new Error('No dice for objects-only ignition');});
 assert.equal(c.profiles.caster.standardSlots[2],slots-1);assert.equal(c.tacticalScene!.flammables[0].ignited,true);assert.equal(c.lastRoll,undefined);
});
test('automatic STR/DEX failure rolls neither d20 nor Bless/Bane and exposes no Inspiration decision or fake d20',()=>{
 const {c,actors}=fixture();
 for(const id of ['ally','npc-guard','npc-mage']){c.state.actors[id].conditions=['Unconscious'];if(id==='ally')c.state.actors[id].hp=0;}
 c.inspiration={ally:{sourceId:'caster',sides:8,expiresAtMinute:100000}};
 Object.assign(c.tacticalScene!.tokens.ally,{x:5,y:5});c.positions.ally=5;
 Object.assign(c.tacticalScene!.tokens['npc-mage'],{x:10,y:10});c.positions['npc-mage']=10;hydratePartyGrid(c);
 const die=c.inspiration.ally;
 c.spellEffects=['bless','bane'].map(spellId=>({id:spellId,sourceId:'caster',spellId,targets:['ally'],expiresAtMinute:100000,dc:0,concentration:false}));
 for(const ability of ['str','dex'] as const)assert.equal(partySpellSave(c,'ally',ability,99,()=>{throw new Error('No automatic-save rolls');}).automaticFailure,true);
 let count=0;partyCombatStep(c,actors,'caster','cast:fireball:point=0,0,0',(_min,max)=>{assert.equal(max,6);count++;return 1;});
 assert.equal(count,8);assert.equal(c.lastRoll,undefined);assert.notEqual(c.window?.trigger,'bardic_inspiration');assert.deepEqual(c.inspiration.ally,die);
});
test('spoken RU/EN object declarations propose exactly the offered action, retain risks and wait for confirmation',()=>{
 for(const locale of ['ru-RU','en-US'] as const){
  const {c,actors}=fixture(locale);c.tacticalScene!.flammables=[{id:'crate',labelRu:'Ящик',labelEn:'Crate',x:100,y:100,wornOrCarried:false,ignited:false}];
  const s={config:actors.caster.config,actors,combat:c,phase:'combat',floor:'caster',gm:'',log:[]} as unknown as Scene;prepareDevice(s,2);
  const before=JSON.stringify({c,actors}),statement=locale==='ru-RU'?'Поджечь ящик':'Ignite crate',proposal=combatProposal(s,'caster',statement);
  assert.ok('action' in proposal);assert.match(proposal.stake,locale==='ru-RU'?/без бросков/:/no damage/);
  queuePlan(s,'caster',1,statement,proposal,(message)=>{throw new Error(message);});
  assert.equal(s.shared!.plans.length,1);assert.equal(JSON.stringify({c,actors}),before);assert.equal(s.shared!.plans[0].stake,proposal.stake);
 }
});
test('near-guard and behind-enemies phrases bind to exact offered server outcomes in both languages',()=>{
 const {c,actors}=fixture(),actions=partyCombatView(c,actors,'caster').actions;
 for(const statement of ['Огненный шар у дозорного','Fireball near the guard','За спинами врагов','Behind the enemies']){
  const action=matchCombatAction(statement,actions,[],'caster');assert.ok(action,statement);
  assert.ok(action.label.includes('in area:'));assert.ok(partyFireballAim(c,'caster',action.id.slice('cast:fireball:'.length)));
 }
});
test('ambiguous, negative and compound area declarations never pick a target set silently',()=>{
 const a={id:'cast:fireball:point=5',label:'One area',declarations:['У дозорного','Near the guard']},b={...a,id:'cast:fireball:point=10',label:'Another area'};
 for(const words of ['У дозорного','Не поджечь ящик','Fireball near the guard or near the mage'])assert.equal(matchCombatAction(words,[a,b],[],'caster'),undefined);
 assert.equal(matchCombatAction('Огненный шар у дозорного',[a],[],'caster')?.id,a.id);
});
test('RU/EN weapon declarations validate the effective attack weapon and exact public target before selecting',()=>{
 const targets=[{id:'guard',name:'Дозорный',side:'enemy'},{id:'mage',name:'Маг',side:'enemy'}];
 const actions=[{id:'attack:guard',weaponId:'greatsword',label:'Атака: Дозорный · Greatsword'},{id:'attack:mage',weaponId:'greatsword',label:'Атака: Маг · Greatsword'}];
 for(const phrase of ['Я атакую дозорного мечом','Бью стражника мечом','Ударяю стража двуручным мечом','I attack the guard with my sword','Strike the sentry with a greatsword'])assert.equal(matchCombatAction(phrase,actions,targets,'hero')?.id,'attack:guard',phrase);
 for(const phrase of ['Бью стражника кинжалом','Атакую дозорного длинным мечом','I attack the guard with a longsword','Не бью стражника мечом','I attack the guard without a sword','Бью стражника мечом и кинжалом','Бью стражника или мага мечом','Бью незнакомца мечом','Бью стражника мечом?'])assert.equal(matchCombatAction(phrase,actions,targets,'hero'),undefined,phrase);
 assert.equal(matchCombatAction('Бью стражника мечом',actions,targets,'hero',{weapon:'Unarmed Strike',weaponId:'unarmed'}),undefined);
 assert.equal(matchCombatAction(actions[0].label,actions,targets,'hero',{weapon:'Unarmed Strike',weaponId:'unarmed'}),undefined);
 assert.equal(matchCombatAction('Бью стражника кулаком',actions.map(a=>({...a,weaponId:'unarmed'})),targets,'hero',{weapon:'Unarmed Strike',weaponId:'unarmed'})?.id,'attack:guard');
 assert.equal(matchCombatAction('Бью стражника мечом',actions,[...targets,{id:'other',name:'Стражник',side:'enemy'}],'hero'),undefined);
});
test('multi-device packet binds TABLE_ACTION to the current room geometry, ignoring caller or stale cached values',()=>{
 const source=readFileSync('web/table.js','utf8'),start=source.indexOf('function packet('),end=source.indexOf('\nfunction transmit()',start);
 const state={pending:null,online:true,identity:{campaign_id:'table',player_id:'seat'},room:{state_version:4,combat:{tacticalScene:{tacticalLock:{geometry_digest:'current'}}}},ui:(key:string)=>key,notice:()=>{},clearNotice:()=>{},crypto:{randomUUID:()=> 'turn'},boundKey:'',transmit:()=>{},connectionStatus:()=>{}};
 runInNewContext(source.slice(start,end)+"\npacket('TABLE_ACTION',{action:'cast:fireball:point=0',geometry_digest:'stale'});",state);
 assert.equal((state.pending as unknown as {geometry_digest:string}).geometry_digest,'current');
 state.pending=null;state.room.combat.tacticalScene.tacticalLock.geometry_digest='next';
 runInNewContext(source.slice(start,end)+"\npacket('TABLE_ACTION',{action:'cast:fireball:point=5'});",state);
 assert.equal((state.pending as unknown as {geometry_digest:string}).geometry_digest,'next');
});

async function retainedDeclarationTable(mode:'shared_device'|'multi_device',locale:'ru-RU'|'en-US',wizard=false){
 const dir=resolve('.local/table-declarations/strict-direct',randomUUID());mkdirSync(dir,{recursive:true});const file=resolve(dir,'table.sqlite');
 let store=openStore(file),version=0;const campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[];
 type Packet=Parameters<typeof store.table.handle>[0];
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],turn_id:randomUUID(),state_version:version,seat_token:mode==='shared_device'?tokens[0]:tokens[seat],...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2}:{}),...extra});
 const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config:{heroName:'',archetype:'SPECIALIST',locale,worldPrompt:'A city of crystal bridges',setting:'fantasy',tone:'heroic',scope:'campaign',lines:'',veils:'',strictDnd2024:true,startLevel:5}}));tokens[0]=created.seat_token;
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const response=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return response;};
 if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale})).seat_token!;
 else players[1]=store.table.project(campaign,players[0]).seats[1].player_id;
 for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:{heroName:seat===0?'North':'South',playerRealName:seat===0?'QA One':'QA Two',classId:seat===0&&wizard?'wizard':'fighter',speciesId:'human',backgroundId:seat===0&&wizard?'sage':'soldier'}});
 await send('TABLE_START');
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene;}finally{db.close();}};
 const s=read();s.actors[players[0]].pilot!.sheet.abilities.dex=30;if(wizard)Object.assign(s.actors[players[0]],{partySpellLoadout:{wizard:['fireball','fire-bolt','shield']}});
 const c=s.combat=beginPartyCombat(s.actors,low),scene=hydratePartyGrid(c);
 for(const [id,x,y] of [[players[0],0,0],[players[1],0,5],['npc-guard',5,0],['npc-mage',70,70]] as const){Object.assign(scene.tokens[id],{x,y});c.positions[id]=x;}
 for(const id of ['npc-guard','npc-mage'])c.state.actors[id].hp=c.state.actors[id].maxHp=1000;
 hydratePartyGrid(c);s.phase='combat';s.floor=players[0];s.campaign!.battles=1;
 store.close();const db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(partyFixtureJson(campaign,s),campaign);db.close();store=openStore(file);
 return {file,players,packet,send,read,view:()=>store.table.project(campaign,players[0]),store:()=>store,reopen(){store.close();store=openStore(file);},close(){store.close();}};
}
for(const mode of ['shared_device','multi_device'] as const)for(const locale of ['ru-RU','en-US'] as const)test(`${mode} ${locale}: clear attack and end-turn declarations execute real rules once without confirmation`,async()=>{
 const t=await retainedDeclarationTable(mode,locale);
 try{
  const before=t.read(),request=t.packet('TABLE_PROPOSE',0,{text:locale==='ru-RU'?'Я атакую дозорного мечом':'I attack the guard with my sword',intent_mode:'declaration'});
  assert.equal((await t.store().table.handle(request)).result,'ok');
  const after=t.read();assert.equal(after.shared?.plans.length??0,0);assert.equal(after.proposal,undefined);assert.equal(after.combat!.state.ledger.attacksMade,before.combat!.state.ledger.attacksMade+1);assert.equal(after.combat!.state.ledger.action,'Attack');
  assert.ok(after.combat!.lastRoll?.kind==='attack');assert.ok(after.combat!.lastRoll.face>=1&&after.combat!.lastRoll.face<=20);
  t.reopen();assert.equal((await t.store().table.handle(request)).result,'duplicate');assert.deepEqual(t.read(),after);
  await t.send('SEAT_RESUME');const turn=after.combat!.state.turn;
  assert.equal((await t.send('TABLE_PROPOSE',0,{text:locale==='ru-RU'?'Завершаю ход':'I end my turn'})).result,'ok');
  assert.ok(t.read().combat!.state.turn>turn);assert.equal(t.read().shared?.plans.length??0,0);assert.equal(t.read().proposal,undefined);
 }finally{t.close();}
});
for(const mode of ['shared_device','multi_device'] as const)test(`${mode}: ambiguity, stale geometry, wrong seat, resource risk and explicit drafts never auto-spend`,async()=>{
 const t=await retainedDeclarationTable(mode,'ru-RU',true);
 try{
  const before=t.read();await assert.rejects(t.send('TABLE_PROPOSE',1,{text:'Завершаю ход'}),/not_your_turn/);assert.deepEqual(t.read(),before);
  assert.equal((await t.send('TABLE_PROPOSE',0,{text:'Завершаю ход',geometry_digest:'0'.repeat(64)})).result,'stale');assert.deepEqual(t.read(),before);
  for(const text of ['Атакую дозорного или мага','[неразборчиво]','Не атакую дозорного','Я атакую дозорного мечом','I attack the guard with my sword']){await t.send('TABLE_PROPOSE',0,{text});assert.deepEqual(t.read().combat,before.combat);assert.equal(t.read().shared?.plans.length??0,0);assert.equal(t.read().proposal,undefined);}
  await t.send('TABLE_PROPOSE',0,{text:'Огненный шар у дозорного'});const pending=t.read();assert.deepEqual(pending.combat,before.combat);
  const plan=pending.shared?.plans[0]??pending.proposal;assert.ok(plan);assert.match(plan.stake,/North|South/);
  await assert.rejects(t.send('TABLE_PROPOSE',0,{text:'Завершаю ход'}),/proposal|not_your_turn/);assert.deepEqual(t.read(),pending);
  await t.send('STAKE_CONFIRM',0,{proposal_id:plan.id,accept:false});
  await t.send('TABLE_PROPOSE',0,{text:'Завершаю ход',intent_mode:'draft'});const draft=t.read();assert.deepEqual(draft.combat,before.combat);assert.ok(draft.shared?.plans[0]??draft.proposal);
 }finally{t.close();}
});
test('strict shared attack/end-turn buttons resolve immediately; an explicit button draft retains its old plan',async()=>{
 const t=await retainedDeclarationTable('shared_device','en-US');try{
  await t.send('TABLE_ACTION',0,{action:'attack:npc-guard'});assert.equal(t.read().shared!.plans.length,0);assert.equal(t.read().combat!.lastRoll?.kind,'attack');
  const before=t.read();await t.send('TABLE_ACTION',0,{action:'end-turn',intent_mode:'draft'});assert.deepEqual(t.read().combat,before.combat);const plan=t.read().shared!.plans[0];assert.ok(plan);
  await t.send('STAKE_CONFIRM',0,{proposal_id:plan.id,accept:false});await t.send('TABLE_ACTION',0,{action:'end-turn'});assert.equal(t.read().shared!.plans.length,0);assert.ok(t.read().combat!.state.turn>before.combat!.state.turn);
 }finally{t.close();}
});
test('shared PTT final text submits one active strict declaration; off-turn and pending-choice speech remains a draft',()=>{
 const source=readFileSync('web/shared.js','utf8'),start=source.indexOf(' onText(index,text){'),end=source.indexOf('\n onPhase(',start),body=source.slice(start+' onText(index,text){'.length,end).replace(/\},\s*$/u,'');
 const sent:unknown[]=[],state={privacy:{seat:null},document:{hidden:false},m:{stage:'play',armed:null,busy:false,draftText:'',transcript:'',room:{strictDnd2024:true,phase:'combat',plans:[] as unknown[],reactions:[] as unknown[]}},active:()=>({seat_index:2}),selectSeat:()=>{},send:(type:string,data:unknown)=>sent.push({type,data}),readDraft:()=>{},clearTimeout:()=>{},setTimeout:()=>0,transcriptTimer:0,transcriptSeat:0,draw:()=>{},$:()=>null,applyTranscript:()=>{}};
 const run=(seat:number,text:string)=>runInNewContext(`function onText(index,text){${body}}\nonText(${seat},${JSON.stringify(text)})`,state);
 run(2,'Атакую дозорного');assert.equal(sent.length,1);assert.deepEqual(JSON.parse(JSON.stringify(sent[0])),{type:'TABLE_PROPOSE',data:{text:'Атакую дозорного',intent_mode:'declaration'}});
 run(1,'Завершаю ход');assert.equal(sent.length,1);assert.equal(state.m.transcript,'Завершаю ход');
 state.m.room.plans=[{}];run(2,'Завершаю ход');assert.equal(sent.length,1);
});
for(const mode of ['shared_device','multi_device'] as const)test(`${mode}: necessary area confirmation binds geometry and pays the proposed slot exactly once after reopen`,async()=>{
 const t=await retainedDeclarationTable(mode,'en-US',true);try{
  const initial=t.read(),slots=initial.combat!.profiles[t.players[0]].standardSlots[2];
  await t.send('TABLE_PROPOSE',0,{text:'Fireball near the guard'});const before=t.read(),plan=before.shared?.plans[0]??before.proposal;assert.ok(plan);assert.deepEqual(before.combat,initial.combat);
  assert.equal((await t.send('STAKE_CONFIRM',0,{proposal_id:plan.id,accept:true})).result,'stale');assert.deepEqual(t.read(),before);
  const packet=t.packet('STAKE_CONFIRM',0,{proposal_id:plan.id,accept:true,geometry_digest:t.view().combat!.tacticalScene!.tacticalLock!.geometry_digest});
  assert.equal((await t.store().table.handle(packet)).result,'ok');const paid=t.read();assert.equal(paid.combat!.profiles[t.players[0]].standardSlots[2],slots-1);
  t.reopen();assert.equal((await t.store().table.handle(packet)).result,'duplicate');assert.deepEqual(t.read(),paid);
 }finally{t.close();}
});
