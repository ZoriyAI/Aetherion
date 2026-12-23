import test from 'node:test';import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';import {startSession} from '../src/session.ts';import {buildCharacter} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,partyCombatExpire,type PartyCombat} from '../src/party-combat.ts';
import {setPartyHazards,partySuffocationTick} from '../src/party-monster-hazards.ts';
const low:RNG=lo=>lo,hit:RNG=(lo,hi)=>hi===20?10:lo;
function fixture({burning=false,suffocating=false,exhaustion=0,hp=500,failures=0,prone=false,lighting,darkvision=false}:{burning?:boolean;suffocating?:boolean;exhaustion?:number;hp?:number;failures?:number;prone?:boolean;lighting?:'bright'|'dim'|'darkness';darkvision?:boolean}={},rng:RNG=low){
 const hero=startSession(createGame({heroName:'Hazard hero',archetype:'VANGUARD',classId:'fighter',speciesId:darkvision?'elf':'human',setting:'fantasy',tone:'heroic',worldPrompt:'City',lines:'',veils:'',locale:'en-US',strictDnd2024:true},low));hero.pilot!.sheet=buildCharacter({classId:'fighter',level:5,origin:{backgroundId:'guard',speciesId:darkvision?'elf':'human'}});hero.pilot!.sheet.abilities.dex=30;hero.hero.hp=hp;hero.hero.maxHp=500;hero.hero.level=5;hero.tempHP=0;hero.hero.exhaustion=hero.pilot!.sheet.exhaustion=exhaustion;hero.death={success:0,failure:failures};hero.hero.conditions=hp===0?['Unconscious','Prone']:prone?['Prone']:[];
 const actors={hero},c=beginPartyCombat(actors,rng,{lighting,hazards:{hero:{burning,suffocating,source:'retained explicit hazard fixture'}}});
 c.profiles['npc-guard'].weapon.bonus=-100;c.state.actors['npc-mage'].hp=0;c.state.actors['npc-mage'].dead=true;return {c,actors};
}
function next(f:ReturnType<typeof fixture>,rng:RNG=low){partyCombatStep(f.c,f.actors,'hero','end-turn',rng);for(let i=0;i<20&&f.c.window;i++)partyCombatExpire(f.c,f.actors,f.c.window.id,rng);}
test('an explicitly burning actor rolls one d4 on its own start, never on views/other actions or another actor turn',()=>{
 let fours=0;const rng:RNG=(lo,hi)=>{if(hi===4){fours++;return 3;}return lo;};const f=fixture({burning:true},rng);assert.equal(fours,1);assert.equal(f.c.state.actors.hero.hp,497);assert.ok(f.c.log.some(s=>s.includes('Burning → Hazard hero: 3 damage')));
 for(let i=0;i<4;i++)partyCombatView(f.c,f.actors,'hero');partyCombatStep(f.c,f.actors,'hero','dodge',rng);assert.equal(fours,1);next(f,rng);assert.equal(fours,2);assert.equal(f.c.state.actors.hero.hp,494);assert.equal(f.c.hazards!.hero.lastStartTurn,f.c.state.turn);
 const once=JSON.stringify(f);partyCombatView(f.c,f.actors,'hero');assert.equal(JSON.stringify(f),once);
});
test('extinguishing consumes an Action, gives Prone and does not use BA/Reaction; existing Prone alone does not extinguish',()=>{
 const f=fixture({burning:true,prone:true});assert.equal(f.c.hazards!.hero.burning,true);const before=f.c.state.actors.hero.hp;partyCombatStep(f.c,f.actors,'hero','extinguish-burning',()=>{throw Error('Extinguishing has no roll')});assert.equal(f.c.hazards!.hero.burning,false);assert.ok(f.c.state.actors.hero.conditions.includes('Prone'));assert.equal(f.c.state.ledger.action,'Utilize');assert.equal(f.c.state.ledger.bonusAction,null);assert.equal(f.c.state.actors.hero.reactionAvailable,true);next(f);assert.equal(f.c.state.actors.hero.hp,before);
 assert.throws(()=>partyCombatStep(f.c,f.actors,'hero','extinguish-burning',low));
});
test('burning damage follows raw defenses, TempHP and final concentration DC, and survives JSON without reroll',()=>{
 const f=fixture({burning:true});f.c.profiles.hero.resistances=['fire'];f.actors.hero.tempHP=1;f.c.state.actors.hero.concentrating='active';f.c.profiles.hero.saves.con=0;const restored=JSON.parse(JSON.stringify(f)) as typeof f;let con=0;
 next(restored,(lo,hi)=>{if(hi===4)return 4;if(hi===20){con++;return 1;}return lo;});assert.equal(restored.actors.hero.tempHP,0);assert.equal(restored.c.state.actors.hero.hp,498);assert.equal(restored.c.state.actors.hero.concentrating,null);assert.ok(con>=1);assert.equal(restored.c.hazards!.hero.lastStartTurn,restored.c.state.turn);
});
test('dousing/submersion are explicit server changes, preserve the Action and never infer hazard triggers from a scene',()=>{
 const f=fixture({burning:true});setPartyHazards(f.c,f.actors,'hero',{burning:false},'confirmed dousing');assert.equal(f.c.state.ledger.action,null);next(f);assert.equal(f.c.state.actors.hero.hp,499);assert.equal(f.c.hazards!.hero.burning,false);
 const clear=fixture();assert.equal(clear.c.state.actors.hero.hp,500);const before=structuredClone(clear);assert.throws(()=>setPartyHazards(clear.c,clear.actors,'hero',{suffocating:true},''));assert.deepEqual(clear,before);
});
test('confirmed suffocation adds one level at own end only; breath recovery removes only suffocation levels and reconciles d20/Speed',()=>{
 const f=fixture({suffocating:true,exhaustion:2});const bonus=f.c.profiles.hero.weapon.bonus,saves={...f.c.profiles.hero.saves};assert.equal(f.c.state.actors.hero.exhaustion,2);assert.equal(f.c.hazards!.hero.suffocationExhaustion,0);next(f);assert.equal(f.c.state.actors.hero.exhaustion,3);assert.equal(f.actors.hero.hero.exhaustion,3);assert.equal(f.actors.hero.pilot!.sheet.exhaustion,3);assert.equal(f.c.profiles.hero.weapon.bonus,bonus-2);assert.equal(f.c.profiles.hero.saves.con,saves.con-2);assert.equal(partyCombatView(f.c,f.actors,'hero').self.movementLeft,15);
 next(f);assert.equal(f.c.state.actors.hero.exhaustion,4);assert.equal(f.c.hazards!.hero.suffocationExhaustion,2);setPartyHazards(f.c,f.actors,'hero',{suffocating:false},'confirmed breathing restored');assert.equal(f.c.state.actors.hero.exhaustion,2);assert.equal(f.c.profiles.hero.weapon.bonus,bonus);assert.deepEqual(f.c.profiles.hero.saves,saves);assert.equal(f.c.hazards!.hero.suffocationExhaustion,0);next(f);assert.equal(f.c.state.actors.hero.exhaustion,2);
});
test('suffocation end stamps are idempotent within an interrupted turn and exhaustion6 kills without a fabricated HP packet',()=>{
 const f=fixture({suffocating:true,exhaustion:5});const turn=f.c.state.turn;partySuffocationTick(f.c,f.actors,'hero');assert.equal(f.c.state.actors.hero.exhaustion,6);assert.equal(f.c.state.actors.hero.dead,true);assert.equal(f.c.state.actors.hero.hp,500);assert.equal(f.c.hazards!.hero.lastEndTurn,turn);partySuffocationTick(f.c,f.actors,'hero');assert.equal(f.c.hazards!.hero.suffocationExhaustion,1);setPartyHazards(f.c,f.actors,'hero',{suffocating:false},'breathing restored too late');assert.equal(f.c.state.actors.hero.exhaustion,5);assert.equal(f.c.state.actors.hero.dead,true);
});
for(const order of ['death-first','burning-first'])test(`dying plus Burning uses actual owner ordering ${order}, no pre-choice dice or Action/Reaction cost`,()=>{
 let fours=0,twenties=0;const f=fixture({burning:true,hp:0,failures:2},(lo,hi)=>{assert.equal(hi,20,'Only initiative before the ordering choice');twenties++;return 1;});assert.equal(twenties,4,'Unconscious initiative correctly rolls with Disadvantage');assert.equal(f.c.state.events.some(e=>e.kind==='death-save'),false);assert.equal(f.c.startHazardOrder?.actorId,'hero');assert.equal(f.c.lastRoll,undefined);assert.equal(f.c.hazards!.hero.lastStartTurn,undefined);
 assert.deepEqual(partyCombatView(f.c,f.actors,'hero').actions.map(a=>a.id),['start-order:death-first','start-order:burning-first']);const restored=JSON.parse(JSON.stringify(f)) as typeof f;let deathRolls=0;
 partyCombatStep(restored.c,restored.actors,'hero','start-order:'+order,(lo,hi)=>{if(hi===4){fours++;return 1;}assert.equal(hi,20);deathRolls++;return 20;});
 if(order==='burning-first'){assert.equal(fours,1);assert.equal(deathRolls,0,'Burning killed the creature before a death save was needed');assert.equal(restored.c.state.actors.hero.dead,true);}
 else{assert.equal(deathRolls,1);assert.equal(fours,1);assert.equal(restored.c.state.actors.hero.dead,false);assert.equal(restored.c.state.actors.hero.hp,0);assert.deepEqual(restored.c.state.actors.hero.death,{success:0,failure:0});}
 assert.equal(restored.c.startHazardOrder,undefined);assert.equal(restored.c.state.ledger.action,null);assert.equal(restored.c.state.actors.hero.reactionAvailable,true);
});
test('burn-first followed by failed death save adds to the Burning failure instead of overwriting it',()=>{
 const f=fixture({burning:true,hp:0});partyCombatStep(f.c,f.actors,'hero','start-order:burning-first',(lo,hi)=>hi===20?1:1);assert.equal(f.c.state.actors.hero.dead,true);assert.equal(f.c.state.actors.hero.death.failure,3);assert.equal(f.c.startHazardOrder,undefined);
});

test('confirmed ambient lighting uses actual sheet Darkvision and unseen attacker/target cancel without fabricated Blinded conditions',()=>{
 for(const [lighting,darkvision,blind,expected] of [[undefined,false,false,1],['bright',false,false,1],['dim',false,false,1],['darkness',false,false,1],['darkness',true,false,2],['bright',false,true,1]] as const){
  const f=fixture({lighting,darkvision});if(blind){f.c.state.actors.hero.conditions=['Blinded'];f.c.state.actors['npc-guard'].conditions=['Blinded'];}
  let twenties=0;partyCombatStep(f.c,f.actors,'hero','attack:npc-guard',(lo,hi)=>{if(hi===20){twenties++;return 10;}return lo;});assert.equal(twenties,expected,`${lighting??'legacy'} darkvision=${darkvision} blind=${blind}`);assert.equal(f.c.tacticalScene!.lighting,lighting);assert.equal(f.c.state.actors.hero.conditions.includes('Blinded'),blind,'Darkness is contextual, not a persisted fake condition');
 }
});

test('darkness blocks sight-required spell choices and NPC Magic Missile without inventing NPC Darkvision',()=>{
 const g=startSession(createGame({heroName:'Sight QA',archetype:'CASTER',classId:'wizard',speciesId:'human',setting:'fantasy',tone:'heroic',worldPrompt:'City',lines:'',veils:'',locale:'en-US',strictDnd2024:true},low));g.pilot!.sheet=buildCharacter({classId:'wizard',level:5,origin:{speciesId:'human'}});g.pilot!.sheet.abilities.dex=30;g.hero.hp=g.hero.maxHp=500;g.tempHP=0;const actors={hero:g},c=beginPartyCombat(actors,low,{lighting:'darkness'});assert.ok(!partyCombatView(c,actors,'hero').actions.some(a=>a.id.startsWith('cast:magic-missile:')));assert.ok(partyCombatView(c,actors,'hero').actions.some(a=>a.id.startsWith('cast:fire-bolt:')));c.state.actors.hero.reactionAvailable=false;const slots=[...c.profiles['npc-mage'].standardSlots];partyCombatStep(c,actors,'hero','end-turn',low);assert.deepEqual(c.profiles['npc-mage'].standardSlots,slots);assert.ok(c.state.events.some(e=>e.actorId==='npc-mage'&&e.kind==='party-spell-admitted'&&(e.detail as {spellId?:string}).spellId==='fire-bolt'));
});

for(const order of ['hazard-first','effects-first'])test(`suffocation and a real simultaneous end save use owner-selected ${order} Exhaustion order`,()=>{
 const f=fixture({suffocating:true});f.c.profiles.hero.saves.wis=0;f.c.spellEffects=[{id:'hold',sourceId:'npc-guard',spellId:'hold-person',targets:['hero'],dc:10,concentration:true,condition:'Paralyzed',expiresAtMinute:1000}];f.c.state.actors['npc-guard'].concentrating='hold';f.c.spellConditionBase={hero:{Paralyzed:false}};
 partyCombatStep(f.c,f.actors,'hero','end-turn',()=>{throw Error('No save before simultaneous-end ordering')});assert.equal(f.c.endHazardOrder?.actorId,'hero');assert.equal(f.c.state.actors.hero.exhaustion,0);assert.deepEqual(partyCombatView(f.c,f.actors,'hero').actions.map(a=>a.id),['end-order:hazard-first','end-order:effects-first']);
 const restored=JSON.parse(JSON.stringify(f)) as typeof f;partyCombatStep(restored.c,restored.actors,'hero','end-order:'+order,(lo,hi)=>hi===20?10:lo);while(restored.c.window)partyCombatExpire(restored.c,restored.actors,restored.c.window.id,low);assert.equal(restored.c.state.actors.hero.conditions.includes('Paralyzed'),order==='hazard-first');assert.equal(restored.c.state.actors.hero.exhaustion,1);assert.equal(restored.c.hazards!.hero.suffocationExhaustion,1);assert.equal(restored.c.endHazardOrder,undefined);
});
