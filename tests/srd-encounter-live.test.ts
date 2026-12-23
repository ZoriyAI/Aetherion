import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCombatant,rollCombatInitiative} from '../packages/rules-engine/combat.ts';
import {createBenchmarkParty,runPartyTrial} from '../scripts/party-benchmark.ts';
import {seededRng} from '../scripts/live-balance.ts';
import {matchCombatAction} from '../src/table-combat-intent.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts';
import {buildSrdEncounter,srdFighter,verifySrdEncounter} from '../src/party-encounter.ts';
import {bloodiedFrenzy} from '../src/party-monsters.ts';
import {partySpellSave} from '../src/party-spell-effects.ts';
import {approachStep,hydratePartyGrid} from '../src/party-grid.ts';

function scene(){
 const rng=seededRng(101),heroes=createBenchmarkParty('classic',3,rng);
 const plan=buildSrdEncounter(heroes,'moderate');
 const combat=beginPartyCombat(heroes,rng,{srdEncounter:plan});
 return {heroes,plan,combat,id:plan.foes[0].id};
}

test('one Initiative roll per group, separate turns, individual surprise and printed bonus',()=>{
 const {plan,combat}=scene();
 assert.deepEqual(plan.foes.map(f=>f.key),['berserker','berserker']);
 const [first,second]=plan.foes.map(srdFighter);
 const turns=combat.state.initiative.filter(i=>i.actorId.startsWith('npc-srd-'));
 assert.equal(turns.length,2);assert.notEqual(turns[0].actorId,turns[1].actorId);
 assert.equal(turns[0].face,turns[1].face);
 const captain=makeCombatant({...first,id:'captain',initiativeGroup:'srd:guard-captain',dexterity:14,initiativeBonus:4});
 const surprised=makeCombatant({...first,id:'late',surprised:true});
 const rolls=[11,6,18,2];
 const entries=rollCombatInitiative([first,second,captain,surprised],()=>rolls.shift()!);
 assert.deepEqual(entries.map(v=>[v.face,v.total]),[[11,12],[11,12],[6,10],[2,3]]);
 assert.equal(rolls.length,0);
 assert.throws(()=>makeCombatant({...first,side:'party'}),/individually/);
 assert.throws(()=>makeCombatant({...captain,alertLevel:4}),/already includes/);
});

test('party encounter uses actual levels and rejects substituted XP, group or attack dice',()=>{
 const {heroes,plan,combat,id}=scene();
 assert.equal(plan.budget,900);assert.equal(plan.totalXp,900);
 const mixed={...heroes,'seat-1':createBenchmarkParty('classic',1,seededRng(27))['seat-1']};
 const mixedPlan=buildSrdEncounter(mixed,'moderate');
 assert.equal(mixedPlan.budget,750);
 assert.ok(mixedPlan.totalXp<=750);
 assert.throws(()=>beginPartyCombat(mixed,seededRng(4),{srdEncounter:plan}),/server roster/);
 assert.throws(()=>buildSrdEncounter({},'high'),/party/);
 const badPlan=structuredClone(plan);badPlan.foes[0].xp++;
 assert.throws(()=>beginPartyCombat(heroes,seededRng(4),{srdEncounter:badPlan}),/server roster/);
 const copy=structuredClone(combat);
 copy.state.actors[id].initiativeGroup='other';
 assert.throws(()=>verifySrdEncounter(copy,heroes),/profile drift/);
 combat.monsters![id].block.actions[0].effect.sides++;
 assert.throws(()=>verifySrdEncounter(combat,heroes),/profile drift/);
});

test('Berserker Bloodied Frenzy follows current HP on saves including cancellation and recovery',()=>{
 const {combat:c,id}=scene(),enemy=c.state.actors[id];
 assert.equal(enemy.maxHp,67);
 for(const [hp,restrained,expected] of [[34,false,1],[33,false,2],[33,true,1],[34,false,1]] as const){
  enemy.hp=hp;enemy.conditions=restrained?['Restrained']:[];
  assert.equal(bloodiedFrenzy(c,id),hp===33);
  let consumed=0;
  const result=partySpellSave(c,id,'dex',14,()=>++consumed===1?4:19);
  assert.equal(consumed,expected);assert.equal(result.success,expected===2);
 }
});

test('patrol steps toward a different row, routes around an occupant and does not move before reactions',()=>{
 const {combat:c,id}=scene(),target=c.players[0],blocker=c.players[1];
 const board=hydratePartyGrid(c);
 Object.assign(board.tokens[id],{x:20,y:0});
 Object.assign(board.tokens[target],{x:20,y:15});
 Object.assign(board.tokens[blocker],{x:20,y:5});
 hydratePartyGrid(c);
 const before=structuredClone(c.tacticalScene);
 assert.equal(approachStep(c,id,target,0),undefined);
 const next=approachStep(c,id,target,2);
 assert.ok(next);assert.equal(next.y,5);assert.equal(Math.abs(next.x-20),5);
 assert.deepEqual(c.tacticalScene,before);
});

test('L6 seed 2768073937 no longer stalls with enemies in separate rows',()=>{
 const trial=runPartyTrial('classic',6,2768073937,600,{requireDmg:true});
 assert.ok(['won','lost','stabilized_party_defeat_0hp'].includes(trial.status),trial.reason??trial.status);
 assert.ok(trial.steps<600);
});

test('spoken ordinals use visible names, never list order or the only target in reach',()=>{
 for(const locale of ['ru','en']){
  const ru=locale==='ru',targets=[
   {id:'npc-srd-1',side:'enemy',name:ru?'Берсерк 2':'Berserker 2'},
   {id:'npc-srd-2',side:'enemy',name:ru?'Берсерк 1':'Berserker 1'}];
  const actions=['attack','approach'].map(kind=>({id:kind+':npc-srd-1',label:kind+' target'}));
  const match=(s:string)=>matchCombatAction(s,actions,targets,'seat-1')?.id;
  assert.equal(match(ru?'Делаю шаг ко второму берсерку':'I take a step toward the second berserker'),'approach:npc-srd-1');
  assert.equal(match(ru?'Бью второго берсерка':'I attack the second berserker'),'attack:npc-srd-1');
  for(const line of ru?['Бью берсерка','Бью первого берсерка','Не бью второго берсерка','Шаг к берсерку','Шаг ко второму берсерку и бью его']:
   ['I attack the berserker','I attack the first berserker','Do not attack the second berserker','Step toward the berserker','Step toward the second berserker and hit him'])assert.equal(match(line),undefined,line);
 }
});

test('declared step can change rows, consumes movement once, preserves Attack and cannot be repeated adjacent',()=>{
 const {heroes,combat:c,id}=scene();
 const actor=c.state.initiative[c.state.activeIndex].actorId;
 // Leave one adjacent square open between the two rows. Otherwise
 // both squares are occupied and the shortest path starts with a detour.
 c.positions['seat-2']=-5;
 hydratePartyGrid(c);
 const view=()=>partyCombatView(c,heroes,actor);
 const before=view(),move=matchCombatAction('Step toward the first berserker',before.actions,before.participants,actor);
 assert.equal(move?.id,'approach:'+id);
 assert.equal(before.actions.some(a=>a.id==='attack:'+id),false);
 const from=before.tacticalScene.tokens[actor];
 partyCombatStep(c,heroes,actor,move!.id,()=>{throw new Error('ordinary step must not roll dice');});
 const after=view(),to=after.tacticalScene.tokens[actor];
 assert.equal(Math.abs(to.y-from.y),5);
 assert.equal(after.self.movementLeft,before.self.movementLeft-5);
 assert.equal(after.self.actionAvailable,true);assert.equal(c.state.ledger.attacksMade,0);
 assert.ok(after.actions.some(a=>a.id==='attack:'+id));
 const saved=structuredClone(c);
 assert.throws(()=>partyCombatStep(c,heroes,actor,move!.id),/unavailable/);
 assert.deepEqual(c,saved);
});

test('all 192 table sizes, tiers, difficulties and patrol choices fit independently transcribed budgets',()=>{
 // 2024 DM’s Toolbox, Combat Encounter Difficulty, XP Budget per Character.
 const thresholds=[[50,75,100],[100,150,200],[150,225,400],[250,375,500],
  [500,750,1100],[600,1000,1400],[750,1300,1700],[1000,1700,2100]];
 const costs={guard:25,bandit:25,scout:100,berserker:450,'guard-captain':1100};
 const observed=new Set<string>();
 for(let level=1;level<=8;level++){
  const roster=createBenchmarkParty('classic',level,seededRng(187));
  for(let count=1;count<=4;count++){
   const group=Object.fromEntries(Object.entries(roster).slice(0,count));
   for(const [index,difficulty] of (['low','moderate','high'] as const).entries())for(const patrol of ['watch','raiders'] as const){
    const plan=buildSrdEncounter(group,difficulty,patrol);
    assert.equal(plan.budget,count*thresholds[level-1][index]);
    assert.equal(plan.totalXp,plan.foes.reduce((sum,f)=>sum+costs[f.key],0));
    assert.ok(plan.totalXp>0&&plan.totalXp<=plan.budget);
    assert.equal(new Set(plan.foes.map(f=>f.id)).size,plan.foes.length);
    for(const f of plan.foes)observed.add(f.key);
   }
  }
 }
 assert.deepEqual([...observed].sort(),Object.keys(costs).sort());
});
