import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,partyCombatExpire,type PartyCombat} from '../src/party-combat.ts';

const low:RNG=lo=>lo;
const high:RNG=(_lo,hi)=>hi;
const ten:RNG=(lo,hi)=>hi===20?10:lo;
const json=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
function hero(id:string,cls:ClassId='wizard'):Session{
 const g=startSession(createGame({heroName:id,setting:'fantasy',tone:'heroic',worldPrompt:'Город у моря',lines:'',veils:'',locale:'en-US',archetype:classToArchetype(cls),classId:cls},high));
 g.pilot!.sheet=buildCharacter({classId:cls,level:5});g.hero.level=5;g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.hero.ac=12;g.tempHP=0;
 return g;
}
function fixture(seats=2){
 const actors:Record<string,Session>={w:hero('Wizard'),s:hero('Sorcerer','sorcerer')};
 if(seats===3)actors.t=hero('Third wizard');
 actors.w.pilot!.sheet.abilities.dex=30;
 const c=beginPartyCombat(actors,low);assert.equal(partyCombatView(c,actors,'w').active,'w');
 return {actors,c};
}
/** These retained component fixtures explicitly equip an NPC with a reaction
 * spell. They do not change the shipped encounter or claim it prepares one. */
function grant(c:PartyCombat,id:string,spell:'shield'|'counterspell'){
 c.profiles[id].spells[spell]={classId:'wizard',ability:'int',bonus:6,dc:14};
 if(!c.state.actors[id].reactionFeatures.includes(spell))c.state.actors[id].reactionFeatures.push(spell);
 if(spell==='shield')c.profiles[id].standardSlots=[2,0,0];
}
function attackEnemyShield(c:PartyCombat,actors:Record<string,Session>){
 grant(c,'npc-guard','shield');
 partyCombatStep(c,actors,'w','cast:fire-bolt:npc-guard',ten);
 assert.equal(c.window?.trigger,'spell_cast');assert.equal(c.window?.spellCast?.actorId,'npc-guard');
}
function moveToShield(c:PartyCombat,actors:Record<string,Session>,rng:RNG=ten){
 partyCombatStep(c,actors,'w','move:-5',rng);
 assert.equal(c.window?.trigger,'attack_hit');assert.equal(c.positions.w,0);
}
function reactionCount(c:PartyCombat,id:string){return c.state.events.filter(e=>e.actorId===id&&e.kind==='reaction').length;}
function movementCount(c:PartyCombat){return c.state.events.filter(e=>e.actorId==='w'&&e.kind==='movement').length;}

test('DEF-08 shipped gate statblocks grant no defensive spell or Counterspell by archetype or spare slots',()=>{
 const {actors,c}=fixture();
 assert.deepEqual(Object.keys(c.profiles['npc-mage'].spells).sort(),['fire-bolt','magic-missile']);
 assert.deepEqual(c.state.actors['npc-mage'].reactionFeatures,[]);
 // A prepared profile without the corresponding Reaction grant is also barred.
 c.profiles['npc-mage'].spells.counterspell={classId:'wizard',ability:'int',bonus:6,dc:14};
 const hp=actors.w.hero.hp,slots=c.profiles.w.standardSlots[0];
 moveToShield(c,actors);partyCombatStep(c,actors,'w','shield',low);
 assert.ok(c.shields.includes('w'));assert.equal(c.profiles.w.standardSlots[0],slots-1);assert.equal(actors.w.hero.hp,hp);
 assert.equal(reactionCount(c,'npc-mage'),0);assert.equal(c.positions.w,-5);assert.equal(movementCount(c),1);
});

test('DEF-08 a real NPC Shield opens a player Counterspell window before its slot, AC or the triggering hit applies',()=>{
 const {actors,c}=fixture(),hp=c.state.actors['npc-guard'].hp;
 attackEnemyShield(c,actors);
 assert.ok(partyCombatView(c,actors,'w').actions.some(a=>a.id==='counterspell'));
 assert.ok(partyCombatView(c,actors,'s').actions.some(a=>a.id==='counterspell'));
 assert.equal(c.state.actors['npc-guard'].reactionAvailable,false);assert.equal(c.profiles['npc-guard'].standardSlots[0],2);
 assert.ok(!c.shields.includes('npc-guard'));assert.equal(c.state.actors['npc-guard'].hp,hp);
 assert.equal(c.queue.find(e=>e.kind==='attack')?.face,10);
 const before=json({c,actors}),restored=json(before),windowId=c.window!.id;
 partyCombatStep(restored.c,restored.actors,'w','decline',high);
 partyCombatStep(restored.c,restored.actors,'s','decline',high);
 assert.equal(restored.c.profiles['npc-guard'].standardSlots[0],1);assert.ok(restored.c.shields.includes('npc-guard'));
 assert.equal(restored.c.state.actors['npc-guard'].hp,hp);assert.equal(restored.c.lastRoll?.face,10);assert.equal(restored.c.lastRoll?.success,false);
 assert.equal(restored.c.state.actors.w.reactionAvailable,true);assert.equal(restored.c.state.actors.s.reactionAvailable,true);
 assert.deepEqual(restored.c.profiles.w.standardSlots,before.c.profiles.w.standardSlots);
 assert.equal(partyCombatExpire(restored.c,restored.actors,windowId,low),false);
});

test('DEF-08 countered Shield retains its slot and consumed Reaction, then the committed attack deals damage once',()=>{
 const {actors,c}=fixture(),hp=c.state.actors['npc-guard'].hp,slots=c.profiles.w.standardSlots[2];
 attackEnemyShield(c,actors);const oldId=c.window!.id;
 partyCombatStep(c,actors,'w','counterspell',low);
 assert.equal(c.profiles.w.standardSlots[2],slots-1);assert.equal(reactionCount(c,'w'),1);
 assert.equal(c.profiles['npc-guard'].standardSlots[0],2);assert.equal(c.state.actors['npc-guard'].reactionAvailable,false);
 assert.ok(!c.shields.includes('npc-guard'));assert.ok(c.state.actors['npc-guard'].hp<hp);assert.equal(c.lastRoll?.face,10);assert.equal(c.lastRoll?.success,true);
 assert.equal(c.state.windows.length,0);assert.equal(c.window,undefined);assert.deepEqual(c.casts,{});
 const saved=json({c,actors});assert.throws(()=>partyCombatStep(c,actors,'w','counterspell',high));assert.deepEqual({c,actors},saved);
 assert.equal(partyCombatExpire(c,actors,oldId,high),false);assert.deepEqual({c,actors},saved);
});

test('DEF-08 Shield → enemy Counterspell → decline resumes the same OA and movement with no premature payment',()=>{
 let {actors,c}=fixture();grant(c,'npc-mage','counterspell');
 const hp=actors.w.hero.hp,ownSlots=json(c.profiles.w.standardSlots),enemySlots=json(c.profiles['npc-mage'].standardSlots),d20:number[]=[];
 const rng:RNG=(lo,hi)=>{const face=hi===20?(d20.length?1:10):lo;if(hi===20)d20.push(face);return face;};
 moveToShield(c,actors,rng);partyCombatStep(c,actors,'w','shield',rng);
 assert.equal(c.window?.spellCast?.actorId,'npc-mage');assert.equal(c.casts.w.pendingCast?.spellId,'shield');
 assert.equal(c.casts['npc-mage'].pendingCast?.spellId,'counterspell');assert.equal(actors.w.hero.hp,hp);
 assert.deepEqual(c.profiles.w.standardSlots,ownSlots);assert.deepEqual(c.profiles['npc-mage'].standardSlots,enemySlots);
 assert.ok(!c.state.slotSpentBy.includes('w'));assert.ok(!c.state.slotSpentBy.includes('npc-mage'));
 assert.equal(c.state.actors.w.reactionAvailable,false);assert.equal(c.state.actors['npc-mage'].reactionAvailable,false);
 assert.ok(!partyCombatView(c,actors,'w').actions.some(a=>a.id==='counterspell'));
 assert.ok(partyCombatView(c,actors,'s').actions.some(a=>a.id==='counterspell'));
 ({c,actors}=json({c,actors}));partyCombatStep(c,actors,'s','decline',rng);
 assert.deepEqual(d20,[10,1]);assert.deepEqual(c.profiles.w.standardSlots,ownSlots);assert.equal(c.profiles['npc-mage'].standardSlots[2],enemySlots[2]-1);
 assert.ok(!c.shields.includes('w'));assert.equal(actors.w.hero.hp,hp-4);assert.equal(c.positions.w,-5);assert.equal(movementCount(c),1);
 assert.equal(c.state.ledger.movementSpent,5);assert.equal(c.lastRoll?.face,10);assert.deepEqual(c.casts,{});assert.equal(c.state.windows.length,0);
});

test('DEF-08 countering Counterspell cancels only that cast, rolls no Shield CON save and retains its interrupted slot',()=>{
 const {actors,c}=fixture();grant(c,'npc-mage','counterspell');
 const hp=actors.w.hero.hp,wSlots=json(c.profiles.w.standardSlots),sSlots=json(c.profiles.s.standardSlots),mSlots=json(c.profiles['npc-mage'].standardSlots);
 moveToShield(c,actors);partyCombatStep(c,actors,'w','shield',low);
 let saves=0;const fail:RNG=(lo,hi)=>{if(hi===20)saves++;return lo;};
 partyCombatStep(c,actors,'s','counterspell',fail);
 assert.equal(saves,1);assert.ok(c.shields.includes('w'));assert.equal(actors.w.hero.hp,hp);
 assert.equal(c.profiles.w.standardSlots[0],wSlots[0]-1);assert.equal(c.profiles.s.standardSlots[2],sSlots[2]-1);
 assert.deepEqual(c.profiles['npc-mage'].standardSlots,mSlots);assert.equal(c.state.actors['npc-mage'].reactionAvailable,false);
 assert.equal(reactionCount(c,'w'),1);assert.equal(reactionCount(c,'s'),1);assert.equal(reactionCount(c,'npc-mage'),1);
 assert.equal(c.positions.w,-5);assert.equal(movementCount(c),1);assert.equal(c.lastRoll?.face,10);assert.deepEqual(c.casts,{});
});

test('DEF-08 successful Shield CON save spends both resolved slots and still applies Shield to the original hit',()=>{
 const {actors,c}=fixture();grant(c,'npc-mage','counterspell');const hp=actors.w.hero.hp,slot=c.profiles.w.standardSlots[0],mSlot=c.profiles['npc-mage'].standardSlots[2];
 moveToShield(c,actors);partyCombatStep(c,actors,'w','shield',low);partyCombatStep(c,actors,'s','decline',high);
 assert.ok(c.shields.includes('w'));assert.equal(actors.w.hero.hp,hp);assert.equal(c.profiles.w.standardSlots[0],slot-1);assert.equal(c.profiles['npc-mage'].standardSlots[2],mSlot-1);
 assert.equal(c.positions.w,-5);assert.equal(movementCount(c),1);assert.equal(c.state.windows.length,0);
});

test('DEF-08 serialized nested Counterspell resumes the original multi-seat window before the target spell resolves',()=>{
 let {actors,c}=fixture(3);attackEnemyShield(c,actors);grant(c,'npc-mage','counterspell');
 const original=c.window!.id,hp=c.state.actors['npc-guard'].hp;
 partyCombatStep(c,actors,'w','counterspell',low);
 assert.notEqual(c.window?.id,original);assert.equal(c.window?.spellCast?.actorId,'npc-mage');
 assert.ok(c.queue.some(e=>e.kind==='resume-window'&&e.window.id===original));assert.equal(c.state.windows.length,2);
 ({c,actors}=json({c,actors}));const nested=c.window!.id;
 // Both Counterspells fail to interrupt on these successful CON saves.
 partyCombatStep(c,actors,'s','decline',high);partyCombatStep(c,actors,'t','decline',high);
 assert.notEqual(c.window?.id,original);assert.notEqual(c.window?.id,nested);assert.equal(c.window?.spellCast?.actorId,'npc-guard');
 assert.deepEqual(c.state.windows.at(-1)?.responded,['w']);assert.equal(c.state.windows.length,1);assert.equal(c.state.actors['npc-guard'].hp,hp);
 const reopened=json({c,actors});assert.equal(partyCombatExpire(c,actors,original,low),false);assert.deepEqual({c,actors},reopened);
 assert.equal(c.profiles['npc-guard'].standardSlots[0],2);assert.ok(!c.shields.includes('npc-guard'));
 assert.equal(partyCombatExpire(c,actors,nested,low),false);
 assert.ok(partyCombatView(c,actors,'s').actions.some(a=>a.id==='counterspell'));
 partyCombatStep(c,actors,'s','counterspell',low);
 assert.equal(c.profiles['npc-guard'].standardSlots[0],2);assert.ok(!c.shields.includes('npc-guard'));assert.ok(c.state.actors['npc-guard'].hp<hp);
 assert.equal(c.state.windows.length,0);assert.deepEqual(c.casts,{});assert.equal(c.state.actors.t.reactionAvailable,true);
});

test('DEF-08 pending Magic Missile reserves the mage turn slot, so it cannot slot-cast Counterspell against Shield',()=>{
 const {actors,c}=fixture();grant(c,'npc-mage','counterspell');
 for(let i=0;i<20&&c.window?.trigger!=='magic_missile';i++){
  if(c.window)partyCombatExpire(c,actors,c.window.id,low);
  else partyCombatStep(c,actors,partyCombatView(c,actors,'w').active!,'end-turn',low);
 }
 assert.equal(c.window?.trigger,'magic_missile');assert.equal(c.casts['npc-mage'].pendingCast?.spellId,'magic-missile');
 const slots=json(c.profiles['npc-mage'].standardSlots),hp=actors.w.hero.hp;
 partyCombatStep(c,actors,'w','shield',low);
 assert.equal(reactionCount(c,'npc-mage'),0);assert.equal(c.profiles['npc-mage'].standardSlots[2],slots[2]);
 assert.equal(c.profiles['npc-mage'].standardSlots[0],slots[0]-1);assert.equal(actors.w.hero.hp,hp);
});

test('DEF-08 stale Counterspell choices recheck sight, 3D range, Total Cover, components, resources and Reaction without mutation or dice',()=>{
 const cases:Record<string,(c:PartyCombat,a:Record<string,Session>)=>void>={
  blinded:c=>c.state.actors.s.conditions.push('Blinded'),
  invisibleCaster:c=>c.state.actors['npc-guard'].conditions.push('Invisible'),
  range3D:c=>{c.tacticalScene!.tokens.s.z=65;},
  euclideanRange:c=>{c.tacticalScene!.distanceMetric='euclidean';c.tacticalScene!.tokens.s.z=60;},
  wall:c=>{c.tacticalScene!.tokens.s.y=20;c.tacticalScene!.obstacles.push({id:'counter-wall',kind:'wall',x:0,y:10,widthFt:20,heightFt:5,cover:'total',blocksLineOfEffect:true});},
  noComponents:c=>{c.casts['npc-guard'].pendingCast!.components=[];},
  noReaction:c=>{c.state.actors.s.reactionAvailable=false;},
  spentSlot:c=>c.state.slotSpentBy.push('s'),
  noPreparedSpell:c=>{delete c.profiles.s.spells.counterspell;},
  noFeature:c=>{c.state.actors.s.reactionFeatures=[];},
  noSlots:c=>{c.profiles.s.standardSlots=c.profiles.s.standardSlots.map(()=>0);c.profiles.s.pact.remaining=0;},
  raging:(_c,a)=>{a.s.pilot!.sheet.active.rage=true;},
  hands:c=>{c.weaponsStowed=c.weaponsStowed?.filter(id=>id!=='s');},
 };
 for(const [name,modify] of Object.entries(cases)){
  const {actors,c}=fixture();attackEnemyShield(c,actors);modify(c,actors);
  assert.ok(!partyCombatView(c,actors,'s').actions.some(a=>a.id==='counterspell'),name);
  const before=json({c,actors});let rolls=0;
  assert.throws(()=>partyCombatStep(c,actors,'s','counterspell',(lo)=>{rolls++;return lo;}),/Party action unavailable/,name);
  assert.equal(rolls,0,name);assert.deepEqual({c,actors},before,name);
 }
});

test('DEF-08 exact 60-ft grid boundary permits Counterspell and an expiring Shield cast window resolves only once after JSON reload',()=>{
 let {actors,c}=fixture();c.tacticalScene!.tokens.s.z=60;attackEnemyShield(c,actors);
 assert.ok(partyCombatView(c,actors,'s').actions.some(a=>a.id==='counterspell'));
 const id=c.window!.id,slots=json(c.profiles.w.standardSlots),hp=c.state.actors['npc-guard'].hp;
 ({c,actors}=json({c,actors}));assert.equal(partyCombatExpire(c,actors,id,low),true);
 assert.equal(c.profiles['npc-guard'].standardSlots[0],1);assert.ok(c.shields.includes('npc-guard'));assert.equal(c.state.actors['npc-guard'].hp,hp);
 assert.deepEqual(c.profiles.w.standardSlots,slots);const after=json({c,actors});assert.equal(partyCombatExpire(c,actors,id,high),false);assert.deepEqual({c,actors},after);
});

test('DEF-08 caster of a pending slotless cantrip can counter Counterspell and resume its own suspended cast',()=>{
 const {actors,c}=fixture();c.positions['npc-guard']=10;grant(c,'npc-mage','counterspell');
 const slots=json(c.profiles.w.standardSlots),mageSlots=json(c.profiles['npc-mage'].standardSlots),hp=c.state.actors['npc-guard'].hp;
 partyCombatStep(c,actors,'w','cast:fire-bolt:npc-guard',ten);
 assert.equal(c.window?.spellCast?.actorId,'npc-mage');assert.equal(c.casts.w.pendingCast?.spellId,'fire-bolt');
 assert.ok(partyCombatView(c,actors,'w').actions.some(a=>a.id==='counterspell'));
 let rolls=0;const rng:RNG=(lo,hi)=>hi===20?(++rolls===1?1:10):lo;
 partyCombatStep(c,actors,'w','counterspell',rng);
 assert.equal(rolls,2);assert.ok(c.state.actors['npc-guard'].hp<hp);assert.equal(c.state.ledger.action,'Magic');
 assert.equal(c.profiles.w.standardSlots[2],slots[2]-1);assert.deepEqual(c.profiles['npc-mage'].standardSlots,mageSlots);
 assert.equal(reactionCount(c,'w'),1);assert.equal(c.state.actors.w.reactionAvailable,false);assert.equal(c.lastRoll?.face,10);assert.deepEqual(c.casts,{});assert.equal(c.state.windows.length,0);
});

test('DEF-08 caster of a pending slot spell cannot spend another slot on Counterspell on that same global turn',()=>{
 const {actors,c}=fixture();grant(c,'npc-mage','counterspell');
 const slots=json(c.profiles.w.standardSlots);
 partyCombatStep(c,actors,'w','cast:magic-missile:npc-guard',low);
 assert.equal(c.window?.spellCast?.actorId,'npc-mage');assert.equal(c.casts.w.pendingCast?.spellId,'magic-missile');
 assert.ok(!partyCombatView(c,actors,'w').actions.some(a=>a.id==='counterspell'));assert.equal(c.state.actors.w.reactionAvailable,true);
 const saved=structuredClone({c,actors});assert.throws(()=>partyCombatStep(c,actors,'w','counterspell',low));assert.deepEqual({c,actors},saved);
 partyCombatStep(c,actors,'s','decline',high);
 assert.equal(c.profiles.w.standardSlots[0],slots[0]-1);assert.equal(c.profiles.w.standardSlots[2],slots[2]);assert.equal(c.state.actors.w.reactionAvailable,true);
});

test('DEF-08 a legal ally Counterspell can pay from Pact Magic and still preserve the interrupted enemy slot',()=>{
 const actors:Record<string,Session>={w:hero('Wizard'),s:hero('Warlock','warlock')};actors.w.pilot!.sheet.abilities.dex=30;
 const c=beginPartyCombat(actors,low);grant(c,'npc-mage','counterspell');
 const pact=c.profiles.s.pact.remaining,mageSlots=json(c.profiles['npc-mage'].standardSlots),hp=actors.w.hero.hp;
 assert.equal(c.profiles.s.pact.level,3);assert.ok(c.profiles.s.spells.counterspell);
 moveToShield(c,actors);partyCombatStep(c,actors,'w','shield',low);partyCombatStep(c,actors,'s','counterspell',low);
 assert.equal(c.profiles.s.pact.remaining,pact-1);assert.ok(c.state.slotSpentBy.includes('s'));assert.deepEqual(c.profiles['npc-mage'].standardSlots,mageSlots);
 assert.equal(actors.w.hero.hp,hp);assert.ok(c.shields.includes('w'));assert.equal(movementCount(c),1);
});

test('DEF-08 a pre-fix saved spell window without explicit cast references remains counterable after JSON reload',()=>{
 let {actors,c}=fixture();
 for(let i=0;i<20&&!c.window;i++)partyCombatStep(c,actors,partyCombatView(c,actors,'w').active!,'end-turn',low);
 assert.equal(c.window?.trigger,'spell_cast');
 delete c.window!.spellCast;for(const effect of c.queue)if(effect.kind==='cast')delete effect.castId;
 const slots=json(c.profiles['npc-mage'].standardSlots),own=c.profiles.w.standardSlots[2];
 ({c,actors}=json({c,actors}));partyCombatStep(c,actors,'w','counterspell',low);
 assert.deepEqual(c.profiles['npc-mage'].standardSlots,slots);assert.equal(c.profiles.w.standardSlots[2],own-1);assert.deepEqual(c.casts,{});
});

test('grid integration clips Thunderwave at walls or an occupied endpoint while permitting transit through the target ally cell',()=>{
 for(const [name,mageX,wall,expected] of [['transit',10,false,15],['occupied endpoint',15,false,10],['solid wall',30,true,5]] as const){
  const {actors,c}=fixture();c.profiles.w.spells.thunderwave={classId:'wizard',ability:'int',bonus:6,dc:14};
  c.positions['npc-mage']=mageX;c.profiles['npc-guard'].saves.con=-30;c.profiles['npc-mage'].saves.con=30;
  if(wall)c.tacticalScene!.obstacles.push({id:'push-wall',kind:'wall',x:10,y:0,widthFt:5,heightFt:5,cover:'total',blocksLineOfEffect:true});
  partyCombatStep(c,actors,'w','cast:thunderwave:dir=1',low);
  assert.equal(c.positions['npc-guard'],expected,name);assert.equal(c.positions['npc-mage'],mageX,name);assert.equal(c.window,undefined,name);
 }
});
