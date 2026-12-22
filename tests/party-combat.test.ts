import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../src/game.ts';
import type {RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,partyCombatExpire,type PartyCombat} from '../src/party-combat.ts';
function hero(id:string,cls:ClassId='wizard',level=5):Session{
 const g=startSession(createGame({heroName:id,setting:'fantasy',tone:'heroic',worldPrompt:'Город у моря',lines:'',veils:'',locale:'en-US',archetype:classToArchetype(cls),classId:cls},(lo,hi)=>hi));
 g.pilot!.sheet=buildCharacter({classId:cls,level});g.hero.level=level;g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.hero.stats={...g.pilot!.sheet.abilities};g.tempHP=0;g.hero.ac=cls==='wizard'?12:16;
 return g;
}
const low:RNG=(min)=>min;
const high:RNG=(_min,max)=>max;
function copy<T>(v:T):T{return JSON.parse(JSON.stringify(v));}
function toWindow(c:PartyCombat,actors:Record<string,Session>,trigger:string,rng:RNG=low){
 for(let i=0;i<100&&!c.outcome;i++){
  if(c.window?.trigger===trigger)return;
  if(c.window){const id=c.window.id;partyCombatExpire(c,actors,id,rng);}
  else {const active=partyCombatView(c,actors,Object.keys(actors)[0]).active!;partyCombatStep(c,actors,active,'end-turn',rng);}
 }
 assert.fail('No '+trigger+' window');
}
test('initiative uses rolled values and explicit seat tie order; another player cannot spend the turn',()=>{
 const actors={w:hero('Wizard'),f:hero('Fighter','fighter')},c=beginPartyCombat(actors,low);
 const view=partyCombatView(c,actors,'w');assert.ok(view.initiative.every(v=>Number.isInteger(v.total)));
 if(c.window)partyCombatExpire(c,actors,c.window.id,low);
 const active=partyCombatView(c,actors,'w').active!;const other=active==='w'?'f':'w';const before=copy({c,actors});
 assert.throws(()=>partyCombatStep(c,actors,other,'end-turn',low));assert.deepEqual({c,actors},before);
});
test('actual enemy spell opens Counterspell; interruption keeps target slot and spends counterspeller slot and Reaction once',()=>{
 const actors={w:hero('Wizard'),s:hero('Sorcerer','sorcerer')},c=beginPartyCombat(actors,low);toWindow(c,actors,'spell_cast');
 const target=c.queue.find(e=>e.kind==='cast')!.from,beforeTarget=copy(c.profiles[target].standardSlots),before=actors.w.pilot!.sheet.slots.standard[2];
 const id=c.window!.id;assert.ok(partyCombatView(c,actors,'w').window!.options.some(v=>v.id==='counterspell'));
 const restored=copy(c);partyCombatStep(restored,actors,'w','counterspell',low);
 assert.equal(actors.w.pilot!.sheet.slots.standard[2],before-1);assert.equal(actors.w.reactionUsed,true);assert.deepEqual(restored.profiles[target].standardSlots,beforeTarget);
 const saved=copy({restored,actors});assert.equal(partyCombatExpire(restored,actors,id,low),false);assert.deepEqual({restored,actors},saved);
});
test('decline all Counterspell choices resolves same cast once then real Magic Missile offers Shield',()=>{
 const actors={w:hero('Wizard'),s:hero('Sorcerer','sorcerer')},c=beginPartyCombat(actors,low);toWindow(c,actors,'spell_cast');
 const id=c.window!.id,before=copy(actors.w.pilot!.sheet.slots.standard),hp=actors.w.hero.hp;
 partyCombatStep(c,actors,'w','decline',low);assert.equal(c.window?.id,id);assert.deepEqual(actors.w.pilot!.sheet.slots.standard,before);
 partyCombatStep(c,actors,'s','decline',low);assert.equal(c.window?.trigger,'magic_missile');assert.equal(actors.w.hero.hp,hp);
 const shieldId=c.window!.id;partyCombatStep(c,actors,'w','shield',low);assert.equal(actors.w.hero.hp,hp);assert.equal(actors.w.pilot!.sheet.slots.standard[0],before[0]-1);assert.equal(actors.w.reactionUsed,true);
 assert.equal(partyCombatExpire(c,actors,shieldId,low),false);
});
test('failed Counterspell leaves another eligible caster a legal choice; enemy slot commits once after decline',()=>{
 const actors={w:hero('Wizard'),s:hero('Sorcerer','sorcerer')},c=beginPartyCombat(actors,low);toWindow(c,actors,'spell_cast');
 const before=c.profiles['npc-mage'].standardSlots[0];partyCombatStep(c,actors,'w','counterspell',high);assert.equal(c.window?.trigger,'spell_cast');assert.ok(partyCombatView(c,actors,'s').actions.some(v=>v.id==='counterspell'));
 partyCombatStep(c,actors,'s','decline',low);if(c.window)partyCombatExpire(c,actors,c.window.id,low);assert.equal(c.profiles['npc-mage'].standardSlots[0],before-1);
});
test('actual guard retreat pauses movement for Opportunity Attack; decline preserves Reaction, use spends it',()=>{
 const actors={f:hero('Fighter','fighter'),w:hero('Wizard')},c=beginPartyCombat(actors,low);toWindow(c,actors,'opportunity_attack');
 const id=c.window!.id,at=c.positions['npc-guard'];partyCombatStep(c,actors,'f','decline',low);assert.notEqual(c.window?.id,id);assert.equal(c.state.actors.f.reactionAvailable,true);
 partyCombatStep(c,actors,'w','opportunity',low);assert.ok(c.positions['npc-guard']>=at);assert.ok(c.state.events.some(e=>e.actorId==='w'&&e.kind==='reaction'&&(e.detail as {kind:string}).kind==='opportunity'));
});
test('Ready is consumed after real enemy casting finishes and expired at owner next turn',()=>{
 const actors={f:hero('Fighter','fighter'),w:hero('Wizard')};actors.f.pilot!.sheet.equipment={armor:'chain-mail',shield:false,weapon:'dagger',hands:1};const c=beginPartyCombat(actors,low);
 for(let i=0;i<60;i++){
  if(c.window){partyCombatExpire(c,actors,c.window.id,low);continue;}
  const id=partyCombatView(c,actors,'f').active!;if(id==='f')break;partyCombatStep(c,actors,id,'end-turn',low);
 }
 partyCombatStep(c,actors,'f','ready:spell:npc-mage',low);assert.ok(c.state.actors.f.readied);partyCombatStep(c,actors,'f','end-turn',low);
 toWindow(c,actors,'ready_trigger');assert.equal(c.casts['npc-mage'],undefined);assert.ok(c.profiles['npc-mage'].standardSlots[0]<4);
 partyCombatStep(c,actors,'f','ready',low);assert.equal(c.state.actors.f.readied,null);assert.ok(c.state.events.some(e=>e.actorId==='f'&&e.kind==='reaction'&&(e.detail as {kind:string}).kind==='ready'));
});
test('L1 wizard can Shield but cannot Counterspell; fighter gains no spells by role',()=>{
 const actors={w:hero('Wizard','wizard',1),f:hero('Fighter','fighter',1)},c=beginPartyCombat(actors,low);
 assert.ok(c.profiles.w.spells.shield);assert.equal(c.profiles.w.spells.counterspell,undefined);assert.deepEqual(c.profiles.f.spells,{});
});
test('timeout is one-use, no resources charged; complete combat remains JSON roundtrippable',()=>{
 const actors={w:hero('Wizard'),f:hero('Fighter','fighter')};let c=beginPartyCombat(actors,low);toWindow(c,actors,'spell_cast');
 const before=copy(actors.w.pilot!.sheet.slots.standard),id=c.window!.id;c=copy(c);assert.equal(partyCombatExpire(c,actors,id,low),true);assert.deepEqual(actors.w.pilot!.sheet.slots.standard,before);assert.equal(partyCombatExpire(c,actors,id,low),false);
 for(let i=0;i<120&&!c.outcome;i++){
  if(c.window){partyCombatExpire(c,actors,c.window.id,low);continue;}
  const id=partyCombatView(c,actors,'w').active!;const actions=partyCombatView(c,actors,id).actions;const attack=actions.find(a=>a.id.startsWith('throw:'))??actions.find(a=>a.id.startsWith('attack:'));
  partyCombatStep(c,actors,id,attack?.id??actions.find(a=>a.id==='draw-weapon')?.id??'end-turn',high);c=copy(c);
 }
 assert.equal(c.outcome,'won');
});
test('own movement causes actual enemy Opportunity Attack, nested Shield, then one-time movement resumes',()=>{
 const actors={w:hero('Wizard'),f:hero('Fighter','fighter')};actors.w.pilot!.sheet.abilities.dex=20;
 const ten:RNG=(lo,hi)=>hi===20?10:lo;const c=beginPartyCombat(actors,ten);assert.equal(partyCombatView(c,actors,'w').active,'w');
 const hp=actors.w.hero.hp,slots=actors.w.pilot!.sheet.slots.standard[0];partyCombatStep(c,actors,'w','move:-5',ten);
 assert.equal(c.window?.trigger,'attack_hit');assert.equal(c.positions.w,0);assert.equal(c.state.actors['npc-guard'].reactionAvailable,false);
 const restored=copy(c);partyCombatStep(restored,actors,'w','shield',ten);assert.equal(actors.w.hero.hp,hp);assert.equal(restored.positions.w,-5);assert.equal(restored.state.ledger.movementSpent,5);assert.equal(actors.w.pilot!.sheet.slots.standard[0],slots-1);
 assert.equal(restored.state.events.filter(e=>e.kind==='movement'&&e.actorId==='w').length,1);
});
test('death-save natural20 restores 1HP and preserves own turn; stable/dying actors have no attacks',()=>{
 const actors={f:hero('Fighter','fighter'),w:hero('Wizard')};actors.f.pilot!.sheet.abilities.dex=30;actors.f.hero.hp=0;actors.f.hero.conditions=['Unconscious','Prone'];
 const c=beginPartyCombat(actors,high);assert.equal(c.state.actors.f.hp,1);assert.equal(partyCombatView(c,actors,'f').active,'f');assert.deepEqual(c.state.actors.f.death,{success:0,failure:0});assert.ok(partyCombatView(c,actors,'f').actions.some(a=>a.id.startsWith('attack:')));
 const actors2={f:hero('Dying','fighter'),w:hero('Wizard')};actors2.f.pilot!.sheet.abilities.dex=30;actors2.f.hero.hp=0;actors2.f.hero.conditions=['Unconscious','Prone'];const d=beginPartyCombat(actors2,low);
 assert.deepEqual(partyCombatView(d,actors2,'f').actions.map(a=>a.id),['end-turn']);assert.equal(d.state.actors.f.death.failure,2);
});
test('Healing Word is a real 2024 Bonus Action, restores unconscious ally and resets death saves',()=>{
 const actors={c:hero('Cleric','cleric'),f:hero('Fighter','fighter')};actors.c.pilot!.sheet.abilities.dex=30;actors.f.hero.hp=0;actors.f.hero.conditions=['Unconscious','Prone'];actors.f.death={success:1,failure:2};
 const c=beginPartyCombat(actors,low);assert.equal(partyCombatView(c,actors,'c').active,'c');const before=actors.c.pilot!.sheet.slots.standard[0];partyCombatStep(c,actors,'c','cast:healing-word:f',low);
 assert.ok(actors.f.hero.hp>0);assert.deepEqual(actors.f.death,{success:0,failure:0});assert.ok(!actors.f.hero.conditions.includes('Unconscious'));assert.ok(actors.f.hero.conditions.includes('Prone'));assert.equal(c.state.ledger.action,null);assert.equal(c.state.ledger.bonusAction,'healing-word');assert.equal(actors.c.pilot!.sheet.slots.standard[0],before-1);
 assert.ok(!partyCombatView(c,actors,'c').actions.some(a=>a.id.startsWith('cast:cure-wounds')));
});
test('a slot spent on own turn bars Shield on that same turn without removing Reaction',()=>{
 const actors={w:hero('Wizard'),f:hero('Fighter','fighter')};actors.w.pilot!.sheet.abilities.dex=30;
 const ten:RNG=(lo,hi)=>hi===20?10:lo;const c=beginPartyCombat(actors,ten);const slots=actors.w.pilot!.sheet.slots.standard[0];
 partyCombatStep(c,actors,'w','cast:magic-missile:npc-guard',ten);const hp=actors.w.hero.hp;partyCombatStep(c,actors,'w','move:-5',ten);
 assert.equal(c.window,undefined);assert.ok(actors.w.hero.hp<hp);assert.equal(actors.w.pilot!.sheet.slots.standard[0],slots-1);assert.equal(c.state.actors.w.reactionAvailable,true);
});
test('Shield expires exactly at owner next turn start, other participants do not refresh its Reaction',()=>{
 const actors={w:hero('Wizard'),f:hero('Fighter','fighter')};actors.w.pilot!.sheet.abilities.dex=30;
 const ten:RNG=(lo,hi)=>hi===20?10:lo;const c=beginPartyCombat(actors,ten);partyCombatStep(c,actors,'w','move:-5',ten);partyCombatStep(c,actors,'w','shield',ten);assert.ok(c.shields.includes('w'));assert.equal(c.state.actors.w.reactionAvailable,false);
 partyCombatStep(c,actors,'w','end-turn',low);
 for(let i=0;i<50;i++){
  const v=partyCombatView(c,actors,'w');if(v.active==='w'){assert.ok(!c.shields.includes('w'));assert.equal(c.state.actors.w.reactionAvailable,true);return;}
  assert.ok(c.shields.includes('w'));assert.equal(c.state.actors.w.reactionAvailable,false);
  if(c.window)partyCombatExpire(c,actors,c.window.id,low);else partyCombatStep(c,actors,v.active!,'end-turn',low);
 }
 assert.fail('Wizard turn did not resume');
});
test('enemy HP, AC, slots and queued rolls do not leak into public combat view',()=>{
 const actors={w:hero('Wizard')},c=beginPartyCombat(actors,low),v=partyCombatView(c,actors,'w');
 for(const p of v.participants.filter(p=>p.side==='enemy')){assert.equal(Object.hasOwn(p,'hp'),false);assert.equal(Object.hasOwn(p,'maxHp'),false);assert.equal(Object.hasOwn(p,'ac'),false);}
 assert.equal(Object.hasOwn(v,'profiles'),false);assert.equal(Object.hasOwn(v,'queue'),false);assert.equal(Object.hasOwn(v,'casts'),false);
});
test('real low-level enemy OA massive damage follows target actor strict config through canonical damage pipeline',()=>{
 for(const strictDnd2024 of [false,true]){
  const actors={f:hero('Fighter','fighter',1),w:hero('Wizard','wizard',1)};actors.f.config.strictDnd2024=strictDnd2024;actors.f.pilot!.sheet.abilities.dex=30;actors.f.hero.hp=1;
  const c=beginPartyCombat(actors,high);assert.equal(partyCombatView(c,actors,'f').active,'f');partyCombatStep(c,actors,'f','move:-5',high);
  assert.equal(actors.f.hero.hp,0);assert.equal(c.state.actors.f.dead,strictDnd2024);assert.equal(actors.f.death.failure,strictDnd2024?3:0);assert.equal(c.positions.f,0);
 }
});
function bardParty(){
 const actors={b:hero('Bard','bard'),f:hero('Fighter','fighter')};actors.b.pilot!.sheet.abilities.dex=30;actors.f.pilot!.sheet.abilities.dex=20;
 const c=beginPartyCombat(actors,low);assert.equal(partyCombatView(c,actors,'b').active,'b');return {actors,c};
}
test('v16 Bard inspires real ally with Bonus Action and actual tracked class uses, never self',()=>{
 const {actors,c}=bardParty(),before=actors.b.pilot!.sheet.resources['bardic-inspiration'].remaining;
 assert.ok(partyCombatView(c,actors,'b').actions.some(a=>a.id==='inspire:f'));assert.ok(!partyCombatView(c,actors,'b').actions.some(a=>a.id==='inspire:b'));
 partyCombatStep(c,actors,'b','inspire:f',low);assert.equal(actors.b.pilot!.sheet.resources['bardic-inspiration'].remaining,before-1);assert.equal(c.state.ledger.bonusAction,'bardic-inspiration');assert.equal(c.state.ledger.action,null);
 assert.equal(partyCombatView(c,actors,'f').self.bardicInspiration?.sides,8);assert.equal(partyCombatView(c,actors,'f').self.bardicInspiration?.sourceId,'b');
 const snapshot=copy({c,actors});assert.throws(()=>partyCombatStep(c,actors,'b','inspire:f',low));assert.deepEqual({c,actors},snapshot);
});
test('v16 ally opts into Bardic Inspiration only after failed real attack, preserving rolled face and Reaction across JSON restart',()=>{
 const {actors,c}=bardParty();partyCombatStep(c,actors,'b','inspire:f',low);partyCombatStep(c,actors,'b','end-turn',low);
 let d20s=0;const eight:RNG=(lo,hi)=>{if(hi===20)d20s++;return Math.min(8,hi);};
 const hp=c.state.actors['npc-guard'].hp,uses=actors.b.pilot!.sheet.resources['bardic-inspiration'].remaining;
 partyCombatStep(c,actors,'f','attack:npc-guard',eight);assert.equal(c.window?.trigger,'bardic_inspiration');assert.equal(c.state.actors['npc-guard'].hp,hp);assert.equal(d20s,1);assert.equal(partyCombatView(c,actors,'f').lastRoll?.face,8);assert.equal(partyCombatView(c,actors,'f').lastRoll?.success,false);
 assert.equal(partyCombatView(c,actors,'f').window?.consumesReaction,false);assert.equal(partyCombatView(c,actors,'f').window?.kind,'decision');
 const restored=copy(c),reaction=restored.state.actors.f.reactionAvailable;partyCombatStep(restored,actors,'f','bardic-inspiration',eight);
 assert.equal(d20s,1);assert.equal(partyCombatView(restored,actors,'f').lastRoll?.face,8);assert.equal(partyCombatView(restored,actors,'f').lastRoll?.bardicBonus,8);assert.equal(partyCombatView(restored,actors,'f').lastRoll?.success,true);assert.ok(restored.state.actors['npc-guard'].hp<hp);assert.equal(restored.state.actors.f.reactionAvailable,reaction);assert.equal(partyCombatView(restored,actors,'f').self.bardicInspiration,null);assert.equal(actors.b.pilot!.sheet.resources['bardic-inspiration'].remaining,uses);
 assert.throws(()=>partyCombatStep(restored,actors,'f','bardic-inspiration',eight));
});
test('v16 declining or timing out Inspiration preserves the die and reaction and resolves failure once',()=>{
 const {actors,c}=bardParty();partyCombatStep(c,actors,'b','inspire:f',low);partyCombatStep(c,actors,'b','end-turn',low);
 partyCombatStep(c,actors,'f','attack:npc-guard',low);const id=c.window!.id,hp=c.state.actors['npc-guard'].hp;partyCombatExpire(c,actors,id,low);
 assert.equal(partyCombatView(c,actors,'f').self.bardicInspiration?.sides,8);assert.equal(c.state.actors.f.reactionAvailable,true);assert.equal(c.state.actors['npc-guard'].hp,hp);assert.equal(partyCombatExpire(c,actors,id,low),false);
 partyCombatStep(c,actors,'f','attack:npc-guard',low);assert.equal(c.window?.trigger,'bardic_inspiration');partyCombatStep(c,actors,'f','decline',low);assert.equal(partyCombatView(c,actors,'f').self.bardicInspiration?.sides,8);
});
test('v16 Bardic die also permits an unconscious ally to improve failed death save without taking a Reaction',()=>{
 const {actors,c}=bardParty();partyCombatStep(c,actors,'b','inspire:f',low);
 // Retained player state from a prior encounter: a real granted die, now at zero HP.
 actors.f.hero.hp=0;actors.f.hero.conditions=['Unconscious','Prone'];actors.f.pilot!.sheet.abilities.dex=30;actors.b.pilot!.sheet.abilities.dex=10;
 const five:RNG=(lo,hi)=>Math.min(hi,5);const d=beginPartyCombat(actors,five);assert.equal(d.window?.trigger,'bardic_inspiration');assert.deepEqual(d.state.actors.f.death,{success:0,failure:0});
 partyCombatStep(d,actors,'f','bardic-inspiration',(_lo,hi)=>hi);assert.deepEqual(d.state.actors.f.death,{success:1,failure:0});assert.equal(d.state.actors.f.reactionAvailable,true);assert.equal(d.state.actors.f.hp,0);
});
test('v16 cannot stack Bardic dice and cannot inspire an ally who can neither see nor hear the Bard',()=>{
 const {actors,c}=bardParty();c.state.actors.f.conditions=['Blinded','Deafened'];assert.ok(!partyCombatView(c,actors,'b').actions.some(a=>a.id==='inspire:f'));
 c.state.actors.f.conditions=['Deafened'];assert.ok(partyCombatView(c,actors,'b').actions.some(a=>a.id==='inspire:f'));
 partyCombatStep(c,actors,'b','inspire:f',low);partyCombatStep(c,actors,'b','end-turn',low);
 for(let i=0;i<30;i++){const active=partyCombatView(c,actors,'b').active;if(active==='b')break;if(c.window)partyCombatExpire(c,actors,c.window.id,low);else partyCombatStep(c,actors,active!,'end-turn',low);}
 assert.ok(!partyCombatView(c,actors,'b').actions.some(a=>a.id==='inspire:f'));
});
test('v16 one-hour Bardic die expiry is honored when individual character rejoins next combat',()=>{
 const {actors,c}=bardParty();partyCombatStep(c,actors,'b','inspire:f',low);actors.f.minutes+=61;actors.b.minutes+=61;
 const next=beginPartyCombat(actors,low);assert.equal(partyCombatView(next,actors,'f').self.bardicInspiration,null);
});
test('v16 same real combat reducer admits every seat count 1–4 and advances without changing sheet HP/stats',()=>{
 for(const count of [1,2,3,4]){
  const classes:ClassId[]=['wizard','bard','fighter','cleric'];const actors=Object.fromEntries(classes.slice(0,count).map((cls,i)=>['p'+i,hero('Hero '+i,cls)]));
  const expected=Object.fromEntries(Object.entries(actors).map(([id,g])=>[id,{maxHp:g.hero.maxHp,stats:{...g.pilot!.sheet.abilities},level:g.pilot!.sheet.totalLevel}]));let c=beginPartyCombat(actors,low);
  for(let step=0;step<18&&!c.outcome;step++){
   c=copy(c);for(const id of Object.keys(actors)){const v=partyCombatView(c,actors,id),self=v.self;assert.equal(self.maxHp,expected[id].maxHp);assert.deepEqual(self.abilities,expected[id].stats);assert.equal(self.level,expected[id].level);assert.ok(self.hp>=0&&self.hp<=self.maxHp);assert.equal(v.participants.filter(p=>p.side==='party').length,count);}
   if(c.window)partyCombatExpire(c,actors,c.window.id,low);else {const id=partyCombatView(c,actors,Object.keys(actors)[0]).active!;partyCombatStep(c,actors,id,'end-turn',low);}
  }
 }
});
test('v16 shared-phone participant view exposes only approved combat badges and self keeps real private sheet',()=>{
 const {actors,c}=bardParty(),v=partyCombatView(c,actors,'b');const f=v.participants.find(p=>p.id==='f')!;
 assert.equal(f.classId,'fighter');assert.equal(f.ac,actors.f.hero.ac);assert.equal(f.level,actors.f.pilot!.sheet.totalLevel);assert.equal(typeof f.reactionUsed,'boolean');assert.equal(typeof f.initiative,'number');assert.equal(typeof f.actionAvailable,'boolean');
 assert.equal(Object.hasOwn(f,'resources'),false);assert.equal(Object.hasOwn(f,'abilities'),false);assert.equal(Object.hasOwn(f,'slots'),false);assert.deepEqual(v.self.resources,actors.b.pilot!.sheet.resources);
 assert.equal(v.initiative.find(i=>i.actorId==='b')?.playerId,'b');assert.equal(v.initiative.find(i=>i.actorId==='npc-guard')?.playerId,null);
});
test('v16 all twelve real class sheets L1–L8 retain HP, six abilities, class identity and attack budgets on solo table',()=>{
 const classes:ClassId[]=['barbarian','bard','cleric','druid','fighter','monk','paladin','ranger','rogue','sorcerer','warlock','wizard'];
 for(const cls of classes)for(let level=1;level<=8;level++){
  const base=createGame({heroName:cls,setting:'fantasy',tone:'heroic',worldPrompt:'A gate',lines:'',veils:'',locale:'en-US',strictDnd2024:true,archetype:classToArchetype(cls),classId:cls},low);base.hero.level=level;
  const g=startSession(base),s=g.pilot!.sheet,c=beginPartyCombat({p:g},low),v=partyCombatView(c,{p:g},'p');
  assert.equal(v.self.maxHp,s.maxHp,cls+' L'+level);assert.deepEqual(v.self.abilities,s.abilities);assert.equal(v.self.classId,cls);assert.equal(v.self.level,level);assert.equal(c.state.actors.p.attacksPerAction,s.mechanics.attacksPerAction);assert.equal(c.state.actors.p.maxHp,g.hero.maxHp);
 }
});
test('v16 exhausted sheet attack modifiers and real Alert feat are reflected in combat rather than archetype values',()=>{
 const g=hero('Alert Fighter','fighter');g.pilot!.sheet.exhaustion=2;g.hero.exhaustion=2;g.pilot!.sheet.feats.push('alert');const actors={p:g},c=beginPartyCombat(actors,low);
 const stats=g.pilot!.sheet.abilities,pb=g.pilot!.sheet.proficiencyBonus,mod=(n:number)=>Math.floor((n-10)/2);
 assert.equal(c.profiles.p.weapon.bonus,mod(stats.str)+pb-4);assert.equal(c.state.initiative.find(i=>i.actorId==='p')!.total,1+mod(stats.dex)-4+pb);
});
