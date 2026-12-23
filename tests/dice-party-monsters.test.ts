import test from 'node:test';import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';import {startSession} from '../src/session.ts';import {buildCharacter} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatExpire,partyCombatView,type PartyCombat} from '../src/party-combat.ts';
import {attachPartyMonster,restPartyMonsters,SRD_MAGE_CAPABILITIES} from '../src/party-monsters.ts';import type {IMonsterStatblock} from '../packages/rules-engine/events.ts';import type {PartyWeapon} from '../src/party-combat-rules.ts';
const low:RNG=lo=>lo,ten:RNG=(lo,hi)=>hi===20?10:lo;
function fixture(profile?:'gate-protective-v1'|'srd52-mage'){
 const g=startSession(createGame({heroName:'Mage QA',archetype:'CASTER',classId:'wizard',locale:'en-US',strictDnd2024:true,setting:'fantasy',tone:'heroic',worldPrompt:'City',lines:'',veils:''},low));g.pilot!.sheet=buildCharacter({classId:'wizard',level:5});g.pilot!.sheet.abilities.dex=30;g.hero.hp=g.hero.maxHp=500;g.hero.level=5;g.tempHP=0;
 const actors={hero:g},c=beginPartyCombat(actors,low,profile?{mageProfile:profile}:{});c.profiles.hero.conSave=-30;return {c,actors};
}
function next(f:ReturnType<typeof fixture>){partyCombatStep(f.c,f.actors,'hero','end-turn',low);for(let i=0;i<20&&f.c.window;i++)partyCombatExpire(f.c,f.actors,f.c.window.id,low);assert.equal(partyCombatView(f.c,f.actors,'hero').active,'hero');}
test('explicit gate keeps32HP/AC12, CR6 Mage has81HP/AC15 and no invented recharge/legendary',()=>{
 const gate=fixture('gate-protective-v1'),full=fixture('srd52-mage'),old=fixture();assert.equal(gate.c.state.actors['npc-mage'].maxHp,32);assert.equal(gate.c.profiles['npc-mage'].ac,12);assert.equal(full.c.state.actors['npc-mage'].maxHp,81);assert.equal(full.c.profiles['npc-mage'].ac,15);assert.equal(full.c.monsters!['npc-mage'].block.source,'SRD5.2 p302 Mage CR6');assert.equal(full.c.monsters!['npc-mage'].block.legendary,undefined);assert.equal(full.c.monsters!['npc-mage'].block.actions.some(a=>a.recharge),false);assert.equal(old.c.profiles['npc-mage'].protectiveMagic,undefined);assert.deepEqual(old.c.state.actors['npc-mage'].reactionFeatures,[]);assert.ok(SRD_MAGE_CAPABILITIES.unavailable.includes('Misty Step 3/day'));
});
test('Protective Magic shares exactly3 slotless uses across Counterspell and Shield, persists JSON and recharges only after long rest',()=>{
 let f=fixture('gate-protective-v1');const slots=[...f.c.profiles['npc-mage'].standardSlots];
 for(let n=0;n<2;n++){f.c.state.actors.hero.reactionAvailable=false;partyCombatStep(f.c,f.actors,'hero','cast:fire-bolt:npc-guard',low);assert.equal(f.c.profiles['npc-mage'].protectiveMagic!.remaining,2-n);assert.deepEqual(f.c.profiles['npc-mage'].standardSlots,slots.map((v,i)=>i===0?v-n:v));next(f);}
 f=JSON.parse(JSON.stringify(f));f.c.state.actors.hero.reactionAvailable=false;f.c.state.actors['npc-mage'].reactionFeatures=['shield'];const before=[...f.c.profiles['npc-mage'].standardSlots],hp=f.c.state.actors['npc-mage'].hp;
 partyCombatStep(f.c,f.actors,'hero','cast:fire-bolt:npc-mage',ten);assert.equal(f.c.profiles['npc-mage'].protectiveMagic!.remaining,0);assert.deepEqual(f.c.profiles['npc-mage'].standardSlots,before);assert.equal(f.c.state.actors['npc-mage'].hp,hp);assert.equal(f.c.lastRoll?.success,false);
 restPartyMonsters(f.c,'short',low);assert.equal(f.c.profiles['npc-mage'].protectiveMagic!.remaining,0);restPartyMonsters(f.c,'long',low);assert.equal(f.c.profiles['npc-mage'].protectiveMagic!.remaining,3);
});
test('slotless Protective Magic works after an NPC slot expenditure and retains its cost if Counterspelled',()=>{
 const f=fixture('gate-protective-v1');f.c.profiles['npc-mage'].standardSlots=[];f.c.state.slotSpentBy.push('npc-mage');f.c.state.actors['npc-mage'].reactionFeatures=['shield'];f.c.profiles['npc-mage'].conSave=-30;f.c.profiles.hero.spells.counterspell={classId:'wizard',ability:'int',bonus:6,dc:14};f.c.state.actors.hero.reactionFeatures.push('counterspell');
 partyCombatStep(f.c,f.actors,'hero','cast:fire-bolt:npc-mage',ten);assert.equal(f.c.window?.trigger,'spell_cast');assert.equal(f.c.profiles['npc-mage'].protectiveMagic!.remaining,2);const restored=JSON.parse(JSON.stringify(f));partyCombatStep(restored.c,restored.actors,'hero','counterspell',low);assert.equal(restored.c.profiles['npc-mage'].protectiveMagic!.remaining,2);assert.ok(!restored.c.shields.includes('npc-mage'));assert.ok(restored.c.state.actors['npc-mage'].hp<32);assert.equal(restored.c.lastRoll?.face,10);
});
test('legacy explicitly granted reaction spell profiles retain ordinary slot payment without receiving a pool',()=>{
 const f=fixture();f.c.state.actors.hero.reactionAvailable=false;f.c.profiles['npc-mage'].spells.counterspell={classId:'wizard',ability:'int',bonus:6,dc:14};f.c.state.actors['npc-mage'].reactionFeatures=['counterspell'];const before=f.c.profiles['npc-mage'].standardSlots[2];partyCombatStep(f.c,f.actors,'hero','cast:fire-bolt:npc-guard',low);assert.equal(f.c.profiles['npc-mage'].standardSlots[2],before-1);assert.equal(f.c.profiles['npc-mage'].protectiveMagic,undefined);
});
test('SRD Mage actually executes three separate Arcane Burst attacks through Multiattack with3d8+3 each',()=>{
 const f=fixture('srd52-mage');f.c.profiles['npc-guard'].weapon.bonus=-100;f.c.state.actors.hero.reactionAvailable=false;f.c.state.actors['npc-mage'].reactionAvailable=false;f.c.profiles['npc-mage'].protectiveMagic!.remaining=0;f.c.profiles.hero.ac=1;let d8=0;
 partyCombatStep(f.c,f.actors,'hero','end-turn',(lo,hi)=>{if(hi===8){d8++;return 1;}return hi===20?10:lo;});while(f.c.window)partyCombatExpire(f.c,f.actors,f.c.window.id,low);
 assert.equal(d8,9);assert.equal(f.c.log.filter(s=>s.includes('Mage → Mage QA: 6 damage')).length,3);assert.equal(f.c.monsters!['npc-mage'].state.lastStartTurn>0,true);assert.equal(f.c.state.events.filter(e=>e.actorId==='npc-mage'&&e.kind==='party-attack-pending').length,3);
});
/** Retained hook fixture only, not shipped content or a grant to either Mage. */
function explicitBlock(id:string):IMonsterStatblock<PartyWeapon>{const weapon:PartyWeapon={name:'Fixture strike',count:1,sides:4,flat:0,bonus:100,range:120,longRange:120,type:'force',ranged:true};return {id,name:'Retained hook fixture',source:'isolated deterministic event adapter fixture',creatureType:'Construct',size:'Medium',armorClass:10,maxHitPoints:100,abilities:{str:10,dex:10,con:10,int:10,wis:10,cha:10},savingThrows:{str:0,dex:0,con:0,int:0,wis:0,cha:0},initiativeBonus:0,speeds:{Walk:30},damageImmunities:[],damageResistances:[],damageVulnerabilities:[],conditionImmunities:[],traits:{},actions:[{id:'strike',name:'Fixture strike',effect:weapon},{id:'charged',name:'Fixture charged strike',effect:weapon,recharge:{minimum:5,maximum:6}}],legendary:{uses:1,actions:[{actionId:'strike',cost:1}]}};}
test('explicit recharge and legendary hooks execute only granted actions at own-start/end-of-other-turn and persist state',()=>{
 const f=fixture();attachPartyMonster(f.c,'npc-mage',explicitBlock('npc-mage'));f.c.state.actors.hero.reactionAvailable=false;f.c.profiles['npc-guard'].weapon.bonus=-100;
 next(f);assert.equal(f.c.monsters!['npc-mage'].state.rechargeReady.charged,false);assert.ok(f.c.monsters!['npc-mage'].state.lastLegendaryWindow>0);const first=f.c.monsters!['npc-mage'].state.lastStartTurn;let d6=0;
 partyCombatStep(f.c,f.actors,'hero','end-turn',(lo,hi)=>{if(hi===6){d6++;return 5;}return hi===20?10:lo;});while(f.c.window)partyCombatExpire(f.c,f.actors,f.c.window.id,low);assert.equal(d6,1);assert.ok(f.c.log.some(s=>s.includes('Recharge d6 = 5')));assert.ok(f.c.monsters!['npc-mage'].state.lastStartTurn>first);assert.equal(f.c.monsters!['npc-mage'].state.rechargeReady.charged,false,'Recharged ability was genuinely used again');assert.deepEqual(JSON.parse(JSON.stringify(f.c)).monsters,f.c.monsters);
});

test('Protective Magic can counter Shield while its own slot-cast Magic Missile is suspended, committing each cost once',()=>{
 const f=fixture('gate-protective-v1');partyCombatStep(f.c,f.actors,'hero','end-turn',low);assert.equal(f.c.window?.trigger,'spell_cast');partyCombatStep(f.c,f.actors,'hero','decline',low);assert.equal(f.c.window?.trigger,'magic_missile');const before=f.c.profiles['npc-mage'].standardSlots[0],heroSlots=f.c.profiles.hero.standardSlots[0];
 const saved=JSON.parse(JSON.stringify(f)) as typeof f;partyCombatStep(saved.c,saved.actors,'hero','shield',low);assert.equal(saved.c.profiles['npc-mage'].protectiveMagic!.remaining,2);assert.equal(saved.c.profiles['npc-mage'].standardSlots[0],before-1);assert.equal(saved.c.profiles.hero.standardSlots[0],heroSlots,'Countered Shield retains its slot');assert.ok(!saved.c.shields.includes('hero'));assert.equal(saved.c.state.events.filter(e=>e.actorId==='npc-mage'&&e.kind==='reaction').length,1);assert.ok(saved.c.state.actors.hero.hp<500);assert.equal(saved.c.casts['npc-mage'],undefined);
});
test('an exhausted Protective Magic pool never falls back to available spell slots or refreshes on own turn',()=>{
 const f=fixture('gate-protective-v1');f.c.profiles['npc-mage'].protectiveMagic!.remaining=0;f.c.state.actors.hero.reactionAvailable=false;const before=[...f.c.profiles['npc-mage'].standardSlots];partyCombatStep(f.c,f.actors,'hero','cast:fire-bolt:npc-mage',ten);assert.equal(f.c.profiles['npc-mage'].protectiveMagic!.remaining,0);assert.deepEqual(f.c.profiles['npc-mage'].standardSlots,before);assert.equal(f.c.state.actors['npc-mage'].hp,30);next(f);assert.equal(f.c.profiles['npc-mage'].protectiveMagic!.remaining,0);
});

test('the own-seat receipt binds Counterspell to the window and distinguishes an interrupted response from a paid cast',()=>{
 for(const canCounter of [true,false]){
  const f=fixture('gate-protective-v1');
  if(!canCounter)f.c.profiles['npc-mage'].protectiveMagic!.remaining=0;
  partyCombatStep(f.c,f.actors,'hero','end-turn',low);
  assert.equal(f.c.window?.trigger,'spell_cast');
  const windowId=f.c.window!.id;
  const remaining=()=>f.c.profiles.hero.standardSlots.reduce((n,m)=>n+m,0);
  const before=remaining();
  partyCombatStep(f.c,f.actors,'hero','counterspell',low);
  const view=partyCombatView(JSON.parse(JSON.stringify(f.c)),f.actors,'hero');
  assert.equal(view.self.reactionSpell?.windowId,windowId);
  assert.equal(view.self.reactionSpell?.spellId,'counterspell');
  assert.equal(view.self.reactionSpell?.outcome,canCounter?'countered':'resolved');
  assert.equal(before-remaining(),canCounter?0:1);
  assert.ok(view.participants.every(a=>!Object.hasOwn(a,'reactionSpell')));
 }
});
