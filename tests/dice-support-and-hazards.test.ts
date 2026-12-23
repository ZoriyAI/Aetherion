import test from 'node:test';
import assert from 'node:assert/strict';
import {act,beginEncounter,createBalanceEncounter,createBalanceHero,type RNG} from '../src/game.ts';
import {bindSupport,combatSupport} from '../src/solo-support.ts';
import {hydrateSoloGrid} from '../src/solo-grid.ts';
const low:RNG=a=>a;
function melee(){
 const g=createBalanceEncounter('VANGUARD',1,'low',low);
 g.config.strictDnd2024=true;g.tempHP=0;
 Object.assign(g.enemy!,{zone:0,hp:120,maxHp:120,round:1,stunned:1,ac:12});
 const ally=bindSupport(g,'npc:guard');
 hydrateSoloGrid(g);
 return {g,ally};
}
test('A real companion misses, hits or crits against AC. The seal and a stale summon cannot stack damage',()=>{
 for(const face of [1,10,20]){
  const {g}=melee();g.equipped.push('charm');g.buffs.summon=1;
  const rolls:number[]=[];
  const after=act(g,'guard',undefined,(_a,b)=>{rolls.push(b);return b===20?face:b});
  assert.deepEqual(rolls,[20,20,...Array(face===1?0:face===10?2:4).fill(6)]);
  assert.equal(after.enemy!.hp,120-(face===1?0:face===10?15:27));
  assert.match(after.chronicle.at(-2)!,face===1?/miss/:face===10?/2d6.*= 15/:/4d6.*= 27/);
 }
});
test('No companion strike from reserve, at 0 HP, before the first player turn or out of reach',()=>{
 for(const reason of ['dead','stable','roundZero','far'] as const){
  const {g,ally}=melee();g.equipped.push('charm');
  if(reason==='dead'){ally.hp=0;ally.dead=true}
  if(reason==='stable'){ally.hp=0;ally.stable=true}
  if(reason==='roundZero')g.enemy!.round=0;
  if(reason==='far')g.enemy!.zone=2;
  const after=act(g,'guard',undefined,()=>assert.fail('unexpected die for '+reason));
  assert.equal(after.enemy!.hp,120);
 }
});
test('A seal fills one open slot with a persistent cleric profile. The worn item rolls no independent attack',()=>{
 const g=createBalanceHero('VANGUARD',3,low);g.config.strictDnd2024=true;g.tempHP=0;
 g.equipped.push('charm');
 const fight=beginEncounter(g,'low',low);
 assert.equal(combatSupport(fight)?.role,'cleric');
 assert.equal(combatSupport(fight)?.strike?.sides,6);
 assert.equal(fight.supportAllies?.length,1);
 assert.equal(fight.enemy!.hp,fight.enemy!.maxHp);
});
test('An old companion with no weapon data uses the original level on reload',()=>{
 const {g,ally}=melee();ally.strike=undefined;g.hero.level=8;
 const state=act(JSON.parse(JSON.stringify(g)),'guard',undefined,low);
 assert.deepEqual(combatSupport(state)?.strike,{count:2,sides:6,flat:3,reach:5,bonus:5});
});
for(const action of ['sabotage'] as const){
 const sides=10;
 test(action+' only rolls damage after the triggering failure AND the failed DEX save',()=>{
  for(const level of [3,5])for(const scenario of ['success','avoid','hit','down']){
   const count=level===3?1:2;
   const g=createBalanceHero('VANGUARD',level,low);
   g.config.strictDnd2024=true;g.tempHP=0;g.node='forge';g.phase='explore';
   if(scenario==='down')g.hero.hp=1;
   const rolls:number[]=[];
   const p=act(g,action,undefined,(_a,b)=>{assert.equal(b,20);return scenario==='success'?20:1});
   const result=act(p,'roll',undefined,(_a,b)=>{rolls.push(b);return b===20&&scenario!=='avoid'?1:b});
   const hurt=scenario==='hit'||scenario==='down';
   assert.deepEqual(rolls,hurt?[20,...Array(count).fill(sides)]:scenario==='avoid'?[20]:[]);
   assert.equal(result.hero.hp,Math.max(0,g.hero.hp-(hurt?count*sides:0)));
   if(hurt)assert.deepEqual(result.lastRoll?.dice,[{sides:20,value:1},...Array(count).fill({sides,value:sides})]);
   if(scenario==='down'){assert.equal(result.phase,'death');assert.match(result.gm,/unconscious/)}
  }
 });
}
test('strict cache opening commits only its Dex save; reveal draws only damage on failure',()=>{
 for(const level of [3,5])for(const hurt of [false,true]){
  const g=createBalanceHero('VANGUARD',level,low);g.config.strictDnd2024=true;g.tempHP=0;g.node='harbor';g.phase='explore';
  const count=level===3?1:2,draws:number[]=[];
  const pending=act(g,'poi:harbor:cache',undefined,(_a,b)=>{assert.equal(b,20);return hurt?1:20;});
  assert.equal(pending.pending!.kind,'trap-save:harbor:cache');assert.equal(pending.pending!.damage,0);
  const result=act(pending,'roll',undefined,(_a,b)=>{draws.push(b);return b;});
  assert.deepEqual(draws,hurt?Array(count).fill(10):[]);
  assert.equal(result.hero.hp,g.hero.hp-(hurt?count*10:0));
  assert.equal(result.inventory.potion,g.inventory.potion);
  assert.deepEqual(result.lastRoll?.dice,hurt?Array(count).fill({sides:10,value:10}):[]);
 }
});
