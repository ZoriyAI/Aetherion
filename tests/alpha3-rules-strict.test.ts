import test from 'node:test';
import assert from 'node:assert/strict';
import {act,beginEncounter,createGame,legalActions,view,elapseWorldMinutes,recommendBattleAction,type Game} from '../src/game.ts';
import {startSession,sessionAct,sessionView} from '../src/session.ts';
import {classToArchetype,type ClassId} from '../src/classes.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {applyDamage} from '../packages/rules-engine/damage.ts';
import {resolveObjectDamage2024} from '../engine/dnd2024_core_mechanics_v13.ts';
import type {Config} from '../src/contract.ts';
const low=(min:number)=>min, high=(_min:number,max:number)=>max;
const config:Config={locale:'en-US',setting:'fantasy',heroName:'Rules',archetype:'CASTER',tone:'heroic',worldPrompt:'Open frontier',lines:'',veils:'',strictDnd2024:true};
const ids=(g:Game)=>legalActions(g).map(a=>a.id);
function classGame(id:ClassId){const c:Config={...config,classId:id,archetype:classToArchetype(id),speciesId:'dwarf',backgroundId:'sage'};return startSession(createGame({...c,worldRoster:buildWorldRoster(c,'alpha3-rules')},low));}
function combat(g=createGame(config,low)){const next=beginEncounter(g,'low',low);next.enemy!.zone=0;next.enemy!.bonus=-100;next.enemy!.damage=0;next.enemy!.damageDice={count:1,sides:4,flat:0};next.enemy!.legendaryDamage=0;next.enemy!.arena=false;return next;}
test('strict ward is absent in createGame and after actual Session character initialization; missing flag preserves legacy',()=>{
 const raw=createGame(config,low),legacy=createGame({...config,strictDnd2024:undefined},low);assert.equal(raw.tempHP,0);assert.equal(legacy.tempHP,8);assert.equal(view(legacy).hero.ac-view(raw).hero.ac,1);
 const g=classGame('bard');assert.equal(g.tempHP,0);assert.equal(sessionView(g).hero.ac,g.hero.ac);
});
test('strict potion cap removed but inventory, Bonus Action, and consciousness admission remain',()=>{
 let g=combat();g.inventory.potion=5;g.potionsUsed=7;g.hero.hp=1;assert.ok(ids(g).includes('potion'));assert.ok(!ids(g).includes('combat-influence'));assert.throws(()=>act(g,'combat-influence',undefined,low),/unavailable/i);
 g=act(g,'potion',undefined,low);assert.equal(g.inventory.potion,4);assert.equal(g.hero.hp,5);assert.ok(!ids(g).includes('potion'));assert.throws(()=>act(g,'potion',undefined,low),/unavailable/i);
 const legacy=combat(createGame({...config,strictDnd2024:false},low));legacy.potionsUsed=2;assert.ok(!ids(legacy).includes('potion'));assert.ok(ids(legacy).includes('combat-influence'));
});
test('strict short rests are unlimited and available with no Hit Point Dice; recovery spending is a player choice',()=>{
 let g=createGame(config,low);g.shortRests=5;g.hero.hp=1;g.tempHP=3;g.hero.hitDice=2;g.clock=2;
 g=act(g,'short-rest',undefined,high);assert.equal(g.minutes,540);assert.equal(g.hero.hp,1);assert.equal(g.hero.hitDice,2);assert.equal(g.tempHP,3);assert.equal(g.clock,2);assert.ok(!g.enemy);assert.ok(ids(g).includes('rest:hit-die'));
 g=act(g,'rest:hit-die',undefined,low);assert.equal(g.hero.hitDice,1);assert.ok(g.hero.hp>=1);assert.equal(g.minutes,540);
 g.hero.hitDice=0;assert.ok(ids(g).includes('short-rest'));g=act(g,'short-rest',undefined,high);assert.equal(g.hero.hitDice,0);assert.equal(g.minutes,600);
});
test('long rest uses exact RAW 8h completion plus16h wait; no supply fee, patrol, clock or extra exhaustion',()=>{
 let g=createGame(config,low);g.hero.supplies=0;g.hero.hp=1;g.hero.hitDice=0;g.hero.exhaustion=3;g.clock=4;g.tempHP=8;
 g=act(g,'long-rest',undefined,low);assert.equal(g.minutes,960);assert.equal(g.lastLongRestEndedAt,960);assert.equal(g.hero.hp,g.hero.maxHp);assert.equal(g.hero.hitDice,g.hero.level);assert.equal(g.hero.exhaustion,2);assert.equal(g.tempHP,0);assert.equal(g.clock,4);assert.equal(g.hero.supplies,0);assert.ok(!g.enemy);assert.ok(!ids(g).includes('long-rest'));
 elapseWorldMinutes(g,959);assert.ok(!ids(g).includes('long-rest'));assert.throws(()=>act(g,'long-rest',undefined,low),/unavailable/i);elapseWorldMinutes(g,1);assert.ok(ids(g).includes('long-rest'));
 g=act(g,'long-rest',undefined,low);assert.equal(g.lastLongRestEndedAt,2400);
});
test('strict rest API recovers actual standard/pact pools through the character reducer',()=>{
 let g=classGame('warlock');g.pilot!.sheet.slots.pact.remaining=0;g.hero.hitDice=0;g= sessionAct(g,'short-rest',undefined,low);assert.equal(g.pilot!.sheet.slots.pact.remaining,g.pilot!.sheet.slots.pact.max);
 let bard=classGame('bard');bard.pilot!.sheet.slots.standard[0]=0;bard=sessionAct(bard,'short-rest',undefined,low);assert.equal(bard.pilot!.sheet.slots.standard[0],0);bard=sessionAct(bard,'long-rest',undefined,low);assert.equal(bard.pilot!.sheet.slots.standard[0],bard.pilot!.sheet.slots.standardMax[0]);
});
test('RAW massive damage applies honestly to solo level1; temporary HP and exact overflow boundary are respected',()=>{
 const target={hp:4,maxHp:8,tempHP:0,level:1,partySize:1};
 assert.equal(applyDamage({strictDnd2024:true,target,components:[{type:'fire',amount:12}]}).instantDeath,true);
 assert.equal(applyDamage({strictDnd2024:true,target,components:[{type:'fire',amount:11}]}).instantDeath,false);
 assert.equal(applyDamage({target,components:[{type:'fire',amount:12}]}).instantDeath,false);
 assert.equal(applyDamage({strictDnd2024:true,target:{...target,tempHP:1},components:[{type:'fire',amount:12}]}).instantDeath,false);
});
test('live solo level1 massive damage ends in death without offering death saves',()=>{
 let g=combat();g.hero.hp=1;g.hero.maxHp=5;g.hero.ac=0;g.enemy!.bonus=100;g.enemy!.damage=100;g.enemy!.damageDice={count:3,sides:12,flat:0};
 g=act(g,'guard',undefined,high);assert.equal(g.hero.hp,0);assert.equal(g.death.failure,3);assert.equal(g.phase,'epilogue');assert.ok(!ids(g).includes('death-save'));
});
test('strict victory preserves ongoing conditions, expires only known durations, and grants no author potions',()=>{
 let g=combat();g.hero.conditions=['Poisoned','Blinded'];g.conditionDurations=[{condition:'Poisoned',expiresAtMinute:g.minutes+60},{condition:'Blinded',expiresAtMinute:g.minutes}];g.enemy!.hp=1;g.inventory.potion=0;
 g=act(g,'attack',undefined,high);g=act(g,'roll',undefined,high);assert.ok(!g.enemy);assert.ok(g.hero.conditions.includes('Poisoned'));assert.ok(!g.hero.conditions.includes('Blinded'));assert.equal(g.inventory.potion,0);elapseWorldMinutes(g,60);assert.ok(!g.hero.conditions.includes('Poisoned'));
});
test('concentration uses final damage including temporary HP absorption and caps the DC at30',()=>{
 const target={hp:100,maxHp:100,tempHP:90,level:1,partySize:1,concentrating:true};
 const r=applyDamage({strictDnd2024:true,target,components:[{type:'fire',amount:80}],concentrationSaveTotal:29});assert.equal(r.target.hp,100);assert.equal(r.concentration.dc,30);assert.equal(r.concentration.maintained,false);
 assert.equal(applyDamage({strictDnd2024:true,target,components:[]}).concentration.dc,null);
});
test('object fire/poison/psychic case handling preserves raw threshold before vulnerability',()=>{
 for(const damageType of ['fire','Fire','FIRE'])assert.equal(resolveObjectDamage2024({material:'Cloth',size:'Medium',resilient:false,damageType:damageType as any,rawDamage:10,damageThreshold:10}).finalDamage,20);
 assert.equal(resolveObjectDamage2024({material:'Cloth',size:'Medium',resilient:false,damageType:'fire' as any,rawDamage:8,damageThreshold:10}).finalDamage,0);
 for(const damageType of ['POISON','psychic'])assert.equal(resolveObjectDamage2024({material:'Cloth',size:'Medium',resilient:false,damageType:damageType as any,rawDamage:100,damageThreshold:0}).finalDamage,0);
});
test('bard live API uses actual d6 and prefers weapon over a blind default Mockery recommendation',()=>{
 let g=combat(classGame('bard'));g.hero.hp=g.hero.maxHp;const advice=recommendBattleAction(g);assert.ok(advice);assert.notEqual(advice.id,'class:spell:bard:vicious-mockery');
 g=sessionAct(g,'class:spell:bard:vicious-mockery',undefined,(min,max)=>max===20?min:max);assert.equal(g.pending!.damage,6);g=sessionAct(g,'roll',undefined,low);assert.equal(g.enemy!.sapped,true);assert.equal(g.enemy!.round,1);
 g=sessionAct(g,'class:end-turn',undefined,low);assert.equal(g.enemy!.round,2);
});

test('live concentration save sees temp HP absorption; character sync preserves legitimate temp HP above the legacy ward cap',()=>{
 let g=combat(classGame('ranger'));g.hero.hp=g.hero.maxHp;g.tempHP=30;
 g=sessionAct(g,'class:ranger:hunters-mark',undefined,low);assert.equal(g.tempHP,30);assert.equal(sessionView(g).rules!.concentration,true);
 g.enemy!.damage=1;g.enemy!.bonus=100;let calls=0;g=sessionAct(g,'guard',undefined,(min,max)=>max===20&&calls++<2?20:min);
 if(g.shieldWindow)g=sessionAct(g,'reaction:take-hit',undefined,low);
 assert.equal(g.hero.hp,g.hero.maxHp);assert.ok(g.tempHP<30);assert.equal(sessionView(g).rules!.concentration,false);
});
test('strict waiting cannot cure indefinite Paralyzed and raw elapsed time is independent from author front timers',()=>{
 let g=combat();g.hero.conditions=['Paralyzed'];g=act(g,'recover',undefined,low);assert.ok(g.hero.conditions.includes('Paralyzed'));
 const clocks=g.fronts.map(f=>f.clock);elapseWorldMinutes(g,1000);assert.deepEqual(g.fronts.map(f=>f.clock),clocks);
});

test('strict three death-save successes stay Stable unconscious at0HP with reset counters and unchanged scene',()=>{
 let g=combat();g.phase='death';g.hero.hp=0;g.hero.conditions=['Unconscious'];g.death={success:2,failure:1};const location=g.node,minutes=g.minutes;
 g=act(g,'death-save',undefined,(min,max)=>max===20?10:min);g=act(g,'roll',undefined,low);
 assert.equal(g.hero.hp,0);assert.equal(g.stable,true);assert.deepEqual(g.death,{success:0,failure:0});assert.equal(g.node,location);assert.equal(g.minutes,minutes);assert.ok(g.enemy);assert.ok(g.hero.conditions.includes('Unconscious'));assert.ok(!ids(g).includes('death-save'));assert.ok(!ids(g).includes('potion'));assert.ok(ids(g).includes('restart'));assert.match(g.gm,/encounter is not won/);
});
test('strict natural recovery outside an active encounter rolls1d4hours and never teleports or spends potions',()=>{
 let g=createGame(config,low);g.phase='death';g.hero.hp=0;g.hero.conditions=['Unconscious'];g.death={success:2,failure:0};const location=g.node,minutes=g.minutes,potions=g.inventory.potion;
 g=act(g,'death-save',undefined,(min,max)=>max===20?10:min);g=act(g,'roll',undefined,high);assert.equal(g.hero.hp,0);assert.equal(g.recoveryDueAtMinute,minutes+240);
 g=act(g,'stable-recovery',undefined,low);assert.equal(g.hero.hp,1);assert.equal(g.minutes,minutes+240);assert.equal(g.node,location);assert.equal(g.inventory.potion,potions);assert.equal(g.stable,false);assert.ok(!g.hero.conditions.includes('Unconscious'));
});

test('multiple instances of one condition retain the condition until the last timed instance ends',()=>{
 const g=createGame(config,low);g.hero.conditions=['Poisoned'];g.conditionDurations=[{condition:'Poisoned',expiresAtMinute:g.minutes+1},{condition:'Poisoned',expiresAtMinute:g.minutes+2}];elapseWorldMinutes(g,1);assert.ok(g.hero.conditions.includes('Poisoned'));elapseWorldMinutes(g,1);assert.ok(!g.hero.conditions.includes('Poisoned'));
});
