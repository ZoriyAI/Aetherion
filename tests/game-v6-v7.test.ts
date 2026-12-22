import test from 'node:test';
import assert from 'node:assert/strict';
import { levelAnchoredThreat,soloWard,WEAPON_MASTERIES,resolveWeaponMastery } from '../packages/rules-engine/index.ts';
import { createGame,createBalanceEncounter,act,view,applyHeroModifiers,artifactStrike,elapseWorldMinutes,legalActions } from '../src/game.ts';
import type { Config } from '../src/contract.ts';
import type { RNG } from '../src/game.ts';
const low:RNG=(a,_b)=>a,high:RNG=(_a,b)=>b;
const config:Config={locale:'en-US',setting:'fantasy',heroName:'Rule proof',archetype:'VANGUARD',tone:'heroic',worldPrompt:'',lines:'',veils:''};
test('v6 level-anchored budget uses authoritative section5 coefficients without XP/CR multiplication',()=>{
 const p=[{uncommonCount:1,rareCount:1,wandItems:1,auraItems:1}];const t=levelAnchoredThreat(5,'boss',0,p);assert.equal(t.gearMult,1.3);assert.equal(t.heroRefDpr,26*1.3);assert.equal(t.heroRefHp,(10.5+6.35*5)*1.075);assert.equal(t.totalHP,Math.floor(3.35*26*1.3*1.12));assert.ok(Math.abs(t.mainDPR+t.legendaryDPR+t.minionDPR-t.totalDPR)<1e-12);assert.ok(Math.abs(t.mainDPR/t.totalDPR-.62)<1e-12);assert.ok(Math.abs(t.legendaryDPR/t.totalDPR-.18)<1e-12);assert.ok(Math.abs(t.minionDPR/t.totalDPR-.20)<1e-12);assert.equal(levelAnchoredThreat(8,'high',2,[{uncommonCount:0,rareCount:0,wandItems:0,auraItems:0}]).heroRefDpr,6.5+2.1*8+2.5);
});
test('Solo Ward and rest rules are actual actor state, not simulation-only safety',()=>{
 assert.deepEqual(soloWard(5,6),{tempHP:20,acBonus:1});assert.deepEqual(soloWard(5,12),{tempHP:7,acBonus:0});assert.deepEqual(soloWard(5,6,4),{tempHP:0,acBonus:0});const g=createGame({...config,archetype:'CASTER'});assert.equal(g.tempHP,8);assert.equal(view(g).hero.ac,g.hero.ac+1);assert.equal(g.inventory.potion,2);
});
test('minion and legendary packet budgets add to one encounter total and require eliminating both actors',()=>{
 let g=createBalanceEncounter('VANGUARD',3,'boss',low);assert.ok(g.enemy!.minion);assert.ok(Math.abs(g.enemy!.damage+g.enemy!.legendaryDamage+g.enemy!.minion!.damage-g.enemy!.totalDPR)<1e-12);g=artifactStrike(g,{damage:10000,type:'force'},low);assert.equal(g.enemy!.phase,2);g=artifactStrike(g,{damage:10000,type:'force'},low);assert.equal(g.enemy!.hp,0);assert.ok(g.enemy!.minion!.hp>0);assert.equal(g.phase,'combat');assert.equal(g.combatTarget,'minion');g=artifactStrike(g,{damage:10000,type:'force'},low);assert.equal(g.phase,'epilogue');assert.ok(g.flags.includes('boss'));
});
test('modifier source replacement is reversible/idempotent and cannot heal or refill charges',()=>{
 const original=createGame(config);original.hero.hp=5;original.hero.resource=0;original.inventory.potion=0;let g=applyHeroModifiers(original,{sourceId:'class',hpBonus:8,acBonus:2,attackBonus:1,damageBonus:1,hitDie:10});assert.equal(g.hero.maxHp,original.hero.maxHp+8);assert.equal(g.hero.hp,5);assert.equal(g.hero.resource,0);g=applyHeroModifiers(g,{sourceId:'class',hpBonus:8,acBonus:2,attackBonus:1,damageBonus:1,hitDie:10});assert.equal(g.hero.maxHp,original.hero.maxHp+8);g=applyHeroModifiers(g,{sourceId:'class',hpBonus:0,acBonus:0});assert.equal(g.hero.maxHp,original.hero.maxHp);assert.equal(g.hero.hp,5);assert.equal(g.inventory.potion,0);assert.equal(original.modifiers.class,undefined);assert.throws(()=>applyHeroModifiers(g,{sourceId:'bad',hpBonus:-1000}));
});
test('modifier attacks do not become free bonuses on unrelated ability checks',()=>{
 let g=applyHeroModifiers(createGame(config),{sourceId:'aim',attackBonus:10});g=act(g,'search',undefined,low);const baseline=act(createGame(config),'search',undefined,low);assert.equal(g.pending!.bonus,baseline.pending!.bonus);
});
test('raw advantage pairs survive serialization/reconnect; inspiration must replace only the chosen die',()=>{
 let g=createBalanceEncounter('STRIKER',3,'low',low);g.buffs.light=true;let values=[3,17];const sequence:RNG=(a,b)=>b===20?(values.shift()??a):a;g=act(g,'attack',undefined,sequence);assert.deepEqual(g.pending!.rawFaces,[3,17]);assert.equal(g.pending!.face,17);const restored=JSON.parse(JSON.stringify(g));const preview=act(restored,'reveal-roll',undefined,sequence);
 assert.deepEqual(view(preview).lastRoll!.rawFaces,[3,17]);values=[4];
 const first=act(preview,'inspiration-reroll',undefined,sequence);
 assert.deepEqual(first.lastRoll!.rawFaces,[4,17]);assert.equal(first.lastRoll!.face,17);
 values=[2];const revealed=act(JSON.parse(JSON.stringify(preview)),'inspiration-reroll:2',undefined,sequence);
 assert.deepEqual(revealed.lastRoll!.rawFaces,[3,2]);assert.equal(revealed.lastRoll!.face,3);assert.equal(revealed.hero.inspiration,false);
 assert.ok(!Object.hasOwn(view(g).pendingRoll!,'rawFaces'));assert.deepEqual(g.pending!.rawFaces,[3,17]);
});
test('belt cap limits two real potions per combat and uses 2d4+2 healing',()=>{
 let g=createBalanceEncounter('VANGUARD',3,'low',low);g.hero.hp=1;g.inventory.potion=5;const before=g.hero.hp;g=act(g,'potion',undefined,high);assert.equal(g.hero.hp-before,10);g=act(g,'guard',undefined,low);g=act(g,'potion',undefined,low);g=act(g,'guard',undefined,low);assert.equal(g.potionsUsed,2);assert.equal(g.inventory.potion,3);assert.ok(!legalActions(g).some(a=>a.id==='potion'));assert.throws(()=>act(g,'potion'));
});
test('two short rests per long rest refresh Ward without stacking or free unlimited rest',()=>{
 let g=createBalanceEncounter('VANGUARD',3,'low',low);g=artifactStrike(g,{damage:1000,type:'physical'},low);g=act(g,'travel:market',undefined,low);g.tempHP=0;g=act(g,'short-rest',undefined,low);const ward=g.tempHP;g=act(g,'short-rest',undefined,low);assert.equal(g.tempHP,ward);assert.equal(g.shortRests,2);assert.ok(!legalActions(g).some(a=>a.id==='short-rest'));g=act(g,'long-rest',undefined,low);assert.equal(g.shortRests,0);
});
test('external artifact action and world-time adapters preserve transaction ownership',()=>{
 const g=createBalanceEncounter('STRIKER',3,'low',low);const next=artifactStrike(g,{damage:1,type:'force'},low);assert.equal(next.version,g.version+1);assert.ok(next.enemy!.round>g.enemy!.round);assert.equal(g.enemy!.hp,next.enemy!.hp+1);const time=next.minutes,version=next.version;elapseWorldMinutes(next,10);assert.equal(next.minutes,time+10);assert.equal(next.version,version);assert.throws(()=>elapseWorldMinutes(next,-1));assert.throws(()=>artifactStrike(act(g,'attack',undefined,low),{damage:1,type:'force'},low));
});
for(const mastery of WEAPON_MASTERIES)test('weapon mastery rule '+mastery,()=>{
 const result=resolveWeaponMastery({mastery,hit:mastery!=='graze',damage:8,abilityModifier:3,proficiency:2,targetConSave:10,secondTargetAdjacent:true});switch(mastery){case 'cleave':assert.equal(result.extraAttack,'cleave');assert.equal(resolveWeaponMastery({mastery,hit:true,damage:8,abilityModifier:3,proficiency:2,secondTargetAdjacent:true,extraAttackUsed:true}).extraAttack,null);break;case 'graze':assert.equal(result.grazeDamage,3);break;case 'nick':assert.equal(result.extraAttack,'nick');break;case 'push':assert.equal(result.pushFeet,10);break;case 'sap':assert.equal(result.sap,true);break;case 'slow':assert.equal(result.slowFeet,10);break;case 'topple':assert.equal(result.toppleDC,13);assert.equal(result.prone,true);break;case 'vex':assert.equal(result.vex,true);break;}
});
test('Nick/Cleave follow-up dice are committed in the real Attack action without using bonus action',()=>{
 let g=applyHeroModifiers(createBalanceEncounter('STRIKER',1,'low',low),{sourceId:'weapon',weaponMastery:'nick'});g.enemy!.hp=g.enemy!.maxHp=100;g=act(g,'attack',undefined,high);assert.equal(g.pending!.followUp!.kind,'nick');assert.ok(g.pending!.followUp!.rawFaces.length);g=act(g,'roll',undefined,low);assert.ok(g.enemy!.hp<100);assert.equal(g.bonusUsed,false);
 let c=applyHeroModifiers(createBalanceEncounter('STRIKER',3,'high',low),{sourceId:'weapon',weaponMastery:'cleave'});c.enemy!.hp=c.enemy!.maxHp=500;const minionHP=c.enemy!.minion!.hp;c=act(c,'attack',undefined,high);assert.equal(c.pending!.followUp!.kind,'cleave');c=act(c,'roll',undefined,low);assert.ok(c.enemy!.minion!.hp<minionHP);
});
test('native Graze applies only ability modifier on a miss and Sap/Slow are real target state',()=>{
 let g=createBalanceEncounter('STRIKER',1,'low',low);g.enemy!.hp=g.enemy!.maxHp=100;g=act(g,'attack',undefined,low);g=act(g,'roll',undefined,low);assert.equal(g.enemy!.hp,98);
 let s=applyHeroModifiers(createBalanceEncounter('STRIKER',3,'low',low),{sourceId:'weapon',weaponMastery:'slow'});s.enemy!.hp=s.enemy!.maxHp=100;s=act(s,'attack',undefined,high);s=act(s,'roll',undefined,low);assert.equal(s.enemy!.slowed,10);
});
for(const archetype of ['VANGUARD','STRIKER','MARKSMAN'] as const)test('actual chassis owns earned Extra Attack for '+archetype,()=>{
 const native=createBalanceEncounter(archetype,5,'low',low);assert.ok(act(native,'attack',undefined,high).pending!.secondAttack);
 const actual=applyHeroModifiers(native,{sourceId:'pilot-chassis',extraAttacks:0});assert.equal(act(actual,'attack',undefined,high).pending!.secondAttack,undefined);
 const earned=applyHeroModifiers(actual,{sourceId:'pilot-chassis',extraAttacks:1});assert.ok(act(earned,'attack',undefined,high).pending!.secondAttack);
});
