import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createBenchmarkParty,partyBotAction,partyMeasurement,partyXpMeasurement,runPartyTrial,type PartyXpProof} from '../scripts/party-benchmark.ts';
import {beginPartyCombat,partyCombatView} from '../src/party-combat.ts';
import {buildSrdEncounter,verifySrdEncounter} from '../src/party-encounter.ts';
import {SRD_PARTY_FOES} from '../src/srd-party-foes.ts';
import {seededRng} from '../scripts/live-balance.ts';

const identity=(proof:PartyXpProof)=>createHash('sha256').update(JSON.stringify(proof)).digest('hex');
function admittedTrial(){
 const rng=seededRng(101),actors=createBenchmarkParty('classic',3,rng);
 const plan=buildSrdEncounter(actors,'moderate');
 const combat=beginPartyCombat(actors,rng,{srdEncounter:plan});
 const encounterProof=verifySrdEncounter(combat,actors);
 return {status:'won' as const,composition:'classic' as const,level:3,seed:101,encounterMode:'srd-dmg',encounterPlan:structuredClone(plan),initialState:structuredClone({players:combat.players,actors:combat.state.actors,profiles:combat.profiles,monsters:combat.monsters,locale:combat.locale}),encounterProof,encounterIdentity:identity(encounterProof)};
}

test('unknown runtime outcome never becomes a completed measurement',()=>{
 assert.equal(partyMeasurement([{status:'garbage'}] as never,true).measurementStatus,'HOLD');
});

test('SRD XP proof is distinct from win rate and rejects empty, repeated, incomplete and drifting sample',()=>{
 const trial=admittedTrial(),key=JSON.stringify([trial.composition,trial.level,trial.seed]);
 const report=partyXpMeasurement([trial],true,[key]);
 assert.equal(report.status,'VERIFIED');assert.equal(report.balanceAcceptance,'UNPROVEN');
 assert.equal(report.verifiedTrials,1);assert.match(report.sampleIdentity,/^[a-f0-9]{64}$/);
 assert.equal(partyXpMeasurement([],true).status,'UNAVAILABLE');
 assert.equal(partyXpMeasurement([trial,trial],true).status,'UNAVAILABLE');
 assert.equal(partyXpMeasurement([trial],false).status,'UNAVAILABLE');
 assert.equal(partyXpMeasurement([trial],true,[key,'missing']).status,'UNAVAILABLE');
 assert.equal(partyXpMeasurement([{...trial,encounterMode:'authored-gate'}],true).status,'UNAVAILABLE');
 assert.equal(partyXpMeasurement([{...trial,encounterIdentity:'changed'}],true).status,'UNAVAILABLE');
});

test('XP aggregation rejects tampered roster and budget even with a matching hash',()=>{
 const trial=admittedTrial();
 const invalid:PartyXpProof[]=[
  {...trial.encounterProof,foes:[]},
  {...trial.encounterProof,totalXp:trial.encounterProof.budget+1},
  {...trial.encounterProof,budget:trial.encounterProof.budget+1},
  {...trial.encounterProof,foes:trial.encounterProof.foes.map((f,i)=>i===0?{...f,cr:'not-a-CR'}:f)},
  {...trial.encounterProof,foes:[...trial.encounterProof.foes,trial.encounterProof.foes[0]]},
  {...trial.encounterProof,foes:trial.encounterProof.foes.map((f,i)=>i===0?{...f,xp:-1}:f)},
 ];
 for(const encounterProof of invalid){const result=partyXpMeasurement([{...trial,encounterPlan:structuredClone(encounterProof),encounterProof,encounterIdentity:identity(encounterProof)}],true);assert.equal(result.status,'UNAVAILABLE');assert.equal(result.verifiedTrials,0);}
});

test('real strict SRD trials replay while legacy trials retain unavailable XP',()=>{
 const first=runPartyTrial('classic',3,101,600,{requireDmg:true}),again=runPartyTrial('classic',3,101,600,{requireDmg:true});
 assert.deepEqual(first,again);
 assert.ok(['won','lost','stabilized_party_defeat_0hp'].includes(first.status),first.reason);
 assert.equal(first.encounterMode,'srd-dmg');assert.ok(first.encounterProof?.foes.length);
 assert.equal(partyXpMeasurement([first],true).status,'VERIFIED');
 const unfinished=runPartyTrial('classic',3,101,1,{requireDmg:true});
 assert.equal(partyMeasurement([unfinished],true).measurementStatus,'HOLD','an XP proof never makes an unfinished simulation pass');
 const legacy=runPartyTrial('classic',3,101,600);
 assert.equal(legacy.encounterMode,'authored-gate');assert.equal(legacy.encounterProof,undefined);
 assert.equal(partyXpMeasurement([legacy],true).status,'UNAVAILABLE');
 assert.equal(partyMeasurement([legacy],true).balanceAcceptance,'UNPROVEN');
});

test('public bot approaches a distant enemy using only an offered movement action',()=>{
 const rng=seededRng(101),actors=createBenchmarkParty('classic',3,rng),combat=beginPartyCombat(actors,rng);
 const id=combat.players[0],view=partyCombatView(combat,actors,id);
 const self=view.participants.find(p=>p.id===id)!;
 const far=view.participants.filter(p=>p.side==='enemy').map((p,i)=>({...p,position:self.position+30+i*5}));
 const probe={...view,active:id,window:undefined,participants:[self,...far],actions:[{id:'move:5',label:'Move'},{id:'end-turn',label:'End turn'}]};
 assert.equal(partyBotAction(probe),'move:5');
 const blocked={...probe,actions:[{id:'move:-5',label:'Move away'},{id:'end-turn',label:'End turn'}]};
 assert.equal(partyBotAction(blocked),'end-turn');
});

test('independent catalog and runtime identity checks reject fully rehashed substituted reports',()=>{
 const trial=admittedTrial();
 const mutate=(change:(proof:PartyXpProof)=>void)=>{
  const forged=structuredClone(trial);change(forged.encounterProof);
  forged.encounterProof.totalXp=forged.encounterProof.foes.reduce((sum,f)=>sum+f.xp,0);
  forged.encounterPlan=structuredClone(forged.encounterProof);forged.encounterIdentity=identity(forged.encounterProof);
  return forged;
 };
 const alterations=[
  mutate(p=>{p.foes[0].xp-=25;}),
  mutate(p=>{p.foes[0].cr='1/8';}),
  mutate(p=>{p.foes[0].source='https://example.invalid/replaced-source';}),
  mutate(p=>{p.foes[0].provenance.url='https://example.invalid/replaced-pdf';}),
  mutate(p=>{p.foes[0].id='npc-substituted';}),
  mutate(p=>{const foe=SRD_PARTY_FOES.bandit;p.foes[0]={id:p.foes[0].id,key:'bandit',xp:foe.xp,cr:foe.cr,source:foe.source,provenance:{...foe.provenance}};}),
 ];
 const actor=structuredClone(trial);actor.initialState.actors[actor.encounterProof.foes[0].id].id='npc-substituted';alterations.push(actor);
 const name=structuredClone(trial);name.initialState.profiles[name.encounterProof.foes[0].id].name='Substituted enemy';alterations.push(name);
 const attack=structuredClone(trial);attack.initialState.monsters![trial.encounterProof.foes[0].id].block.actions[0].effect.flat++;
 alterations.push(attack);
 const unknown={...trial,status:'unknown'} as unknown as typeof trial;alterations.push(unknown);
 for(const forged of alterations){const report=partyXpMeasurement([forged],true);assert.equal(report.status,'UNAVAILABLE',JSON.stringify(forged.encounterProof));assert.equal(report.verifiedTrials,0);}
});
