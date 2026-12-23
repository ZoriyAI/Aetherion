import test from 'node:test';
import assert from 'node:assert/strict';
import {createBenchmarkParty,runPartyTrial,partyTrialSeed,partyMeasurement,partyTerminal,partySourceHashes,partyBotAction,partyDmgReference} from '../scripts/party-benchmark.ts';
import {createBalanceEncounter,legalActions} from '../src/game.ts';
import {runTrial,seededRng,outcomeSummary,STABILIZED_SOLO_DEFEAT_REASON} from '../scripts/live-balance.ts';
import {beginPartyCombat,partyCombatView} from '../src/party-combat.ts';

test('solo stable zero HP is a defeat, distinct from diversion and death at/exactly before limit',()=>{
 const adapter={create:(rng:ReturnType<typeof seededRng>)=>createBalanceEncounter('STRIKER',1,'moderate',rng),actions:legalActions,act:(g:ReturnType<typeof createBalanceEncounter>)=>({...g,stable:true,hero:{...g.hero,hp:0}})};
 for(const limit of [1,2]){const trial=runTrial(adapter,42,'live',limit);assert.equal(trial.status,'lost');assert.equal(trial.reason,STABILIZED_SOLO_DEFEAT_REASON);assert.equal(trial.stabilizedDefeat,true);}
 const summary=outcomeSummary({won:1,lost:1,stabilized_defeat_0hp:2,diversion:1,timeout:0,'no-result':0,error:0,unavailable:0},5);
 assert.equal(summary.attempted,5);assert.equal(summary.completed,5);assert.equal(summary.winRate,.2);assert.equal(summary.verificationComplete,true);
});
test('four genuine earned strict class characters initialize before party initiative',()=>{
 const rng=seededRng(101),actors=createBenchmarkParty('classic',3,rng);
 assert.equal(Object.keys(actors).length,4);
 assert.deepEqual(Object.values(actors).map(a=>a.pilot!.sheet.classes[0].classId),['fighter','cleric','wizard','rogue']);
 for(const actor of Object.values(actors)){
  assert.equal(actor.enemy,undefined);assert.equal(actor.config.strictDnd2024,true);assert.equal(actor.tempHP,0);
  assert.equal(actor.pilot!.sheet.totalLevel,3);assert.equal(actor.pilot!.sheet.pendingSubclass.length,0);assert.equal(actor.pilot!.sheet.pendingFeats.length,0);
 }
 const c=beginPartyCombat(actors,rng);assert.equal(c.players.length,4);assert.equal(c.state.initiative.length,6);
 const alive=c.players[0];for(const id of c.players.slice(1)){c.state.actors[id].hp=0;c.state.actors[id].stable=true;}
 assert.equal(partyTerminal(c),undefined,'conscious rescuer preserves party continuation');
 c.state.actors[alive].hp=0;c.state.actors[alive].stable=true;assert.equal(partyTerminal(c),'stabilized_party_defeat_0hp');
});
test('real four-hero reducer trials replay all initialization and turn dice from same seed',()=>{
 for(const composition of ['classic','inspiration'] as const){
  const first=runPartyTrial(composition,3,101,180),again=runPartyTrial(composition,3,101,180);
  assert.deepEqual(first,again);assert.ok(['won','lost','stabilized_party_defeat_0hp'].includes(first.status),first.reason);
  if(composition==='inspiration')assert.ok(Object.keys(first.actions).some(id=>id.includes(':inspire:')));
  assert.ok(first.initializationDraws>=6);assert.ok(first.totalDraws>first.initializationDraws);assert.ok(Object.keys(first.actions).length>0);
 }
 assert.notEqual(partyTrialSeed(101,'classic',3,0),partyTrialSeed(101,'classic',3,1));
 assert.notEqual(partyTrialSeed(101,'classic',3,0),partyTrialSeed(101,'inspiration',3,0));
});
test('measurement never promotes fixed gate encounter to a verified DMG XP balance result',()=>{
 const report=partyMeasurement([{status:'won'},{status:'stabilized_party_defeat_0hp'}],true);
 assert.equal(report.measurementStatus,'PASS');assert.equal(report.winRate,.5);assert.equal(report.balanceAcceptance,'UNPROVEN');
 assert.equal(report.dmgXpBudget.status,'UNAVAILABLE');assert.equal(report.dmgXpBudget.partyBudget,null);
 assert.equal(partyDmgReference().thresholdsStatus,'VERIFIED');assert.deepEqual(partyDmgReference().partyBudgets['3'],{low:600,moderate:900,high:1600});
 assert.equal(partyMeasurement([{status:'timeout'}],true).measurementStatus,'HOLD');
 assert.equal(partyMeasurement([{status:'won'}],false).measurementStatus,'HOLD');
 assert.equal(partyMeasurement([],true).measurementStatus,'HOLD');
 const hashes=partySourceHashes();for(const path of ['src/party-combat.ts','scripts/party-benchmark.ts','src/session.ts'])assert.match(hashes[path],/^[a-f0-9]{64}$/);
});
test('bot selects only real offered public commands without mutating any combat state',()=>{
 const rng=seededRng(101),actors=createBenchmarkParty('inspiration',3,rng),c=beginPartyCombat(actors,rng),before=structuredClone(c);
 for(const id of c.players){const view=partyCombatView(c,actors,id),choice=partyBotAction(view);if(choice)assert.ok(view.actions.some(a=>a.id===choice));}
 assert.deepEqual(c,before);
});
