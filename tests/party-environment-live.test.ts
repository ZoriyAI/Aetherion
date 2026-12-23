import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../src/game.ts';
import {startSession} from '../src/session.ts';
import {buildCharacter} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts';
import {configurePartyEnvironment,partyEnvironmentRefresh,partyEnvironmentEnd,partyEnvironmentSpellCommitted,type PartyEnvironmentFacts} from '../src/party-environment.ts';
import {makeScene,resolveExploration} from '../src/table-scene.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
const low=(lo:number)=>lo;
function fixture(environment?:PartyEnvironmentFacts){
 const hero=startSession(createGame({heroName:'Environment QA',archetype:'CASTER',classId:'wizard',speciesId:'human',setting:'fantasy',tone:'heroic',worldPrompt:'City',lines:'',veils:'',locale:'en-US',strictDnd2024:true},low));hero.pilot!.sheet=buildCharacter({classId:'wizard',level:5,origin:{speciesId:'human'}});hero.pilot!.sheet.abilities.dex=30;hero.hero.hp=hero.hero.maxHp=500;hero.hero.level=5;hero.tempHP=0;
 const actors={hero},c=beginPartyCombat(actors,low,{environment});return {c,actors};
}
test('dead magic suppresses actual spell and reaction choices before any payment; NPC retains a weapon action',()=>{
 const f=fixture({source:'authored dead-magic scene',profile:{zoneModifiers:['emp_antimagic']}}),slots=[...f.c.profiles.hero.standardSlots];assert.ok(!partyCombatView(f.c,f.actors,'hero').actions.some(a=>a.id.startsWith('cast:')));
 const before=structuredClone(f);assert.throws(()=>partyCombatStep(f.c,f.actors,'hero','cast:fire-bolt:npc-guard',low));assert.deepEqual(f,before);partyCombatStep(f.c,f.actors,'hero','end-turn',low);assert.deepEqual(f.c.profiles.hero.standardSlots,slots);assert.equal(f.c.profiles['npc-mage'].standardSlots[0],4);
});
test('authoritative zone validation rejects missing exposure policy, incomplete wild table and fabricated actors without mutation',()=>{
 for(const facts of [{source:'fog',profile:{zoneModifiers:['toxic_fog']}},{source:'wild',profile:{zoneModifiers:['wild_magic_surge']}},{source:'unknown',actors:{absent:{totalWeightLb:10}}},{source:'bad modifier',profile:{zoneModifiers:['custom']}}] as PartyEnvironmentFacts[]){const f=fixture(),before=structuredClone(f);assert.throws(()=>configurePartyEnvironment(f.c,f.actors,facts));assert.deepEqual(f,before);}
});
test('vacuum holds breath from actual Constitution and never invents NPC scores',()=>{
 const f=fixture(),before=structuredClone(f);assert.throws(()=>configurePartyEnvironment(f.c,f.actors,{source:'vacuum',profile:{zoneModifiers:['vacuum']}}));assert.deepEqual(f,before);
 configurePartyEnvironment(f.c,f.actors,{source:'vacuum',profile:{zoneModifiers:['vacuum']},actors:{'npc-guard':{constitutionModifier:2},'npc-mage':{constitutionModifier:2}}});assert.equal(f.c.hazards!.hero.suffocating,false);assert.equal(f.c.hazards!.hero.breath!.roundsRemaining,Math.max(5,(1+Math.floor((f.actors.hero.pilot!.sheet.abilities.con-10)/2))*10));assert.equal(f.c.hazards!['npc-mage'].breath!.roundsRemaining,30);
});
for(const [condition,hover,falls] of [['Prone',false,true],['Stunned',false,true],['Prone',true,false],['Grappled',false,true]] as const)test(`live flight ${condition}, hover=${hover}: correct one-shot fall and ordinary damage pipeline`,()=>{
 const f=fixture({source:'actual flight',actors:{hero:{flight:{altitudeFeet:20,hover,magicalFlight:true}}}});f.c.state.actors['npc-mage'].dead=true;f.c.state.actors['npc-mage'].hp=0;f.c.profiles['npc-guard'].weapon.bonus=-100;f.c.state.actors.hero.conditions=[condition];f.c.profiles.hero.resistances=['bludgeoning'];f.actors.hero.tempHP=1;f.c.state.actors.hero.concentrating='existing';f.c.profiles.hero.saves.con=-100;
 partyCombatStep(f.c,f.actors,'hero','end-turn',(lo,hi)=>hi===6?6:lo);
 assert.equal(f.c.environment!.facts.actors!.hero.flight!.altitudeFeet,falls?0:20);if(falls){assert.equal(f.c.state.actors.hero.hp,495);assert.equal(f.actors.hero.tempHP,0);assert.equal(f.c.state.actors.hero.concentrating,null);assert.ok(f.c.state.actors.hero.conditions.includes('Prone'));}else assert.equal(f.c.state.actors.hero.hp,500);
 const copy=JSON.parse(JSON.stringify(f));partyEnvironmentRefresh(copy.c,copy.actors,()=>{throw Error('Fall must not repeat')},()=>{throw Error('Damage must not repeat')});
});
test('toxic fog cadence executes CON save once per own end, adjusts existing attack/save/spell bonuses and speed',()=>{
 const f=fixture({source:'authored fog scene',profile:{zoneModifiers:['toxic_fog']},exposures:[{id:'fog',source:'hazard spec',actorIds:['hero'],hazard:'toxic-fog',saveDC:25,everyOwnTurns:2,levels:1}]}),weapon=f.c.profiles.hero.weapon.bonus,save=f.c.profiles.hero.saves.con,spell=f.c.profiles.hero.spells['fire-bolt'].bonus;
 partyEnvironmentEnd(f.c,f.actors,'hero',low);assert.equal(f.c.state.actors.hero.exhaustion,0);partyEnvironmentEnd(f.c,f.actors,'hero',()=>{throw Error('Duplicate own end must not roll')});f.c.state.turn++;partyEnvironmentEnd(f.c,f.actors,'hero',low);
 assert.equal(f.c.state.actors.hero.exhaustion,1);assert.equal(f.c.profiles.hero.weapon.bonus,weapon-2);assert.equal(f.c.profiles.hero.saves.con,save-2);assert.equal(f.c.profiles.hero.spells['fire-bolt'].bonus,spell-2);assert.equal(partyCombatView(f.c,f.actors,'hero').self.movementLeft,25);assert.equal(f.actors.hero.hero.exhaustion,1);
});
test('thin ice totals all creature+gear weights per authored 10ft square, equality holds, collapse persists without reroll',()=>{
 const f=fixture();configurePartyEnvironment(f.c,f.actors,{source:'frozen canal',actors:{hero:{totalWeightLb:100},'npc-guard':{totalWeightLb:100,constitutionScore:14}},thinIce:[{id:'canal',source:'retained tolerance roll',x:0,y:0,toleranceLb:200}]});
 partyEnvironmentRefresh(f.c,f.actors,()=>{throw Error('Ice never rerolls')},()=>0);assert.deepEqual(f.c.environment!.brokenIce,[]);f.c.environment!.facts.actors!.hero.totalWeightLb=101;
 partyCombatStep(f.c,f.actors,'hero','dodge',low);assert.deepEqual(f.c.environment!.brokenIce,['canal']);assert.equal(f.c.movementEnvironment!.hero.mode,'swim');assert.equal(f.c.movementEnvironment!['npc-guard'].mode,'swim');assert.equal(f.c.state.actors.hero.hp,500,'Plunging into water does not invent fall damage');
 const copy=JSON.parse(JSON.stringify(f)),length=copy.c.log.length;partyEnvironmentRefresh(copy.c,copy.actors,()=>{throw Error('No reroll')},()=>0);assert.equal(copy.c.log.length,length);
});
test('unknown weight cannot be silently zero and fails in transactional combat without losing action',()=>{
 const f=fixture();configurePartyEnvironment(f.c,f.actors,{source:'ice',thinIce:[{id:'ice',source:'retained roll',x:0,y:0,toleranceLb:100}]});const before=structuredClone(f);assert.throws(()=>partyCombatStep(f.c,f.actors,'hero','dodge',low),/actual creature/);assert.deepEqual(f,before);
});
test('wild zone rolls only a committed slot once, draws d100 and executes complete authored supported table',()=>{
 const f=fixture({source:'authored magical anomaly',profile:{zoneModifiers:['wild_magic_surge']},wildMagicTable:{source:'authored effect table',rows:[{min:1,max:100,effects:[{kind:'damage',count:2,sides:6,type:'force'}]}]}});const calls:number[]=[],damage:number[]=[];
 const rng=(lo:number,hi:number)=>{calls.push(hi);return hi;};partyEnvironmentSpellCommitted(f.c,'hero','slotless',false,rng,()=>{throw Error('No slot, no surge')});assert.deepEqual(calls,[]);
 partyEnvironmentSpellCommitted(f.c,'hero','actual-cast',true,rng,(_id,n)=>{damage.push(n);return n;});assert.deepEqual(calls,[20,100,6,6]);assert.deepEqual(damage,[12]);const copy=JSON.parse(JSON.stringify(f));partyEnvironmentSpellCommitted(copy.c,'hero','actual-cast',true,()=>{throw Error('No duplicate surge')},()=>0);
});
test('table scene encounter action carries only explicit trusted environment and consumes its one-encounter fact packet',()=>{
 const f=fixture(),config={...f.actors.hero.config};config.worldRoster=buildWorldRoster(config,'table-environment-proof');const s=makeScene(config,5,true);s.actors=f.actors;s.phase='explore';s.floor='hero';s.campaign=undefined;
 s.encounterEnvironment={source:'trusted server scene',profile:{zoneModifiers:['emp_antimagic']}};resolveExploration(s,['hero'],'hero','encounter',low);
 assert.equal(s.phase,'combat');assert.equal(s.combat!.environment!.facts.source,'trusted server scene');assert.deepEqual(s.combat!.environment!.profile.zoneModifiers,['emp_antimagic']);assert.equal(s.encounterEnvironment,undefined);assert.equal(s.combat!.profiles['npc-mage'].standardSlots[0],4);
 const plain=makeScene(config,5,true);plain.actors=structuredClone(f.actors);plain.phase='explore';plain.floor='hero';plain.campaign=undefined;resolveExploration(plain,['hero'],'hero','encounter',low);assert.equal(plain.combat!.environment,undefined,'No zone inferred from setting or world prompt');
});
test('actual live slot completion triggers one table result; cantrip completion has no zone roll',()=>{
 const f=fixture({source:'anomaly',profile:{zoneModifiers:['wild_magic_surge']},wildMagicTable:{source:'explicit supported anomaly table',rows:[{min:1,max:100,effects:[{kind:'damage',count:1,sides:4,type:'force'}]}]}});const cast=partyCombatView(f.c,f.actors,'hero').actions.find(a=>a.id.startsWith('cast:magic-missile:'));assert.ok(cast);const before=f.c.state.actors.hero.hp;
 partyCombatStep(f.c,f.actors,'hero',cast.id,(_lo,hi)=>hi);assert.equal(f.c.environment!.magicCasts.length,1);assert.equal(f.c.profiles.hero.standardSlots[0],3);assert.equal(f.c.state.actors.hero.hp,before-4);assert.ok(f.c.log.some(line=>line.includes('d100=100')));
 const g=fixture({source:'same anomaly',profile:{zoneModifiers:['wild_magic_surge']},wildMagicTable:{source:'explicit table',rows:[{min:1,max:100,effects:[]}]}});const cantrip=partyCombatView(g.c,g.actors,'hero').actions.find(a=>a.id.startsWith('cast:fire-bolt:'));assert.ok(cantrip);partyCombatStep(g.c,g.actors,'hero',cantrip.id,low);assert.deepEqual(g.c.environment!.magicCasts,[]);
});
test('frigid water honors actual CON safe minutes, then one DC10 save/minute, with cold resistance immunity',()=>{
 const f=fixture({source:'frigid canal'});f.c.environment!.immersed.hero={iceId:'canal',ownTurns:f.actors.hero.pilot!.sheet.abilities.con*10+9};f.c.profiles.hero.saves.con=-100;partyEnvironmentEnd(f.c,f.actors,'hero',low);assert.equal(f.c.state.actors.hero.exhaustion,1);
 partyEnvironmentEnd(f.c,f.actors,'hero',()=>{throw Error('No repeated minute save')});f.c.state.turn++;f.c.environment!.immersed.hero.ownTurns+=9;f.c.profiles.hero.resistances.push('cold');partyEnvironmentEnd(f.c,f.actors,'hero',()=>{throw Error('Cold resistance auto-succeeds')});assert.equal(f.c.state.actors.hero.exhaustion,1);
});
