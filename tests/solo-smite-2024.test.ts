import {soloFixtureJson} from './fixtures/tactical-state.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {createGame,beginEncounter,act,legalActions,type RNG} from '../src/game.ts';
import {buildCharacter} from '../src/classes.ts';
import {initPilot} from '../src/progression.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {classCombatActions,ensureClassCombat,type ClassGame} from '../src/class-actions.ts';
import {targetCreatureIdentity,adversary,creatureIdentity} from '../src/encounter-actors.ts';
import {CREATURE_TYPES,type CreatureType} from '../packages/rules-engine/events.ts';
import {openStore} from '../src/store.ts';
import {startSession,sessionAct,sessionView} from '../src/session.ts';
import type {Config,WorldSeed} from '../src/contract.ts';

const low:RNG=min=>min;
const noRoll:RNG=()=>{throw new Error('No die is allowed before this decision');};
function ordered(...expected:[number,number][]){let cursor=0;const rng:RNG=(lo,hi)=>{const die=expected[cursor++];assert.ok(die,`Unexpected d${hi}`);assert.equal(lo,1);assert.equal(hi,die[0]);return die[1];};return {rng,done:()=>assert.equal(cursor,expected.length)};}
const config:Config={locale:'en-US',setting:'fantasy',heroName:'Smite rules proof',archetype:'STRIKER',classId:'paladin',speciesId:'dwarf',backgroundId:'sage',tone:'heroic',worldPrompt:'A city of crystal',lines:'',veils:'',strictDnd2024:true};
function fixture(type:CreatureType='Humanoid',side:'main'|'minion'='main',level=2):ClassGame{
 const roster=buildWorldRoster(config,'smite-rules-world');
 let g=initPilot(createGame({...config,worldRoster:roster},low)) as ClassGame;
 g.pilot!.sheet=buildCharacter({classId:'paladin',level,origin:{speciesId:'dwarf',backgroundId:'sage'}});
 g.hero.level=level;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.hp=g.hero.maxHp=1000;
 g=beginEncounter(g,'high',low) as ClassGame;g.enemy!.zone=0;
 g.enemy!.hp=g.enemy!.maxHp=1000;g.enemy!.ac=10;g.enemy!.bonus=-100;g.enemy!.damage=1;
 g.enemy!.actor=adversary('warden',level,0,{creatureType:side==='main'?type:'Humanoid',source:'proof:main-statblock'});
 g.enemy!.creatureType=g.enemy!.actor.creatureType;g.enemy!.source=g.enemy!.actor.source;
 if(side==='minion')g.enemy!.minion={name:{ru:'Обычная цель',en:'Ordinary target'},hp:1000,maxHp:1000,ac:10,bonus:-100,damage:1,stunned:0,actor:adversary('sentry',level,0,{creatureType:type,source:'proof:minion-statblock'}),creatureType:type,source:'proof:minion-statblock',adjacentToMain:true};
 g.combatTarget=side;g.equipped=[];g.modifiers={};ensureClassCombat(g);return g;
}
function strike(g:ClassGame,face=10):ClassGame{
 const rng:RNG=(min,max)=>max===20?face:min;
 return act(act(g,'attack',undefined,rng),'roll',undefined,low) as ClassGame;
}
const canSmite=(g:ClassGame)=>legalActions(g).some(a=>a.id==='class:paladin:divine-smite');
const hp=(g:ClassGame,side=g.combatTarget)=>side==='minion'?g.enemy!.minion!.hp:g.enemy!.hp;

for(const accept of [true,false])test(`sessionAct queues a fresh second d20 after ${accept?'using':'declining'} Smite on an undead critical`,()=>{
 let g=startSession(fixture('Undead','main',5));
 g.modifiers.extra={sourceId:'proof-extra',extraAttacks:1};
 const initial=ordered([20,20]);g=sessionAct(g,'attack',undefined,initial.rng);initial.done();
 assert.equal(g.pending!.secondAttack,undefined);assert.equal(g.pending!.damage,0);
 const first=ordered([8,1],[8,1]);g=sessionAct(g,'roll',undefined,first.rng);first.done();
 const response=accept?'class:paladin:divine-smite':'class:end-turn';
 assert.equal(g.classCombat!.smiteWindow!.critical,true);
 assert.ok(sessionView(g).actions.some(a=>a.id===response));
 const before=hp(g);
 const decision=ordered(...(accept?Array.from({length:6},()=>[8,1] as [number,number]):[]),[20,10]);
 g=sessionAct(g,response,undefined,decision.rng);decision.done();
 assert.equal(before-hp(g),accept?6:0);assert.equal(g.pending!.face,10);assert.equal(g.pending!.damage,0);
 assert.equal(g.pending!.secondAttack,undefined);assert.equal(g.classCombat!.smiteWindow,undefined);
 const second=ordered([8,1]);g=sessionAct(g,'roll',undefined,second.rng);second.done();
 assert.equal(before-hp(g),accept?9:3);
 assert.equal(g.enemy!.round,1);
 assert.equal((g as ClassGame).classCombat!.smiteWindow?.critical,accept?undefined:false);
 if(!accept){
  assert.equal(g.smiteAttackContinuation?.nextAttack,1);
  const afterSecondHit=hp(g);
  g=sessionAct(g,'class:end-turn',undefined,low);
  assert.equal(hp(g),afterSecondHit);
  assert.equal(g.enemy!.round,1);
 }
 assert.equal(g.smiteAttackContinuation,undefined);
 assert.ok(legalActions(g).some(a=>a.id==='class:end-turn'));
 g=sessionAct(g,'class:end-turn',undefined,low);assert.equal(g.enemy!.round,2);
});

for(const type of CREATURE_TYPES)for(const side of ['main','minion'] as const)test(`actual melee hit: ${type} ${side} gets precisely its typed Smite dice`,()=>{
 let g=fixture(type,side);assert.equal(canSmite(g),false);g=strike(g);
 assert.ok(canSmite(g));assert.equal(g.classCombat!.smiteWindow!.creature.creatureType,type);
 const before=hp(g,side),other=g.enemy!.hp,slots=[...g.pilot!.sheet.slots.standard];
 g=act(g,'class:paladin:divine-smite',undefined,low) as ClassGame;
 assert.equal(before-hp(g,side),type==='Fiend'||type==='Undead'?3:2);
 if(side==='minion')assert.equal(g.enemy!.hp,other);
 assert.equal(g.pilot!.sheet.resources['divine-smite-free'].remaining,0);assert.deepEqual(g.pilot!.sheet.slots.standard,slots);
 assert.equal(g.classCombat!.smiteWindow,undefined);assert.equal(g.smiteAttackContinuation,undefined);
});

for(const type of ['Humanoid','Fiend','Undead'] as const)test(`critical ${type}: all extra attack dice double without a flat modifier`,()=>{
 let g=strike(fixture(type),20);const before=hp(g);g=act(g,'class:paladin:divine-smite',undefined,low) as ClassGame;
 assert.equal(before-hp(g),type==='Humanoid'?4:6);
});

test('slot upcast spends the selected available slot once; free use bypasses an already-used slot turn',()=>{
 let g=fixture('Undead');g.pilot!.sheet.resources['divine-smite-free'].remaining=0;g.pilot!.sheet.slots.standard=[0,0,1];g=strike(g);
 const before=hp(g);g=act(g,'class:paladin:divine-smite',undefined,low) as ClassGame;
 assert.equal(before-hp(g),5);assert.deepEqual(g.pilot!.sheet.slots.standard,[0,0,0]);assert.equal(canSmite(g),false);
 const free=fixture('Fiend');free.pilot!.sheet.slotUsedThisTurn=true;assert.ok(canSmite(strike(free)));
 const spent=fixture('Fiend');spent.pilot!.sheet.resources['divine-smite-free'].remaining=0;spent.pilot!.sheet.slotUsedThisTurn=true;assert.equal(canSmite(strike(spent)),false);
});

test('miss, ranged weapon, dead target, used bonus, suppressed magic and Unarmed Strike admission use the real attack path',()=>{
 assert.equal(canSmite(strike(fixture(),1)),false);
 const ranged=fixture();ranged.pilot!.sheet.equipment={armor:null,shield:false,weapon:'longbow',hands:2};assert.equal(canSmite(strike(ranged)),false);
 const lethal=fixture();lethal.enemy!.hp=1;lethal.enemy!.minion={...fixture('Fiend','minion').enemy!.minion!};assert.equal(canSmite(strike(lethal)),false);
 const used=fixture();used.bonusUsed=true;assert.equal(canSmite(strike(used)),false);
 const blocked=fixture();blocked.flags.push('antimagic');assert.equal(canSmite(strike(blocked)),false);
 const unarmed=fixture('Undead');unarmed.pilot!.sheet.equipment={armor:null,shield:false,weapon:null,hands:1};assert.ok(canSmite(strike(unarmed)));
});

test('changed target, changed encounter, stale hit and target or actor death reject before payment',()=>{
 const hit=strike(fixture('Undead','minion'));
 const mutations:((g:ClassGame)=>void)[]=[g=>{g.combatTarget='main'},g=>{g.pilot!.combatSerial++},g=>{g.version+=2},g=>{g.enemy!.minion!.hp=0},g=>{g.hero.hp=0},g=>{g.phase='death'},g=>{g.enemy!.minion!.creatureType='Fiend'}];
 for(const mutate of mutations){const g=structuredClone(hit);mutate(g);const before=structuredClone(g);assert.equal(canSmite(g),false);assert.throws(()=>act(g,'class:paladin:divine-smite',undefined,low),/unavailable/);assert.deepEqual(g,before);}
});

test('Extra Attack pauses before its next d20; decline queues and separately resolves the next hit critical identity',()=>{
 let g=fixture('Fiend','main',5);g.modifiers['proof-extra']={sourceId:'proof-extra',extraAttacks:1};
 g=act(g,'attack',undefined,ordered([20,20]).rng) as ClassGame;assert.equal(g.pending!.secondAttack,undefined);
 g=act(g,'roll',undefined,low) as ClassGame;assert.equal(g.smiteAttackContinuation!.nextAttack,1);assert.equal(g.classCombat!.smiteWindow!.critical,true);
 const firstHp=hp(g);const next=ordered([20,10]);g=act(g,'class:end-turn',undefined,next.rng) as ClassGame;next.done();
 assert.equal(hp(g),firstHp);assert.equal(g.pending!.face,10);assert.equal(g.pending!.damage,0);
 const damage=ordered([8,1]);g=act(g,'roll',undefined,damage.rng) as ClassGame;damage.done();
 assert.equal(hp(g),firstHp-3);assert.ok(canSmite(g));assert.equal(g.classCombat!.smiteWindow!.critical,false);assert.equal(g.enemy!.round,1);
 const before=hp(g);g=act(g,'class:paladin:divine-smite',undefined,low) as ClassGame;assert.equal(before-hp(g),3);assert.equal(g.enemy!.round,1);
 g=act(g,'class:end-turn',undefined,low) as ClassGame;assert.equal(g.enemy!.round,2);
});

test('Smite on the first critical resolves before a later miss; remaining Attack action is spent once',()=>{
 let g=fixture('Undead','main',5);g.modifiers['proof-extra']={sourceId:'proof-extra',extraAttacks:1};
 g=act(g,'attack',undefined,ordered([20,20]).rng) as ClassGame;
 g=act(g,'roll',undefined,ordered([8,1],[8,1]).rng) as ClassGame;const before=hp(g);
 const decision=ordered([8,1],[8,1],[8,1],[8,1],[8,1],[8,1],[20,1]);g=act(g,'class:paladin:divine-smite',undefined,decision.rng) as ClassGame;decision.done();
 assert.equal(before-hp(g),6);assert.equal(g.pending!.face,1);assert.equal(g.pending!.damage,0);assert.equal(g.enemy!.round,1);
 g=act(g,'roll',undefined,noRoll) as ClassGame;assert.equal(before-hp(g),6);assert.equal(g.smiteAttackContinuation,undefined);
 g=act(g,'class:end-turn',undefined,low) as ClassGame;assert.equal(g.enemy!.round,2);
});

test('Cleave follow-up binds Smite to its own minion and preserves the main target',()=>{
 let g=fixture('Undead','minion');g.combatTarget='main';g.pilot!.sheet.equipment={armor:null,shield:false,weapon:'greataxe',hands:2};
 g=act(g,'attack',undefined,ordered([20,10]).rng) as ClassGame;assert.equal(g.pending!.followUp,undefined);
 g=act(g,'roll',undefined,ordered([12,1]).rng) as ClassGame;
 const next=ordered([20,10]);g=act(g,'class:end-turn',undefined,next.rng) as ClassGame;next.done();
 assert.equal(g.pending!.weaponSequence!.follow,'cleave');assert.equal(g.pending!.damage,0);
 const damage=ordered([12,1]);g=act(g,'roll',undefined,damage.rng) as ClassGame;damage.done();
 assert.equal(g.classCombat!.smiteWindow!.target,'minion');assert.equal(g.combatTarget,'minion');const main=g.enemy!.hp,before=g.enemy!.minion!.hp;
 g=act(g,'class:paladin:divine-smite',undefined,low) as ClassGame;assert.equal(before-g.enemy!.minion!.hp,3);assert.equal(g.enemy!.hp,main);
});

test('mechanical seed identities and roster source survive localized names across all 14 types',()=>{
 for(const type of CREATURE_TYPES){const seed:WorldSeed={nodes:{} as WorldSeed['nodes'],npc:{name:{ru:'НПС',en:'NPC'}},boss:{name:{ru:'Бес по имени',en:'Undead by name'}},front:{title:{ru:'Фронт',en:'Front'},goal:{ru:'Цель',en:'Goal'}},encounters:{main:{creatureType:type,source:`statblock:${type}`},boss:{creatureType:type,source:`statblock:boss/${type}`},minion:{creatureType:type,source:`statblock:minion/${type}`}}};
  const fresh=createGame({...config,worldRoster:buildWorldRoster(config,'seed-proof'),seed},low);fresh.hero.level=2;const base=initPilot(fresh);
  for(const mode of ['high','boss'] as const){const g=beginEncounter(base,mode,low);assert.equal(targetCreatureIdentity(g).creatureType,type);assert.equal(g.enemy!.actor!.creatureType,type);assert.ok(g.enemy!.source!.startsWith('statblock:'));assert.ok(g.enemy!.minion);assert.equal(targetCreatureIdentity(g,'minion').creatureType,type);assert.equal(g.enemy!.minion!.source,`statblock:minion/${type}`);}
 }
 const legacy=fixture();legacy.enemy!.actor=undefined;legacy.enemy!.creatureType=undefined;assert.equal(targetCreatureIdentity(legacy).creatureType,'Humanoid');
 assert.throws(()=>creatureIdentity({creatureType:'Invalid' as CreatureType,source:'source'}),/valid type/);assert.throws(()=>creatureIdentity({creatureType:'Undead',source:''}),/source/);
});

test('roster canonical identity, authored legacy identity and actor-only statblock retain their actual sources',()=>{
 const fresh=createGame({...config,worldRoster:buildWorldRoster(config,'roster-type-proof')},low);fresh.hero.level=2;const base=initPilot(fresh);
 const generated=beginEncounter(base,'high',low);assert.ok(generated.enemy!.minion);assert.deepEqual(targetCreatureIdentity(generated,'minion'),{creatureType:'Construct',source:'world-roster:roster-type-proof/monster:security_construct'});
 assert.deepEqual(targetCreatureIdentity(generated),{creatureType:'Humanoid',source:'aetherion:authored-adversary/warden'});
 const actorOnly=fixture('Undead');actorOnly.enemy!.creatureType=undefined;actorOnly.enemy!.source=undefined;actorOnly.enemy!.name={ru:'Необычное имя',en:'Not an undead name'};
 assert.deepEqual(targetCreatureIdentity(actorOnly),{creatureType:'Undead',source:'proof:main-statblock'});assert.ok(canSmite(strike(actorOnly)));
});

test('SQLite reopen retains exact hit and newly queued next d20; duplicate turn never pays twice',async()=>{
 mkdirSync('.local/alpha4/solo-smite-2024',{recursive:true});const directory=mkdtempSync('.local/alpha4/solo-smite-2024/save-'),file=`${directory}/proof.sqlite3`;
 let g=fixture('Undead','main',5);g.modifiers['proof-extra']={sourceId:'proof-extra',extraAttacks:1};g=strike(g,20);
 let store=openStore(file);store.close();const db=new Database(file);db.pragma('journal_mode = PERSIST');db.pragma('temp_store = MEMORY');
 const campaign_id=randomUUID(),player_id=randomUUID();db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES (?,?,?,?)').run(campaign_id,player_id,1,soloFixtureJson(campaign_id,g));db.close();
 store=openStore(file);
 const request={campaign_id,player_id,state_version:1,turn_id:randomUUID(),action:'class:paladin:divine-smite',type:'TURN'};
 try{const resumed=await store.handle({...request,type:'RESUME'});assert.ok(resumed.view.actions.some(a=>a.id==='class:paladin:divine-smite'));
  const first=await store.handle(request),duplicate=await store.handle(request);assert.equal(duplicate.result,'duplicate');assert.deepEqual(duplicate.view,first.view);
 }finally{store.close()}
 const saved=new Database(file,{readonly:true});try{const row=saved.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id) as {state:string};const restored=JSON.parse(row.state) as ClassGame;
  assert.equal(restored.pilot!.sheet.resources['divine-smite-free'].remaining,0);assert.equal(restored.smiteAttackContinuation,undefined);assert.equal(restored.enemy!.actor!.creatureType,'Undead');assert.equal(restored.enemy!.source,'proof:main-statblock');assert.equal(restored.enemy!.round,1);assert.deepEqual(legalActions(restored).map(a=>a.id),restored.hero.inspiration?['roll','reveal-roll']:['roll']);assert.equal(restored.pilot!.sheet.slotUsedThisTurn,false);
  assert.ok(restored.pending);assert.equal(restored.pending.damage,0);assert.equal(restored.pending.criticalDamage,0);assert.equal(restored.pending.secondAttack,undefined);
 }finally{saved.close()}
});

test('L1 explicitly prepared Divine Smite uses a slot; L1 without preparation cannot smite; L2 is always prepared',()=>{
 let prepared=fixture('Undead','main',1);ensureClassCombat(prepared).loadout.paladin=['divine-smite'];prepared=strike(prepared);assert.ok(canSmite(prepared));const before=hp(prepared),slots=prepared.pilot!.sheet.slots.standard[0];
 prepared=act(prepared,'class:paladin:divine-smite',undefined,low) as ClassGame;assert.equal(before-hp(prepared),3);assert.equal(prepared.pilot!.sheet.slots.standard[0],slots-1);assert.equal(prepared.pilot!.sheet.resources['divine-smite-free'],undefined);
 assert.equal(canSmite(strike(fixture('Undead','main',1))),false);
 const always=fixture('Undead');ensureClassCombat(always).loadout.paladin=[];assert.ok(canSmite(strike(always)));
});

test('Silence prevents verbal Divine Smite before the hit and before payment, including its free use',()=>{
 const silent=fixture('Fiend');silent.flags.push('silence');assert.equal(canSmite(strike(silent)),false);
 const hit=strike(fixture('Undead'));hit.flags.push('silence');const before=structuredClone(hit);assert.equal(canSmite(hit),false);assert.throws(()=>act(hit,'class:paladin:divine-smite',undefined,low),/unavailable/);assert.deepEqual(hit,before);
 const l1=fixture('Fiend','main',1);ensureClassCombat(l1).loadout.paladin=['divine-smite'];l1.flags.push('silence');assert.equal(canSmite(strike(l1)),false);
});

function remainingAttackFixture(){
 const g=fixture('Undead','minion',5);g.combatTarget='main';g.enemy!.hp=1;g.modifiers['proof-extra']={sourceId:'proof-extra',extraAttacks:1};return g;
}
const stableRoll:RNG=(min,max)=>max===20?10:min;

test('a lethal weapon hit defers the next attack d20 until an explicit minion decision and damage until its roll',()=>{
 const initial=ordered([20,10]);let g=act(remainingAttackFixture(),'attack',undefined,initial.rng) as ClassGame;initial.done();
 const formula=structuredClone(g.pending!.weaponSequence!),minionBefore=g.enemy!.minion!.hp;assert.equal(g.pending!.secondAttack,undefined);
 const damage=ordered([8,1]);g=act(g,'roll',undefined,damage.rng) as ClassGame;damage.done();
 assert.equal(g.enemy!.hp,0);assert.equal(g.enemy!.minion!.hp,minionBefore);assert.equal(g.smiteAttackContinuation!.nextAttack,1);assert.deepEqual(g.smiteAttackContinuation!.pending.weaponSequence,formula);
 assert.deepEqual(legalActions(g).map(a=>a.id).sort(),['smite-retarget:decline','smite-retarget:minion']);assert.equal(g.combatTarget,'main');
 g=JSON.parse(JSON.stringify(g)) as ClassGame;
 const next=ordered([20,10]);g=act(g,'smite-retarget:minion',undefined,next.rng) as ClassGame;next.done();
 assert.equal(g.enemy!.minion!.hp,minionBefore);assert.equal(g.pending!.face,10);assert.equal(g.pending!.damage,0);assert.equal(g.classCombat!.smiteWindow,undefined);
 const nextDamage=ordered([8,1]);g=act(g,'roll',undefined,nextDamage.rng) as ClassGame;nextDamage.done();
 assert.equal(g.enemy!.minion!.hp,minionBefore-1-Math.floor((g.hero.stats.str-10)/2));assert.equal(g.classCombat!.smiteWindow!.target,'minion');assert.equal(g.combatTarget,'minion');assert.equal(g.enemy!.round,1);
});

test('Smite killing main also offers the remaining attack; decline ends the Attack action without hidden transfer',()=>{
 let g=remainingAttackFixture();g.enemy!.hp=5;g=act(act(g,'attack',undefined,stableRoll),'roll',undefined,low) as ClassGame;assert.ok(canSmite(g));const before=g.enemy!.minion!.hp;
 g=act(g,'class:paladin:divine-smite',undefined,low) as ClassGame;assert.equal(g.enemy!.hp,0);assert.equal(g.enemy!.minion!.hp,before);assert.ok(legalActions(g).some(a=>a.id==='smite-retarget:minion'));assert.equal(g.enemy!.round,1);
 g=act(g,'smite-retarget:decline',undefined,low) as ClassGame;assert.equal(g.enemy!.minion!.hp,before);assert.equal(g.smiteAttackContinuation,undefined);assert.equal(g.enemy!.round,1);
 g=act(g,'class:end-turn',undefined,low) as ClassGame;assert.equal(g.enemy!.round,2);
});

test('a newly chosen target can change Advantage before its fresh d20 without replacing any committed die',()=>{
 let g=remainingAttackFixture();g.enemy!.minion!.prone=true;g=act(act(g,'attack',undefined,stableRoll),'roll',undefined,low) as ClassGame;
 const before=g.enemy!.minion!.hp;assert.equal(g.smiteAttackContinuation!.pending.secondAttack,undefined);
 assert.deepEqual(legalActions(g).map(a=>a.id).sort(),['smite-retarget:decline','smite-retarget:minion']);
 const next=ordered([20,4],[20,17]);g=act(g,'smite-retarget:minion',undefined,next.rng) as ClassGame;next.done();
 assert.deepEqual(g.pending!.rawFaces,[4,17]);assert.equal(g.pending!.face,17);assert.equal(g.pending!.advantage,1);assert.equal(g.enemy!.minion!.hp,before);
 const damage=ordered([8,1]);g=act(g,'roll',undefined,damage.rng) as ClassGame;damage.done();assert.equal(g.enemy!.minion!.hp,before-3);
});

test('an old serialized secondAttack retains its exact committed d20 and damage through Smite decline',()=>{
 let g=act(fixture('Undead','main',5),'attack',undefined,ordered([20,20]).rng) as ClassGame;
 // Old saves predate weaponSequence: retain their exact faces and packets.
 g.pending!.weaponSequence=undefined;g.pending!.damage=2;g.pending!.criticalDamage=4;
 g.pending!.secondAttack={face:10,rawFaces:[10],damage:7,criticalDamage:6,advantage:0};
 g=JSON.parse(JSON.stringify(g)) as ClassGame;
 g=act(g,'roll',undefined,noRoll) as ClassGame;assert.equal(g.enemy!.hp,992);assert.equal(g.classCombat!.smiteWindow!.critical,true);
 const committed=structuredClone(g.smiteAttackContinuation!.pending.secondAttack);
 g=JSON.parse(JSON.stringify(g)) as ClassGame;
 g=act(g,'class:end-turn',undefined,noRoll) as ClassGame;
 assert.equal(g.enemy!.hp,983);assert.equal(g.classCombat!.smiteWindow!.critical,false);
 assert.deepEqual(g.smiteAttackContinuation!.pending.secondAttack,committed);assert.equal(g.smiteAttackContinuation!.nextAttack,2);
 g=act(g,'class:end-turn',undefined,noRoll) as ClassGame;assert.equal(g.smiteAttackContinuation,undefined);assert.equal(g.enemy!.round,1);
});

test('target beyond confirmed weapon reach cannot silently receive the retained Extra Attack',()=>{
 let g=remainingAttackFixture();g.enemy!.minion!.adjacentToMain=false;g.enemy!.tacticalScene=undefined;
 g=act(act(g,'attack',undefined,stableRoll),'roll',undefined,low) as ClassGame;assert.deepEqual(legalActions(g).map(a=>a.id),['smite-retarget:decline']);assert.match(g.gm,/weapon reach or range/);assert.equal(g.smiteAttackContinuation!.nextAttack,1);
});
