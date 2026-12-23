import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,sessionAct,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,partyCombatExpire,type PartyCombat} from '../src/party-combat.ts';
import {createClassBalanceAdapter,runTrial} from '../scripts/live-balance.ts';
const high:RNG=(_min,max)=>max,low:RNG=(min)=>min,ten:RNG=(min,max)=>max===20?10:min;
function hero(id:string,cls:ClassId):Session{
 const g=startSession(createGame({heroName:id,setting:'fantasy',tone:'heroic',worldPrompt:'A coastal town',lines:'',veils:'',locale:'en-US',archetype:classToArchetype(cls),classId:cls,strictDnd2024:true},high));
 g.pilot!.sheet=buildCharacter({classId:cls,level:5});g.hero.level=5;g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.hero.stats={...g.pilot!.sheet.abilities};return g;
}
function party(prepared?:string[]){const actors={w:hero('Wizard','wizard'),f:hero('Fighter','fighter')};actors.w.pilot!.sheet.abilities.dex=20;actors.w.hero.stats.dex=20;actors.f.pilot!.sheet.abilities.dex=8;actors.f.hero.stats.dex=8;if(prepared)Object.assign(actors.w,{partySpellLoadout:{wizard:prepared}});return {actors,c:beginPartyCombat(actors,ten)};}
function until(c:PartyCombat,actors:Record<string,Session>,predicate:()=>boolean,rng:RNG=ten){
 for(let step=0;step<40;step++){
  if(predicate())return;
  if(c.window){const id=c.window.id;assert.equal(partyCombatExpire(c,actors,id,rng),true);}
  else{const actor=partyCombatView(c,actors,Object.keys(actors)[0]).active;assert.ok(actor);partyCombatStep(c,actors,actor,'end-turn',rng);}
 }
 assert.fail('The real encounter did not reach the expected state');
}
const declaration='ready-spell:attack:npc-guard:magic-missile:npc-guard';

test('readied spell pays now, holds concentration, then releases after the actual trigger for one Reaction',()=>{
 const {actors,c}=party(),slots=c.profiles.w.standardSlots[0],enemyHP=c.state.actors['npc-guard'].hp;
 assert.ok(partyCombatView(c,actors,'w').actions.some(a=>a.id===declaration));
 let draws=0;partyCombatStep(c,actors,'w',declaration,(min,max)=>{draws++;return ten(min,max);});
 assert.equal(draws,0,'Preparation casts and pays but does not roll the held spell damage');
 assert.equal(c.state.ledger.action,'Ready');assert.equal(c.profiles.w.standardSlots[0],slots-1);
 assert.equal(c.state.actors.w.concentrating,'ready:magic-missile');assert.equal(c.state.actors.w.reactionAvailable,true);
 assert.equal(c.state.actors['npc-guard'].hp,enemyHP);
 assert.equal(partyCombatView(c,actors,'f').self.readiedSpell,null,'Only the owner gets its held spell details');
 partyCombatStep(c,actors,'w','end-turn',ten);
 until(c,actors,()=>c.window?.trigger==='ready_trigger');
 assert.equal(c.state.windows.at(-1)?.timing,'after');
 assert.ok(actors.w.hero.hp<actors.w.hero.maxHp,'The triggering enemy attack has completed before the Ready choice');
 const restored=JSON.parse(JSON.stringify(c)) as PartyCombat;
 partyCombatStep(restored,actors,'w','ready',ten);
 assert.equal(restored.profiles.w.standardSlots[0],slots-1,'Release must not expend another spell slot');
 assert.equal(restored.state.actors['npc-guard'].hp,enemyHP-6);
 assert.equal(restored.state.actors.w.reactionAvailable,false);
 assert.equal(restored.state.actors.w.readied,null);assert.equal(restored.state.actors.w.concentrating,null);
 assert.equal(restored.state.events.filter(e=>e.actorId==='w'&&e.kind==='readied-spell-release').length,1);
 assert.throws(()=>partyCombatStep(restored,actors,'w','ready',ten));
});

test('readied spell expires at its next own turn, retaining its preparation cost',()=>{
 const {actors,c}=party(),slots=c.profiles.w.standardSlots[0];
 partyCombatStep(c,actors,'w','ready-spell:attack:npc-mage:magic-missile:npc-guard',ten);
 const turn=c.state.turn;partyCombatStep(c,actors,'w','end-turn',ten);
 until(c,actors,()=>c.state.turn>turn&&partyCombatView(c,actors,'w').active==='w');
 assert.equal(c.state.actors.w.readied,null);assert.equal(c.state.actors.w.concentrating,null);
 assert.equal(c.readiedSpells?.w,undefined);assert.equal(c.profiles.w.standardSlots[0],slots-1);
});

test('actual damage can dissipate a held spell without refunding its paid slot',()=>{
 const {actors,c}=party(),slots=c.profiles.w.standardSlots[0];
 partyCombatStep(c,actors,'w',declaration,ten);
 const turn=c.state.turn;partyCombatStep(c,actors,'w','end-turn',low);
 until(c,actors,()=>c.state.turn>turn&&partyCombatView(c,actors,'w').active==='f',low);
 assert.ok(actors.w.hero.hp<actors.w.hero.maxHp);
 assert.equal(c.state.actors.w.readied,null);assert.equal(c.state.actors.w.concentrating,null);
 assert.equal(c.readiedSpells?.w,undefined);assert.equal(c.profiles.w.standardSlots[0],slots-1);
 assert.equal(c.state.events.filter(e=>e.actorId==='w'&&e.kind==='readied-spell-release').length,0);
});

test('Counterspell interrupts preparation through the real cast queue and retains the original slot',()=>{
 const {actors}=party(),c=beginPartyCombat(actors,ten,{mageProfile:'gate-protective-v1'}),slots=c.profiles.w.standardSlots[0];
 partyCombatStep(c,actors,'w',declaration,low);
 assert.equal(c.state.ledger.action,'Ready');assert.equal(c.profiles.w.standardSlots[0],slots);
 assert.equal(c.state.actors.w.readied,null);assert.equal(c.state.actors.w.concentrating,null);
 assert.equal(c.readiedSpells?.w,undefined);
 assert.ok(c.log.some(line=>line.includes('Counterspell: interrupted')));
});

test('Ready movement uses its Reaction and actual grid/OA queue without spending the active actor movement',()=>{
 const {actors,c}=party();
 partyCombatStep(c,actors,'w','ready-move:attack:npc-guard',ten);partyCombatStep(c,actors,'w','end-turn',ten);
 until(c,actors,()=>c.window?.trigger==='ready_trigger');
 const before=c.positions.w,active=c.state.initiative[c.state.activeIndex].actorId,movement=c.state.ledger.movementSpent;
 const action=partyCombatView(c,actors,'w').actions.find(a=>a.id==='ready-move:-5');assert.ok(action);
 partyCombatStep(c,actors,'w',action.id,ten);
 while(c.window)partyCombatExpire(c,actors,c.window.id,ten);
 assert.equal(c.positions.w,before-5);
 assert.equal(c.state.actors.w.reactionAvailable,false);
 if(c.state.initiative[c.state.activeIndex].actorId===active)assert.equal(c.state.ledger.movementSpent,movement);
 assert.ok(c.state.events.some(e=>e.actorId==='w'&&e.kind==='reaction'&&(e.detail as {kind:string}).kind==='ready'));
});

function soloReady(){
 const adapter=createClassBalanceAdapter('fighter',5,'moderate',true,true);let g=adapter.create(high);
 g=sessionAct(g,'move',undefined,low);g=sessionAct(g,'ready',undefined,low);
 assert.equal(g.readyDeclaration,true);assert.equal(g.classCombat?.normalActions,1);
 g=sessionAct(g,'ready:after-main',undefined,low);
 assert.equal(g.classCombat?.normalActions,0);assert.equal(g.reactionUsed,false);
 g=sessionAct(g,'class:end-turn',undefined,low);
 assert.ok(g.soloReadyWindow);return {adapter,g};
}

test('solo Ready declares its trigger and awaits release after enemy action; one attack uses the usual pending roll',()=>{
 const {g:initial}=soloReady();let g=initial;
 assert.equal(g.pending,undefined);assert.equal(g.reactionUsed,false);
 const enemyHP=g.enemy!.hp,round=g.enemy!.round;
 g=sessionAct(JSON.parse(JSON.stringify(g)),'ready-release',undefined,low);
 assert.equal(g.pending?.kind,'readied-attack');assert.equal(g.pending?.weaponSequence?.remaining,0);
 assert.equal(g.enemy!.hp,enemyHP);assert.equal(g.reactionUsed,true);
 g=sessionAct(g,'roll',undefined,low);
 assert.equal(g.pending,undefined);assert.equal(g.enemy!.round,round+1);
 assert.equal(g.hero.hp,initial.hero.hp,'The enemy action must not execute again after resolving the reaction');
 assert.equal(g.soloReadied,undefined);
});

test('solo ignoring the trigger preserves Reaction and expires readiness at next own turn',()=>{
 const {g:initial}=soloReady();const g=sessionAct(initial,'ready-ignore',undefined,low);
 assert.equal(g.reactionUsed,false);assert.equal(g.soloReadied,undefined);assert.equal(g.soloReadyWindow,undefined);
 assert.equal(g.enemy!.round,initial.enemy!.round+1);
 assert.equal(g.hero.hp,initial.hero.hp);
});

test('the actual trial controller explicitly resolves new solo Ready decisions',()=>{
 const {adapter,g}=soloReady();const result=runTrial({...adapter,create:rng=>{rng(1,20);return structuredClone(g);}},101,'live',300);
 assert.ok(['won','lost','diversion'].includes(result.status),result.reason);
 assert.ok(result.actions['ready-release']>0||result.actions['ready-ignore']>0);
});


test('ignoring a party trigger preserves the held spell and Reaction until its own expiry',()=>{
 const {actors,c}=party(),slots=c.profiles.w.standardSlots[0],enemyHP=c.state.actors['npc-guard'].hp;
 partyCombatStep(c,actors,'w',declaration,ten);partyCombatStep(c,actors,'w','end-turn',ten);
 until(c,actors,()=>c.window?.trigger==='ready_trigger');
 partyCombatStep(c,actors,'w','decline',ten);
 assert.equal(c.state.actors.w.reactionAvailable,true);assert.equal(c.state.actors.w.concentrating,'ready:magic-missile');
 assert.ok(c.state.actors.w.readied);assert.equal(c.state.actors['npc-guard'].hp,enemyHP);assert.equal(c.profiles.w.standardSlots[0],slots-1);
});

test('releasing a readied concentration spell establishes its real ongoing effect',()=>{
 const {actors,c}=party(['fire-bolt','magic-missile','hold-person','shield']);
 const action='ready-spell:attack:npc-guard:hold-person:npc-guard';
 assert.ok(partyCombatView(c,actors,'w').actions.some(a=>a.id===action));
 partyCombatStep(c,actors,'w',action,ten);partyCombatStep(c,actors,'w','end-turn',ten);
 until(c,actors,()=>c.window?.trigger==='ready_trigger');
 partyCombatStep(c,actors,'w','ready',low);
 assert.match(c.state.actors.w.concentrating!,/^spell:w:/);
 assert.ok(c.state.actors['npc-guard'].conditions.includes('Paralyzed'));
 assert.equal(c.state.actors.w.readied,null);assert.equal(c.readiedSpells?.w,undefined);
 assert.ok(c.spellEffects?.some(e=>e.sourceId==='w'&&e.spellId==='hold-person'&&e.concentration));
});

test('a readied cantrip still requires holding Concentration but spends no spell slot',()=>{
 const {actors,c}=party(),slots=structuredClone(c.profiles.w.standardSlots);
 const action='ready-spell:attack:npc-guard:fire-bolt:npc-guard';
 partyCombatStep(c,actors,'w',action,ten);
 assert.equal(c.state.ledger.action,'Ready');assert.equal(c.state.actors.w.concentrating,'ready:fire-bolt');
 assert.deepEqual(c.profiles.w.standardSlots,slots);assert.equal(c.readiedSpells?.w.slotLevel,0);
});
