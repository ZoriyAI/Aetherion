import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldPhysicsProfile,jumpDistance,resolveJump,resolveFalling,resolveFallingInLiquid,breathCapacityRounds,suffocationEndOfTurn,trapDefenseDamage,triggerTrap,type WorldTrap} from '../src/world-physics.ts';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,sessionAct,sessionView} from '../src/session.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,partyCombatExpire} from '../src/party-combat.ts';
import {setPartyHazards,partySuffocationTick} from '../src/party-monster-hazards.ts';
import {bladeTrap} from '../src/solo-traps.ts';
import {applyDamage} from '../packages/rules-engine/index.ts';
import {CombatTurnEngine,createCombatState,makeCombatant} from '../packages/rules-engine/combat.ts';

const low:RNG=lo=>lo,high:RNG=(_lo,hi)=>hi,noRoll:RNG=()=>{throw new Error('This rule step must not roll');};
const earth=createWorldPhysicsProfile();
function actor(locale:'ru-RU'|'en-US'='en-US'){
 const g=startSession(createGame({heroName:'Physics witness',classId:'fighter',speciesId:'human',archetype:'VANGUARD',setting:'fantasy',tone:'heroic',worldPrompt:'City',lines:'',veils:'',locale,strictDnd2024:true},low));
 g.hero.hp=g.hero.maxHp=500;g.pilot!.sheet.abilities.dex=30;g.pilot!.sheet.abilities.con=8;g.hero.stats.con=8;
 return g;
}
function combat(){
 const actors={hero:actor()},c=beginPartyCombat(actors,low,{hazards:{hero:{holdingBreath:true,source:'Confirmed submerged while holding breath'}}});
 c.profiles['npc-guard'].weapon.bonus=-100;c.state.actors['npc-mage'].hp=0;c.state.actors['npc-mage'].dead=true;
 return {actors,c};
}
function end(f:ReturnType<typeof combat>){
 partyCombatStep(f.c,f.actors,'hero','end-turn',low);
 for(let n=0;n<20&&f.c.window;n++)partyCombatExpire(f.c,f.actors,f.c.window.id,low);
}

test('D13 jump derives actual Strength,10ft run-up, high-jump reach and one movement cost',()=>{
 assert.equal(jumpDistance(earth,{strengthScore:15,kind:'long',runUpFeet:10}),15);
 assert.equal(jumpDistance(earth,{strengthScore:15,kind:'long',runUpFeet:9}),7);
 assert.equal(jumpDistance(earth,{strengthScore:8,kind:'high',runUpFeet:10}),2);
 assert.equal(jumpDistance(earth,{strengthScore:1,kind:'high',runUpFeet:0}),0);
 assert.deepEqual(resolveJump(earth,{strengthScore:16,kind:'high',runUpFeet:10,characterHeightFeet:6,distanceFeet:6,movementAvailableFeet:30}),{maximumFeet:6,distanceFeet:6,movementCostFeet:16,reachFeet:15});
 assert.throws(()=>resolveJump(earth,{strengthScore:16,kind:'long',runUpFeet:10,distanceFeet:17,movementAvailableFeet:30}),/Strength/);
 assert.throws(()=>resolveJump(earth,{strengthScore:16,kind:'long',runUpFeet:10,distanceFeet:16,movementAvailableFeet:25}),/movement/);
 assert.throws(()=>jumpDistance(earth,100),/Strength/);
});

test('D13 actual combat engine spends run-up+jump movement atomically and preserves action/BA/reaction',()=>{
 const fighters=[makeCombatant({id:'hero',side:'party',strength:16,dexterity:30,speed:30,hp:50,maxHp:50}),makeCombatant({id:'foe',side:'enemy',strength:10,dexterity:1,speed:30,hp:50,maxHp:50})];
 const engine=new CombatTurnEngine(createCombatState(fighters,low));engine.startTurn();
 const before=engine.snapshot();assert.throws(()=>engine.jump('hero','long',17,10),/Strength/);assert.deepEqual(engine.snapshot(),before);
 engine.jump('hero','long',16,10);const state=engine.snapshot();
 assert.equal(state.ledger.movementSpent,26);assert.equal(state.ledger.action,null);assert.equal(state.ledger.bonusAction,null);assert.equal(state.actors.hero.reactionAvailable,true);
 assert.throws(()=>engine.jump('hero','long',5,0),/movement/);assert.equal(engine.snapshot().ledger.movementSpent,26);
});

test('D14 actual breath capacity covers minimum, ordinary and high Constitution without immediate exhaustion',()=>{
 assert.equal(breathCapacityRounds(-5),5);assert.equal(breathCapacityRounds(-1),5);assert.equal(breathCapacityRounds(0),10);assert.equal(breathCapacityRounds(3),40);
 let rounds=5,exhaustion=2;
 for(let n=0;n<5;n++){const step=suffocationEndOfTurn(exhaustion,rounds);rounds=step.breathRoundsRemaining!;exhaustion=step.exhaustion;assert.equal(exhaustion,2);}
 assert.equal(rounds,0);assert.equal(suffocationEndOfTurn(exhaustion,rounds).exhaustion,3);
 assert.equal(suffocationEndOfTurn(2).exhaustion,3,'one-arg caller confirms already choking');
});

test('D14 live party turns hold breath five rounds then suffocate once per own turn; JSON/repeated observations do not refill',()=>{
 let f=combat();f.c.state.actors.hero.exhaustion=2;f.actors.hero.hero.exhaustion=f.actors.hero.pilot!.sheet.exhaustion=2;
 assert.deepEqual(f.c.hazards!.hero.breath,{capacityRounds:5,roundsRemaining:5});
 for(let n=1;n<=5;n++){
  const before=structuredClone(f);partyCombatView(f.c,f.actors,'hero');assert.deepEqual(f,before);
  end(f);assert.equal(f.c.state.actors.hero.exhaustion,2);assert.equal(f.c.hazards!.hero.breath!.roundsRemaining,5-n);
  setPartyHazards(f.c,f.actors,'hero',{holdingBreath:true},'Same confirmed submersion');
  assert.equal(f.c.hazards!.hero.breath!.roundsRemaining,5-n);
  f=JSON.parse(JSON.stringify(f));
 }
 assert.equal(f.c.hazards!.hero.suffocating,true);end(f);assert.equal(f.c.state.actors.hero.exhaustion,3);assert.equal(f.c.hazards!.hero.suffocationExhaustion,1);
 const before=f.c.state.actors.hero.exhaustion;partySuffocationTick(f.c,f.actors,'hero');const once=f.c.state.actors.hero.exhaustion;
 partySuffocationTick(f.c,f.actors,'hero');assert.equal(f.c.state.actors.hero.exhaustion,once);assert.ok(once===before||once===before+1);
 setPartyHazards(f.c,f.actors,'hero',{holdingBreath:false},'Confirmed air restored');assert.equal(f.c.state.actors.hero.exhaustion,2);assert.equal(f.c.hazards!.hero.breath,undefined);assert.equal(f.c.hazards!.hero.suffocating,false);
});

test('D14 ambiguous NPC Constitution and contradictory state are rejected without mutation; choking does not refill breath',()=>{
 const f=combat(),before=structuredClone(f);
 assert.throws(()=>setPartyHazards(f.c,f.actors,'npc-guard',{holdingBreath:true},'Submerged NPC'),/Constitution/);assert.deepEqual(f,before);
 assert.throws(()=>setPartyHazards(f.c,f.actors,'hero',{holdingBreath:true,suffocating:true},'Conflicting claim'),/distinct/);assert.deepEqual(f,before);
 setPartyHazards(f.c,f.actors,'hero',{suffocating:true},'Confirmed choking');const choking=structuredClone(f);
 assert.throws(()=>setPartyHazards(f.c,f.actors,'hero',{holdingBreath:true},'Cannot refill'),/without breathing/);assert.deepEqual(f,choking);
 setPartyHazards(f.c,f.actors,'npc-guard',{holdingBreath:true,constitutionModifier:2},'Authored NPC Constitution');assert.equal(f.c.hazards!['npc-guard'].breath!.roundsRemaining,30);
});

test('D15 authored trap saves distinguish none/half, Evasion eligibility and incapacitation; attacks honor natural1/20',()=>{
 const defense={kind:'save' as const,ability:'dex' as const,dc:15,total:15,successDamage:'half' as const};
 assert.equal(trapDefenseDamage(23,defense).damage,11);assert.equal(trapDefenseDamage(23,{...defense,evasion:true}).damage,0);
 assert.equal(trapDefenseDamage(23,{...defense,total:14,evasion:true}).damage,11);
 assert.equal(trapDefenseDamage(23,{...defense,total:14,evasion:true,successDamage:'none'}).damage,23);
 assert.equal(trapDefenseDamage(23,{...defense,total:14,evasion:true,ability:'con'}).damage,23);
 assert.equal(trapDefenseDamage(23,{...defense,total:14,evasion:true,incapacitated:true}).damage,23);
 assert.equal(trapDefenseDamage(23,{kind:'attack',face:1,bonus:100,armorClass:10}).damage,0);
 assert.equal(trapDefenseDamage(23,{kind:'attack',face:20,bonus:-100,armorClass:30}).damage,23);
 const trap:WorldTrap={id:'authored-darts',severity:'nuisance',detectDC:13,disarmDC:15,trigger:'step',resets:false,armed:true,detected:false,disarmSkills:['thieves-tools'],damageDice:1};
 assert.equal(triggerTrap(trap,'step',noRoll,{...defense,successDamage:'none'}).damage,0);
 assert.equal(triggerTrap(trap,'step',high,{kind:'attack',face:20,bonus:0,armorClass:30}).damage,20);
 assert.equal(triggerTrap(trap,'step',noRoll,{kind:'attack',face:1,bonus:100,armorClass:10}).damage,0);
});

for(const locale of ['ru-RU','en-US'] as const)test(`D15 ${locale} existing session cache trap still requests a real save, then damage; successful save draws none`,()=>{
 let g=actor(locale);g.node='harbor';const poi=g.pois.find(p=>p.id==='harbor:cache')!;
 poi.state='noticed';poi.bladeTrap={...bladeTrap(poi,1)!,detected:true};
 const id='poi:'+poi.id;assert.ok(sessionView(g).actions.some(a=>a.id===id));
 let pending=sessionAct(g,id,undefined,high);assert.equal(pending.pending?.kind,'trap-save:harbor:cache');const hp=pending.hero.hp;
 g=sessionAct(JSON.parse(JSON.stringify(pending)),'roll',undefined,noRoll);assert.equal(g.hero.hp,hp);assert.equal(g.pois.find(p=>p.id===poi.id)!.state,'noticed');
});

test('D16 falling uses capped real dice; liquid entry is an explicitly chosen DC15 ability check Reaction and halves before defenses',()=>{
 assert.equal(resolveFalling(earth,9,noRoll).damage,0);assert.equal(resolveFalling(earth,250,high).damage,120);
 const input={heightFeet:30,reaction:{available:true,chosen:true,skill:'athletics' as const,checkTotal:15}};
 const fall=resolveFallingInLiquid(earth,input,high);assert.equal(fall.damage,9);assert.equal(fall.reactionSpent,true);assert.equal(fall.prone,true);
 assert.equal(resolveFallingInLiquid(earth,{...input,reaction:{...input.reaction,chosen:false}},high).damage,18);
 assert.equal(resolveFallingInLiquid(earth,{...input,reaction:{...input.reaction,checkTotal:14}},high).damage,18);
 assert.throws(()=>resolveFallingInLiquid(earth,{...input,reaction:{...input.reaction,available:false}},noRoll),/unavailable/);
 const applied=applyDamage({strictDnd2024:true,target:{hp:50,maxHp:50,tempHP:2,level:5,partySize:1,concentrating:true},components:[{type:fall.type,amount:fall.damage}],defenses:{resistances:['bludgeoning']}});
 assert.equal(applied.target.hp,48);assert.equal(applied.target.tempHP,0);assert.equal(applied.concentration.dc,10);
 assert.equal(resolveFallingInLiquid(earth,{heightFeet:10,reaction:{...input.reaction,checkTotal:15}},low).prone,false,'halved one damage becomes zero; no Prone');
});
