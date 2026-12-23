import test from 'node:test';
import assert from 'node:assert/strict';
import { freshnessMultiplier,gearPowerMultiplier,effectiveXPBudget,monsterStats } from '../packages/rules-engine/index.ts';
import { act,createBalanceEncounter,legalActions,view,recommendBattleAction,beginEncounter } from '../src/game.ts';
import type { RNG } from '../src/game.ts';
import { runMatrix,seededRng,calibrateElite } from '../src/rules-simulation.ts';
const low:RNG=(a,_b)=>a;
const high:RNG=(_a,b)=>b;
const castHit:RNG=(a,b)=>b===20?19:b;
function safe(){const g=createBalanceEncounter('SUPPORT',5,'low',low);g.hero.hp=g.hero.maxHp=200;g.enemy!.hp=g.enemy!.maxHp=500;g.enemy!.damage=0;g.enemy!.arena=false;return g;}
test('v4 freshness, combat-only permanent gear, budget and exact monster equations',()=>{
 assert.deepEqual([0,1,2].map(n=>freshnessMultiplier(n,'high')),[1.35,1.15,1]);assert.deepEqual([0,1,2].map(n=>freshnessMultiplier(n,'boss')),[1.6,1.35,1.35]);assert.equal(freshnessMultiplier(0,'low'),1);
 const gear=[{rarity:'uncommon',permanent:true,combat:true},{rarity:'rare',permanent:true,combat:true},{rarity:'veryRare',permanent:false,combat:true},{rarity:'rare',permanent:true,combat:false}] as const;
 assert.equal(gearPowerMultiplier(gear),1.26);assert.equal(gearPowerMultiplier(Array(10).fill(gear[1])),1.65);assert.ok(Math.abs(effectiveXPBudget(5,1,'boss',0,gear)-2217.6)<1e-8);
 assert.deepEqual(monsterStats(4,'standard'),{ac:15,hp:90,attackBonus:6,saveDC:14,dpr:34});assert.deepEqual(monsterStats(4,'elite'),{ac:16,hp:112,attackBonus:7,saveDC:15,dpr:41});assert.deepEqual(monsterStats(4,'boss'),{ac:16,hp:140,attackBonus:7,saveDC:15,dpr:44});assert.throws(()=>effectiveXPBudget(1,0,'high',0,[]));
});
test('Vanguard bonus trance cannot deal guaranteed damage or stack a free shield',()=>{
 let g=createBalanceEncounter('VANGUARD',3,'low',low);const hp=g.enemy!.hp,round=g.enemy!.round,ac=g.hero.ac;g=act(g,'skill',undefined,high);assert.equal(g.enemy!.hp,hp);assert.equal(g.enemy!.round,round);assert.equal(g.hero.ac,ac);assert.equal(g.buffs.shield,0);assert.equal(g.role.rageRounds,10);assert.equal(g.bonusUsed,true);assert.throws(()=>act(g,'skill'));assert.ok(legalActions(g).some(a=>a.id==='attack'));
});
test('Rage resists physical strikes but does not resist a radiant nova',()=>{
 const base=createBalanceEncounter('VANGUARD',3,'boss',low);base.hero.hp=base.hero.maxHp=500;base.enemy!.damage=10;base.enemy!.legendary=0;base.enemy!.legendaryDamage=0;if(base.enemy!.minion)base.enemy!.minion.hp=0;base.tempHP=0;base.enemy!.phase=2;base.enemy!.intent='nova';const raging=structuredClone(base);raging.role.rageRounds=10;const a=act(base,'guard',undefined,high),b=act(raging,'guard',undefined,high);assert.equal(a.hero.hp,b.hero.hp);assert.ok(a.hero.hp<500);
});
test('Support Healing Word preserves action, spends a real slot and enforces one slot per turn',()=>{
 let g=safe();g.hero.hp=20;const slots=g.hero.resource,round=g.enemy!.round;g=act(g,'healing-word',undefined,high);assert.ok(g.hero.hp>20);assert.equal(g.hero.resource,slots-1);assert.equal(g.enemy!.round,round);assert.equal(g.bonusUsed,true);assert.equal(g.pending,undefined);assert.throws(()=>act(g,'guiding-bolt'));assert.throws(()=>act(g,'faith'));g=act(g,'attack',undefined,low);assert.equal(g.pending!.kind,'support:sacred');assert.ok(!legalActions(g).some(a=>a.id==='inspire'));g=act(g,'roll',undefined,low);assert.equal(g.role.slotUsed,false);
});
test('Cure Wounds is 2d8 per slot level plus WIS, not a critical heal/cleanse/AC buff',()=>{
 let g=safe();g.hero.hp=1;g.hero.conditions=['Poisoned'];const rng:RNG=(a,b)=>b===20?1:b;g=act(g,'skill',undefined,rng);assert.equal(g.hero.hp,1+16+3);assert.ok(g.hero.conditions.includes('Poisoned'));assert.equal(g.buffs.shield,0);assert.equal(g.pending,undefined);
});
test('Spiritual Weapon uses bonus attacks with attack rolls and replaces concentration',()=>{
 let g=safe();g=act(g,'faith',undefined,low);assert.equal(view(g).hero.ac,g.hero.ac+3+(g.equipped.includes('cloak')?2:0));g=act(g,'attack',undefined,low);g=act(g,'roll',undefined,low);g=act(g,'spiritual-weapon',undefined,high);assert.equal(g.role.concentration,'spiritual-weapon');const round=g.enemy!.round,hp=g.enemy!.hp;g=act(g,'roll',undefined,low);assert.equal(g.enemy!.round,round);assert.ok(g.enemy!.hp<hp);assert.equal(g.bonusUsed,true);assert.throws(()=>act(g,'spiritual-strike'));assert.equal(view(g).hero.ac,g.hero.ac+1+(g.equipped.includes('cloak')?2:0));
});
test('damage can break concentration; a short rest does not restore Support spell slots',()=>{
 let g=safe();g=act(g,'faith',undefined,low);const slots=g.hero.resource;g.enemy!.damage=10;let values=[20,20,1];g=act(g,'guard',undefined,(a,b)=>values.length?values.shift()!:a);assert.equal(g.role.concentration,null);g.enemy=undefined;g.phase='explore';g=act(g,'short-rest',undefined,low);assert.equal(g.hero.resource,slots);
});
test('martial fifth-level attacks and level-four ASI apply to real progression',()=>{
 for(const archetype of ['VANGUARD','STRIKER','MARKSMAN'] as const){const g=createBalanceEncounter(archetype,5,'low',low);const p=act(g,'attack',undefined,high).pending!;assert.ok(p.secondAttack);assert.equal(Math.max(...Object.values(g.hero.stats)),17);}
 const caster=createBalanceEncounter('SUPPORT',5,'low',low);
 caster.enemy!.maxHp=caster.enemy!.hp=200;
 for(const save of [low,high]){
  const pending=act(caster,'attack',undefined,(a,b)=>{assert.equal(b,20);return save(a,b)});
  assert.equal(pending.pending!.damage,0);
  assert.deepEqual(pending.pending!.supportFormula,{count:2,sides:8});
  const rolls:number[]=[];
  const result=act(pending,'roll',undefined,(a,b)=>{if(b===20)return a;rolls.push(b);return b});
  assert.deepEqual(rolls,save===low?[8,8]:[]);
  assert.equal(result.enemy!.hp,save===low?184:200);
 }
});
test('v4 boss gate truncates an entire multiattack action and advertises the next-turn nova',()=>{
 let g=createBalanceEncounter('STRIKER',5,'boss',low);g.enemy!.hp=Math.ceil(g.enemy!.maxHp/2)+1;g.enemy!.stunned=1;const hp=g.hero.hp;g=act(g,'attack',undefined,high);g=act(g,'roll',undefined,low);assert.equal(g.enemy!.hp,Math.ceil(g.enemy!.maxHp/2));assert.equal(g.enemy!.phase,2);assert.equal(g.enemy!.stunned,0);assert.equal(g.enemy!.zone,2);assert.equal(g.enemy!.intent,'nova');assert.equal(g.hero.hp,hp);assert.ok(view(g).enemy!.intent!.includes('NOVA'));
});
test('High support actor is present at level2+ and disruption does not permanently erase it',()=>{
 let g=createBalanceEncounter('CASTER',3,'high',low);assert.equal(g.enemy!.arena,true);assert.equal(g.enemy!.legendary,0);g.hero.hp=g.hero.maxHp=500;g.enemy!.damage=0;g=act(g,'suppress-arena',undefined,castHit);g=act(g,'roll',undefined,low);assert.equal(g.enemy!.arena,true);assert.ok(g.enemy!.minion!.hp>0);assert.ok(legalActions(g).some(a=>a.id==='target-minion'));const lvl1=createBalanceEncounter('CASTER',1,'high',low);assert.equal(lvl1.enemy!.arena,false);
});
test('Indomitable spends a limited charge and replaces stun with one-round AC/bonus cost',()=>{
 let g=createBalanceEncounter('CASTER',3,'boss',low);assert.equal(g.enemy!.resistance,1);g.enemy!.arena=false;g.enemy!.damage=0;g.enemy!.hp=g.enemy!.maxHp=500;const ac=g.enemy!.ac;g=act(g,'skill',undefined,castHit);g=act(g,'roll',undefined,low);assert.equal(g.enemy!.resistance,0);assert.equal(g.enemy!.stunned,0);assert.equal(g.enemy!.ac,ac-2);assert.equal(g.enemy!.controlPenalty,1);g=act(g,'guard',undefined,low);assert.equal(g.enemy!.ac,ac);
});
test('v9 uses the actual sheet at equal level and history, and replays identical sheets',()=>{
 const a=createBalanceEncounter('VANGUARD',3,'high',low),b=createBalanceEncounter('SUPPORT',3,'high',low);assert.notEqual(a.enemy!.maxHp,b.enemy!.maxHp);assert.deepEqual(a.enemy,createBalanceEncounter('VANGUARD',3,'high',low).enemy);assert.equal(a.enemy!.resistance,0);
});
test('fresh/day matrices reproduce exactly and carry resource/HP/entry-level evidence',()=>{
 const a=runMatrix(['SUPPORT'],[1,3,5],3,42),b=runMatrix(['SUPPORT'],[1,3,5],3,42);assert.deepEqual(a,b);assert.equal(a.length,30);assert.ok(a.some(r=>r.profile==='day'));for(const r of a){assert.ok(r.attempts<=r.requestedRuns);assert.ok(r.meanWinnerHP>=0&&r.meanWinnerHP<=1);assert.equal(r.withinTarget,r.winRate>=r.winTarget[0]&&r.winRate<=r.winTarget[1]&&r.timeouts===0);}const calibration=calibrateElite(['SUPPORT'],[1],2,23,1);assert.ok(calibration.history.length<=2);assert.ok(calibration.history.every(h=>h.step===0||h.step===1));
});
test('winning HP telemetry is captured before milestone healing and level-up rewards',()=>{
 let g=createBalanceEncounter('VANGUARD',1,'low',low);const hp=7,max=g.hero.maxHp;g.hero.hp=hp;g.enemy!.hp=1;g=act(g,'attack',undefined,high);g=act(g,'roll',undefined,low);assert.equal(g.lastBattle!.hp,hp);assert.equal(g.lastBattle!.maxHp,max);assert.ok(g.hero.level>g.lastBattle!.level);assert.ok(g.hero.hp>g.lastBattle!.hp);
});
