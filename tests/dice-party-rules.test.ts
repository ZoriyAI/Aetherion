import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatExpire,partyCombatView,type PartyCombat} from '../src/party-combat.ts';
import {hydratePartyGrid} from '../src/party-grid.ts';
import type {PartyMagicSession} from '../src/party-spells.ts';
import type {DamageDefense} from '../packages/rules-engine/damage.ts';

const low:RNG=lo=>lo;
const json=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
function hero(name:string,cls:ClassId='wizard',level=5):PartyMagicSession{
 const g=startSession(createGame({heroName:name,setting:'fantasy',tone:'heroic',worldPrompt:'City',lines:'',veils:'',locale:'en-US',archetype:classToArchetype(cls),classId:cls},low)) as PartyMagicSession;
 g.pilot!.sheet=buildCharacter({classId:cls,level});g.hero.level=level;g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.tempHP=0;
 if(cls==='wizard')g.partySpellLoadout={wizard:['fire-bolt','shield','fireball','burning-hands','shatter']};
 return g;
}
function place(c:PartyCombat,id:string,x:number,y=0,z=0){const scene=hydratePartyGrid(c);Object.assign(scene.tokens[id],{x,y,z});c.positions[id]=x;hydratePartyGrid(c);}
function fixture(cls:ClassId='wizard'){
 const actors={hero:hero('Hero',cls),ally:hero('Ally','fighter')};actors.hero.pilot!.sheet.abilities.dex=30;
 const c=beginPartyCombat(actors,low);assert.equal(partyCombatView(c,actors,'hero').active,'hero');
 for(const a of Object.values(c.state.actors)){a.hp=a.maxHp=500;a.reactionAvailable=false;}
 place(c,'hero',0);place(c,'ally',-30,30);place(c,'npc-guard',20);place(c,'npc-mage',60,30);
 return {c,actors};
}
function cover(c:PartyCombat,degree:'half'|'three_quarters'|'total'){
 c.tacticalScene!.obstacles=[{id:'screen',kind:'wall',x:10,y:0,widthFt:5,heightFt:5,cover:degree,blocksLineOfEffect:degree==='total'}];
}
function bow(c:PartyCombat,actors:Record<string,Session>){
 actors.hero.pilot!.sheet.equipment={armor:null,shield:false,weapon:'longbow',hands:2};
 c.profiles.hero.weapon={name:'Longbow',count:1,sides:8,flat:3,bonus:5,range:150,longRange:600,type:'piercing',ranged:true};c.weaponsStowed=[];
}
for(const action of ['attack:npc-guard','cast:fire-bolt:npc-guard'])for(const degree of ['half','three_quarters'] as const)test(`P0-04 ${degree} AC applies to ${action} at both threshold edges`,()=>{
 for(const hits of [false,true]){
  const {c,actors}=fixture();if(action.startsWith('attack:'))bow(c,actors);cover(c,degree);c.profiles['npc-guard'].ac=12;
  const bonus=action.startsWith('attack:')?c.profiles.hero.weapon.bonus:c.profiles.hero.spells['fire-bolt'].bonus;
  const face=12+(degree==='half'?2:5)-bonus-(hits?0:1);let dice=0;
  partyCombatStep(c,actors,'hero',action,(lo,hi)=>{if(hi===20)return face;dice++;return lo;});
  assert.equal(c.lastRoll?.success,hits);assert.equal(c.state.actors['npc-guard'].hp<500,hits);assert.equal(dice>0,hits);
 }
});
for(const action of ['attack:npc-guard','throw:npc-guard','cast:fire-bolt:npc-guard','cast:magic-missile:npc-guard'])test(`P0-04 Total Cover rejects ${action} without mutation or roll`,()=>{
 const {c,actors}=fixture();bow(c,actors);c.profiles.hero.dagger={...c.profiles.hero.weapon,range:20,longRange:60};
 c.profiles.hero.spells['magic-missile']={classId:'wizard',ability:'int',bonus:6,dc:14};cover(c,'total');
 assert.ok(!partyCombatView(c,actors,'hero').actions.some(a=>a.id===action));
 const before=structuredClone({c,actors});assert.throws(()=>partyCombatStep(c,actors,'hero',action,()=>{throw new Error('No roll allowed')}));assert.deepEqual({c,actors},before);
});
test('P0-04 post-Shield resolution preserves partial-cover AC and committed attack face across JSON',()=>{
 const {c,actors}=fixture();cover(c,'half');c.profiles['npc-guard'].ac=12;
 c.profiles['npc-guard'].spells.shield={classId:'wizard',ability:'int',bonus:6,dc:14};c.profiles['npc-guard'].standardSlots=[2];c.state.actors['npc-guard'].reactionFeatures=['shield'];c.state.actors['npc-guard'].reactionAvailable=true;
 let d20=0,damage=0;partyCombatStep(c,actors,'hero','cast:fire-bolt:npc-guard',(lo,hi)=>{if(hi===20){d20++;return 12;}damage++;return lo;});
 // 12 + 6 = 18 hits cover AC14, then misses Shield+cover AC19.
 assert.equal(c.lastRoll?.face,12);assert.equal(c.lastRoll?.success,false);assert.equal(c.state.actors['npc-guard'].hp,500);assert.equal(c.profiles['npc-guard'].standardSlots[0],1);assert.equal(d20,1);assert.equal(damage,0);assert.equal(c.state.actors['npc-guard'].reactionAvailable,false);
 const restored=json(c);assert.deepEqual(restored.lastRoll,c.lastRoll);assert.ok(!JSON.stringify(partyCombatView(c,actors,'hero')).includes('standardSlots'));
});
test('P0-04 natural20 ignores partial-cover AC but never makes a total-cover target legal',()=>{
 const {c,actors}=fixture();cover(c,'three_quarters');c.profiles['npc-guard'].ac=100;
 let dice=0;partyCombatStep(c,actors,'hero','cast:fire-bolt:npc-guard',(lo,hi)=>{if(hi===20)return 20;dice++;return 1;});
 assert.equal(c.state.actors['npc-guard'].hp,496);assert.equal(dice,4);assert.equal(c.lastRoll?.success,true);
});
function blast(){const f=fixture();place(f.c,'hero',-30,-30);place(f.c,'ally',5,10);place(f.c,'npc-guard',10,0);place(f.c,'npc-mage',15,10);for(const id of ['ally','npc-guard','npc-mage'])f.c.profiles[id].saves.dex=0;return f;}
const fireball='cast:fireball:point=0,0,0';
for(const [name,defenses,success,evasion,expected] of [
 ['save after flat reduction',{flatReductions:{fire:1}},true,false,11],
 ['resistance then vulnerability',{resistances:['fire'],vulnerabilities:['fire']},false,false,22],
 ['flat save resistance vulnerability',{flatReductions:{fire:1},resistances:['fire'],vulnerabilities:['fire']},true,false,10],
 ['immunity before signed bonus',{immunities:['fire'],flatModifiers:{fire:20}},false,false,0],
 ['Evasion failure after flat',{flatReductions:{fire:1},resistances:['fire'],vulnerabilities:['fire']},false,true,10],
 ['Evasion success',{flatReductions:{fire:1},vulnerabilities:['fire']},true,true,0],
] as [string,DamageDefense,boolean,boolean,number][])test(`P0-04 shared Fireball pipeline: ${name}`,()=>{
 const {c,actors}=blast();Object.assign(c.profiles['npc-guard'],defenses,{evasion});c.profiles['npc-guard'].saves.dex=success?30:-30;
 let damageDice=0,saves=0;partyCombatStep(c,actors,'hero',fireball,(lo,hi)=>{if(hi===6){damageDice++;return damageDice===8?2:3;}if(hi===20){saves++;return 10;}return lo;});
 assert.equal(damageDice,8);assert.equal(saves,3);assert.equal(500-c.state.actors['npc-guard'].hp,expected);assert.equal(500-c.state.actors['npc-mage'].hp,23);
});
test('P0-04 final AoE damage consumes temporary HP before HP and uses final damage for concentration',()=>{
 const {c,actors}=blast();actors.ally.tempHP=7;c.state.actors.ally.concentrating='test';
 c.profiles.ally.flatReductions={fire:1};c.profiles.ally.resistances=['fire'];c.profiles.ally.vulnerabilities=['fire'];c.profiles.ally.saves.dex=30;c.profiles.ally.saves.con=0;
 let six=0,d20=0;partyCombatStep(c,actors,'hero',fireball,(lo,hi)=>{if(hi===6)return ++six===8?2:3;if(hi===20){d20++;return d20<=3?10:9;}return lo;});
 assert.equal(actors.ally.tempHP,0);assert.equal(c.state.actors.ally.hp,497);assert.equal(c.state.actors.ally.concentrating,null);assert.equal(d20,4);assert.ok(c.log.some(s=>s.includes('CON 9+0 = 9 / DC 10')));
});
test('P0-04 Burning Hands uses canonical raw damage, DEX cover and shared roll; total cover excludes target',()=>{
 for(const degree of ['half','three_quarters','total'] as const){
  const {c,actors}=fixture();place(c,'npc-guard',15);cover(c,degree);c.profiles['npc-guard'].saves.dex=0;c.profiles['npc-guard'].flatReductions={fire:1};
  let dice=0;const action='cast:burning-hands:dir=1';
  if(degree==='total'){assert.ok(!partyCombatView(c,actors,'hero').actions.some(a=>a.id===action));continue;}
  const dc=c.profiles.hero.spells['burning-hands'].dc;
  partyCombatStep(c,actors,'hero',action,(lo,hi)=>hi===20?dc-3:hi===6?(++dice===3?1:3):lo);
  assert.equal(dice,3);assert.equal(500-c.state.actors['npc-guard'].hp,degree==='half'?6:3);
 }
});
test('P0-04 no-half successful saves suppress damage even with flat damage modifiers',()=>{
 const {c,actors}=fixture('cleric');actors.hero.pilot!.sheet.equipment!.weapon=null;c.weaponsStowed=['hero'];
 c.profiles.hero.spells['sacred-flame']={classId:'cleric',ability:'wis',bonus:6,dc:14};c.profiles['npc-guard'].saves.dex=30;c.profiles['npc-guard'].flatModifiers={radiant:99};
 partyCombatStep(c,actors,'hero','cast:sacred-flame:npc-guard',low);assert.equal(c.state.actors['npc-guard'].hp,500);assert.equal(c.lastRoll?.kind,'saving-throw');
});
function rogue(){
 const f=fixture('rogue');place(f.c,'npc-guard',5);place(f.c,'ally',5,5);
 Object.assign(f.c.profiles.hero.weapon,{name:'Shortsword',bonus:5,flat:3,count:1,sides:6,range:5,longRange:5,ranged:false});f.c.profiles['npc-guard'].ac=12;return f;
}
const hit:RNG=(lo,hi)=>hi===20?10:lo;
test('earned Sneak Attack is an optional post-hit decision with no Reaction; JSON resume doubles all critical dice only',()=>{
 const {c,actors}=rogue();let twenties=0;
 partyCombatStep(c,actors,'hero','attack:npc-guard',(lo,hi)=>{assert.equal(hi,20,'No damage dice before the choice');twenties++;return 20;});
 assert.equal(c.window?.trigger,'sneak_attack');assert.equal(c.state.actors['npc-guard'].hp,500);assert.equal(c.lastRoll?.success,true);assert.equal(twenties,1);
 const view=partyCombatView(c,actors,'hero');assert.equal(view.window?.kind,'decision');assert.equal(view.window?.consumesReaction,false);assert.ok(view.actions.some(a=>a.id==='sneak-attack'));
 const restored=json({c,actors}),window=c.window!.id;let damageDice=0;
 partyCombatStep(restored.c,restored.actors,'hero','sneak-attack',(lo,hi)=>{assert.equal(hi,6,'Original d20 must not reroll');damageDice++;return 1;});
 assert.equal(damageDice,8,'2 weapon dice + 6 Rogue5 Sneak Attack dice');assert.equal(restored.c.state.actors['npc-guard'].hp,489);assert.equal(restored.c.state.actors.hero.reactionAvailable,false,'Already spent Reaction is not required');assert.equal(restored.c.sneakAttackUsed!.hero,restored.c.state.turn);
 assert.equal(restored.c.lastRoll?.face,20);assert.equal(partyCombatExpire(restored.c,restored.actors,window,low),false);
 assert.equal(restored.c.state.events.filter(e=>e.actorId==='hero'&&e.kind==='reaction').length,0);
});
for(const choice of ['decline','timeout'])test(`Sneak Attack ${choice} preserves this turn eligibility and resolves original weapon damage once`,()=>{
 const {c,actors}=rogue();partyCombatStep(c,actors,'hero','attack:npc-guard',hit);assert.equal(c.window?.trigger,'sneak_attack');
 if(choice==='decline')partyCombatStep(c,actors,'hero','decline',low);else partyCombatExpire(c,actors,c.window!.id,low);
 assert.equal(c.state.actors['npc-guard'].hp,496);assert.equal(c.sneakAttackUsed?.hero,undefined);assert.equal(c.lastRoll?.face,10);
 // Isolated additional attack allowance exercises the actual reducer's same-turn guard.
 c.state.ledger.attacksRemaining=1;partyCombatStep(c,actors,'hero','attack:npc-guard',hit);assert.equal(c.window?.trigger,'sneak_attack');
 partyCombatStep(c,actors,'hero','sneak-attack',low);assert.equal(c.state.actors['npc-guard'].hp,489);assert.equal(c.sneakAttackUsed?.hero,c.state.turn);
 c.state.ledger.attacksRemaining=1;partyCombatStep(c,actors,'hero','attack:npc-guard',hit);assert.equal(c.window,undefined);assert.equal(c.state.actors['npc-guard'].hp,485);
});
test('Sneak Attack refreshes on another creature turn and preserves real Opportunity Attack Reaction expenditure',()=>{
 const {c,actors}=rogue();c.state.actors.hero.reactionAvailable=true;actors.ally.pilot!.sheet.abilities.dex=29;
 partyCombatStep(c,actors,'hero','attack:npc-guard',hit);partyCombatStep(c,actors,'hero','sneak-attack',low);const used=c.sneakAttackUsed!.hero;
 partyCombatStep(c,actors,'hero','end-turn',low);
 // End the second PC turn. Guard approaches the Rogue then retreats: the normal NPC policy supplies the trigger.
 partyCombatStep(c,actors,'ally','end-turn',hit);
 assert.equal(c.window?.trigger,'opportunity_attack');assert.ok(c.window?.eligible.includes('hero'));assert.ok(c.state.turn>used);
 partyCombatStep(c,actors,'hero','opportunity',hit);assert.equal(c.window?.trigger,'sneak_attack');assert.equal(c.state.actors.hero.reactionAvailable,false);
 partyCombatStep(c,actors,'hero','sneak-attack',low);assert.equal(c.sneakAttackUsed!.hero,c.state.turn);
});
for(const scenario of ['no-ally','ally-incapacitated','disadvantage','wrong-weapon','miss','spell'])test(`Sneak Attack is not granted for ${scenario}`,()=>{
 const {c,actors}=rogue();
 if(scenario==='no-ally')place(c,'ally',-30,30);
 if(scenario==='ally-incapacitated')c.state.actors.ally.conditions=['Incapacitated'];
 if(scenario==='disadvantage')c.state.actors.hero.conditions=['Poisoned'];
 if(scenario==='wrong-weapon'){actors.hero.pilot!.sheet.equipment!.weapon='spear';c.profiles.hero.weapon.name='Spear';}
 if(scenario==='spell')c.profiles.hero.spells['fire-bolt']={classId:'wizard',ability:'int',bonus:6,dc:14};
 partyCombatStep(c,actors,'hero',scenario==='spell'?'cast:fire-bolt:npc-guard':'attack:npc-guard',scenario==='miss'?low:hit);
 assert.equal(c.window,undefined);assert.equal(c.sneakAttackUsed?.hero,undefined);
});
test('Sneak Attack uses captured hidden Advantage before Hide ends, and Advantage cancels Disadvantage before ally eligibility',()=>{
 for(const poisoned of [false,true]){
  const {c,actors}=rogue();place(c,'ally',-30,30);c.state.actors.hero.conditions=poisoned?['Invisible','Poisoned']:['Invisible'];c.state.actors.hero.hidden={dc:15,grantsInvisible:true};
  let d20=0;partyCombatStep(c,actors,'hero','attack:npc-guard',(lo,hi)=>{if(hi===20){d20++;return 10;}return lo;});
  assert.ok(!c.state.actors.hero.conditions.includes('Invisible'));assert.equal(d20,poisoned?1:2);assert.equal(c.window?.trigger,poisoned?undefined:'sneak_attack');
 }
});

import {sharedNarration} from '../web/shared-narration.js';
import {tableText} from '../web/shared-locale.js';
for(const locale of ['ru-RU','en-US'])test(`Sneak Attack decision narration uses canonical ${locale} copy and never offers a Reaction`,()=>{
 const {c,actors}=rogue();partyCombatStep(c,actors,'hero','attack:npc-guard',hit);
 const choice=partyCombatView(c,actors,'hero').window!;
 const room={phase:'combat',gm:'',turn_floor:'hero',seats:[{seat_index:1,player_id:'hero',hero_name:'Hero'}],combat:{turn:c.state.turn},reactions:[{seat:1,window_id:choice.id,trigger:choice.trigger,kind:choice.kind,options:choice.options}]};
 const speech=sharedNarration(room,{...room,reactions:[]},locale).text;
 assert.ok(speech.includes(tableText(locale,'SneakAttackDecisionTitle')));assert.ok(speech.includes(tableText(locale,'SneakAttackHelp')));assert.ok(speech.includes(tableText(locale,'SneakAttackUse',{Dice:3})));
 assert.ok(!speech.includes(tableText(locale,'RespondPrompt',{HeroName:'Hero'})));assert.ok(!speech.includes(tableText(locale,'ReactionWindow')));
});
