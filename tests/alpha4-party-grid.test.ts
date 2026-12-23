import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,type PartyCombat} from '../src/party-combat.ts';
import {hydratePartyGrid,partyFireballAim,partyGridTargets} from '../src/party-grid.ts';
import type {PartyMagicSession} from '../src/party-spells.ts';
import {partySpellSave} from '../src/party-spell-effects.ts';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync} from 'node:fs';
import Database from 'better-sqlite3';
const low:RNG=min=>min,ten:RNG=(min,max)=>max===20?10:min;
function hero(id:string,cls:ClassId='wizard'):PartyMagicSession{
 const g=startSession(createGame({heroName:id,setting:'fantasy',tone:'heroic',worldPrompt:'A city',lines:'',veils:'',locale:'en-US',archetype:classToArchetype(cls),classId:cls},low)) as PartyMagicSession;
 g.pilot!.sheet=buildCharacter({classId:cls,level:5});g.hero.level=5;g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.hero.stats={...g.pilot!.sheet.abilities};g.tempHP=0;
 if(cls==='wizard')g.partySpellLoadout={wizard:['fireball','shield']};return g;
}
function fixture(){
 const actors={caster:hero('Caster'),ally:hero('Ally','fighter')};actors.caster.pilot!.sheet.abilities.dex=30;
 const c=beginPartyCombat(actors,low);for(const id of ['npc-guard','npc-mage'])c.state.actors[id].hp=c.state.actors[id].maxHp=500;
 return {c,actors};
}
function place(c:PartyCombat,id:string,x:number,y:number,z=0){const scene=hydratePartyGrid(c);Object.assign(scene.tokens[id],{x,y,z});c.positions[id]=x;hydratePartyGrid(c);}
function board(){const f=fixture();place(f.c,'caster',-30,-30);place(f.c,'ally',0,30);place(f.c,'npc-guard',10,0);place(f.c,'npc-mage',50,50);return f;}
const cast='cast:fireball:point=0,0,0';
test('new party encounters persist scene v2 before turns; legacy migration is idempotent and changes no resources',()=>{
 const {c}=fixture();assert.equal(c.tacticalScene!.geometryVersion,2);assert.equal(c.tacticalScene!.distanceMetric,'grid_5ft');
 assert.notEqual(c.tacticalScene!.tokens.caster.y,c.tacticalScene!.tokens.ally.y);
 const {tacticalScene:_s,gridPositionSnapshot:_p,...old}=structuredClone(c);const legacy:PartyCombat=old,state=legacy.state,queue=legacy.queue;
 const resources=JSON.stringify({state:legacy.state,casts:legacy.casts,queue:legacy.queue,profiles:legacy.profiles});
 hydratePartyGrid(legacy);assert.equal(legacy.state,state);assert.equal(legacy.queue,queue);assert.equal(JSON.stringify({state:legacy.state,casts:legacy.casts,queue:legacy.queue,profiles:legacy.profiles}),resources);
 const once=JSON.stringify(legacy),scene=legacy.tacticalScene;hydratePartyGrid(legacy);assert.equal(JSON.stringify(legacy),once);assert.equal(legacy.tacticalScene,scene);
});
test('legacy and native coordinates synchronize without stale twins or losing authored Y/Z; conflicts fail explicitly',()=>{
 const {c}=fixture();place(c,'caster',0,15,10);c.positions.caster=-5;hydratePartyGrid(c);
 assert.deepEqual([c.tacticalScene!.tokens.caster.x,c.tacticalScene!.tokens.caster.y,c.tacticalScene!.tokens.caster.z],[-5,15,10]);
 c.tacticalScene!.tokens.caster.x=-10;hydratePartyGrid(c);assert.equal(c.positions.caster,-10);
 c.positions.caster=-15;c.tacticalScene!.tokens.caster.x=-20;assert.throws(()=>hydratePartyGrid(c),/Conflicting tactical/);
});
test('native 3D Fireball includes actual allies and dying creatures, warns before expenditure and ignites only unattended reachable objects',()=>{
 const {c,actors}=board();place(c,'ally',5,10,5);c.state.actors.ally.hp=0;c.state.actors.ally.conditions=['Unconscious'];
 c.tacticalScene!.flammables=[{id:'crate',labelRu:'Ящик',labelEn:'Crate',x:0,y:10,wornOrCarried:false,ignited:false},{id:'cloak',labelRu:'Плащ',labelEn:'Cloak',x:5,y:10,wornOrCarried:true,ignited:false},{id:'outside',labelRu:'Дрова',labelEn:'Wood',x:50,y:0,wornOrCarried:false,ignited:false}];
 const before=c.profiles.caster.standardSlots[2],aim=partyFireballAim(c,'caster','point=0,0,0')!;
 assert.ok(partyGridTargets(aim,'caster').includes('ally'));assert.ok(aim.evaluation.ignitedFlammables.some(o=>o.id==='crate'));
 const menu=partyCombatView(c,actors,'caster').actions.filter(a=>a.id.startsWith('cast:fireball:'));assert.ok(menu.some(a=>a.label.includes('hits allies: Ally')&&a.label.includes('Crate')));assert.equal(c.profiles.caster.standardSlots[2],before);
 partyCombatStep(c,actors,'caster',cast,(min,max)=>max===20?1:max===6?3:min);
 assert.equal(c.profiles.caster.standardSlots[2],before-1);assert.equal(c.state.actors.ally.death.failure,1);assert.equal(c.state.actors.ally.hp,0);assert.equal(c.tacticalScene!.flammables.find(o=>o.id==='crate')!.ignited,true);assert.equal(c.tacticalScene!.flammables.find(o=>o.id==='cloak')!.ignited,false);assert.equal(c.tacticalScene!.flammables.find(o=>o.id==='outside')!.ignited,false);
});
test('Fireball partial cover adds +2/+5 to canonical DEX saves; Total Cover protects without 2014 corner spreading',()=>{
 for(const cover of ['half','three_quarters','total'] as const){
  const {c,actors}=board();c.profiles['npc-guard'].saves.dex=0;
  c.tacticalScene!.obstacles=[{id:'cover',kind:'wall',x:5,y:0,widthFt:5,heightFt:5,cover,blocksLineOfEffect:cover==='total'}];
  const aim=partyFireballAim(c,'caster','point=0,0,0')!;assert.equal(aim.evaluation.coverByTarget['npc-guard'],cover);
  const hp=c.state.actors['npc-guard'].hp,dc=c.profiles.caster.spells.fireball.dc;
  partyCombatStep(c,actors,'caster',cast,(min,max)=>max===20?dc-3:max===6?3:min);
  assert.equal(hp-c.state.actors['npc-guard'].hp,cover==='total'?0:cover==='three_quarters'?12:24);
  if(cover!=='total')assert.ok(c.log.some(line=>line.includes(`+${cover==='half'?2:5} =`)&&line.includes(`DC ${dc}`)));
 }
});
test('blocked, malformed or out-of-range native Fireball points fail before action, slot, rolls or ignition mutate',()=>{
 const {c,actors}=board();c.tacticalScene!.obstacles=[{id:'wall',kind:'wall',x:-15,y:-15,widthFt:5,heightFt:5,cover:'total',blocksLineOfEffect:true}];
 const before=structuredClone({c,actors});
 for(const action of [cast,'cast:fireball:point=0,1,0','cast:fireball:point=1000,0,0','cast:fireball:point=0,0,0:exclude=ally']){assert.throws(()=>partyCombatStep(c,actors,'caster',action,()=>{throw new Error('No rolls on rejection')}));assert.deepEqual({c,actors},before);}
});
test('suspended legacy Shield window survives migration and JSON; actual resumed movement updates one grid token exactly once',()=>{
 const {c,actors}=fixture();partyCombatStep(c,actors,'caster','move:-5',ten);assert.equal(c.window?.trigger,'attack_hit');
 const {tacticalScene:_s,gridPositionSnapshot:_p,...legacy}=JSON.parse(JSON.stringify(c)) as PartyCombat;const win=legacy.window,queue=legacy.queue,original=JSON.stringify({window:legacy.window,queue:legacy.queue,casts:legacy.casts,state:legacy.state,profiles:legacy.profiles});
 hydratePartyGrid(legacy);assert.equal(legacy.window,win);assert.equal(legacy.queue,queue);assert.equal(JSON.stringify({window:legacy.window,queue:legacy.queue,casts:legacy.casts,state:legacy.state,profiles:legacy.profiles}),original);
 const restored=JSON.parse(JSON.stringify(legacy)) as PartyCombat;partyCombatStep(restored,actors,'caster','decline',low);
 assert.equal(restored.positions.caster,-5);assert.equal(restored.tacticalScene!.tokens.caster.x,-5);assert.equal(restored.state.events.filter(e=>e.kind==='movement'&&e.actorId==='caster').length,1);
 const once=JSON.stringify(restored);hydratePartyGrid(restored);assert.equal(JSON.stringify(restored),once);
});
test('forced movement updates native projection while other spells retain their documented legacy geometry',()=>{
 const {c,actors}=fixture();c.profiles.caster.spells.thunderwave={classId:'wizard',ability:'int',bonus:6,dc:14};place(c,'npc-guard',5,15,5);c.profiles['npc-guard'].saves.con=-30;
 partyCombatStep(c,actors,'caster','cast:thunderwave:dir=1',low);assert.equal(c.positions['npc-guard'],15);assert.equal(c.tacticalScene!.tokens['npc-guard'].x,15);assert.equal(c.tacticalScene!.tokens['npc-guard'].y,15);assert.equal(c.tacticalScene!.tokens['npc-guard'].z,5);
 assert.ok(partyCombatView(c,actors,'caster').legacySpatialRules.includes('other-spells'));
});
test('useful Fireball suggestions collapse duplicate outcomes and direct exact legacy/native coordinates remain legal',()=>{
 const {c,actors}=board(),start=performance.now();const view=partyCombatView(c,actors,'caster'),elapsed=performance.now()-start;
 const options=view.actions.filter(a=>a.id.startsWith('cast:fireball:'));assert.ok(options.length>0&&options.length<50,`Useful suggestions: ${options.length}`);
 assert.ok(elapsed<500,`Local mobile-menu server projection ${elapsed.toFixed(2)}ms`);
 const copy=structuredClone(c),draft=structuredClone(actors);partyCombatStep(copy,draft,'caster','cast:fireball:point=0',low);assert.equal(copy.profiles.caster.standardSlots[2],c.profiles.caster.standardSlots[2]-1);
 partyCombatStep(c,actors,'caster','cast:fireball:point=5,0,5',low);assert.equal(c.profiles.caster.standardSlots[2],copy.profiles.caster.standardSlots[2]);
 console.log(JSON.stringify({proof:'party-grid-menu',options:options.length,elapsedMs:Number(elapsed.toFixed(2))}));
});
test('cover bonus composes with Bless/Bane and Dodge in canonical saving throws; Shield does not change DEX saves',()=>{
 const {c}=fixture();c.spellEffects=[{id:'bless',sourceId:'caster',spellId:'bless',targets:['ally'],expiresAtMinute:100000,dc:0,concentration:false},{id:'bane',sourceId:'caster',spellId:'bane',targets:['ally'],expiresAtMinute:100000,dc:0,concentration:false}];c.shields.push('ally');
 const result=partySpellSave(c,'ally','dex',99,(min,max)=>max===20?10:2,'fireball',5);
 assert.equal(result.total,10+c.profiles.ally.saves.dex+5);assert.ok(c.log.at(-1)!.includes(`+${c.profiles.ally.saves.dex+5}`));
});
test('SQLite retained state readback preserves migrated scene, native point effects and exact legacy projection',()=>{
 mkdirSync('.local/alpha4',{recursive:true});const file=mkdtempSync('.local/alpha4/party-grid-')+'/retained.sqlite',db=new Database(file);db.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY; CREATE TABLE retained(id TEXT PRIMARY KEY,state TEXT NOT NULL)');
 const {c,actors}=board();const id=randomUUID();db.prepare('INSERT INTO retained VALUES (?,?)').run(id,JSON.stringify({c,actors}));db.close();
 const reopened=new Database(file);const row=reopened.prepare('SELECT state FROM retained WHERE id=?').get(id) as {state:string};const restored=JSON.parse(row.state) as {c:PartyCombat;actors:Record<string,Session>};hydratePartyGrid(restored.c);partyCombatStep(restored.c,restored.actors,'caster',cast,low);reopened.prepare('UPDATE retained SET state=? WHERE id=?').run(JSON.stringify(restored),id);const readback=reopened.prepare('SELECT state FROM retained WHERE id=?').get(id) as {state:string};reopened.close();
 assert.deepEqual(JSON.parse(readback.state),restored);for(const actor of Object.keys(restored.c.state.actors))assert.equal(restored.c.tacticalScene!.tokens[actor].x,restored.c.positions[actor]);
});


import {partyHeroProfile} from '../src/party-combat-rules.ts';
import {PILOT_CLASS_SPELL_CHOICES} from '../src/class-actions.ts';
test('historical default class loadouts without Shield migrate as defaults; explicit party selections remain exact and validated',()=>{
 for(const cls of ['wizard','sorcerer'] as const){
  const g=hero('Legacy',cls);g.pilot!.sheet=buildCharacter({classId:cls,level:1});g.partySpellLoadout=undefined;
  g.classCombat={loadout:{[cls]:PILOT_CLASS_SPELL_CHOICES[cls]!.filter(id=>id!=='shield')},combatId:0,round:0,normalActions:1,surgeActions:0};
  const profile=partyHeroProfile(g);assert.equal(profile.level,1);assert.ok(profile.spells.shield);assert.equal(profile.spells.fireball,undefined);
  g.partySpellLoadout={[cls]:['magic-missile']};assert.deepEqual(Object.keys(partyHeroProfile(g).spells),['magic-missile']);
  g.partySpellLoadout={[cls]:['fireball']};assert.throws(()=>partyHeroProfile(g),/Illegal or unsupported prepared spell/);
 }
});
test('bounded boards offer valid origins only; exact outside-bound requests preserve state',()=>{
 const {c,actors}=fixture();c.tacticalScene!.bounds={min:{x:-50,y:-50,z:0},max:{x:50,y:50,z:0}};
 assert.ok(partyCombatView(c,actors,'caster').actions.some(a=>a.id.startsWith('cast:fireball:')));
 const before=structuredClone({c,actors});assert.throws(()=>partyCombatStep(c,actors,'caster','cast:fireball:point=55,0,0',low));assert.deepEqual({c,actors},before);
});

import {partyCombatExpire} from '../src/party-combat.ts';
function inspiredBlast(){
 const actors={bard:hero('Bard','bard'),caster:hero('Caster'),ally:hero('Ally','fighter')};actors.bard.pilot!.sheet.abilities.dex=30;actors.caster.pilot!.sheet.abilities.dex=28;
 const c=beginPartyCombat(actors,low);partyCombatStep(c,actors,'bard','inspire:ally',low);partyCombatStep(c,actors,'bard','end-turn',low);
 assert.equal(partyCombatView(c,actors,'caster').active,'caster');
 place(c,'bard',-50,-50);place(c,'caster',-30,-30);place(c,'ally',5,10);place(c,'npc-guard',10,0);place(c,'npc-mage',15,10);
 for(const id of ['npc-guard','npc-mage']){c.state.actors[id].hp=c.state.actors[id].maxHp=500;c.profiles[id].saves.dex=-30;}
 c.profiles.ally.saves.dex=0;return {c,actors};
}
test('real Bardic Inspiration can improve failed Fireball DEX save after JSON reconnect without Reaction or rerolling any original die',()=>{
 const {c,actors}=inspiredBlast(),dc=c.profiles.caster.spells.fireball.dc,hp=Object.fromEntries(Object.entries(c.state.actors).map(([id,a])=>[id,a.hp]));let damageDice=0,saves=0;
 partyCombatStep(c,actors,'caster',cast,(min,max)=>{if(max===6){damageDice++;return 3;}if(max===20){saves++;return dc-2;}return min;});
 assert.equal(c.window?.trigger,'bardic_inspiration');assert.equal(c.window!.eligible[0],'ally');assert.equal(damageDice,8);assert.equal(saves,3);assert.equal(c.state.actors.ally.hp,hp.ally);
 assert.equal(partyCombatView(c,actors,'ally').window!.consumesReaction,false);assert.deepEqual(partyCombatView(c,actors,'caster').actions,[]);assert.deepEqual(partyCombatView(c,actors,'bard').actions,[]);
 assert.ok(!JSON.stringify(partyCombatView(c,actors,'bard')).includes('"queue"'));
 const restored=JSON.parse(JSON.stringify(c)) as PartyCombat;let bardicRolls=0;
 partyCombatStep(restored,actors,'ally','bardic-inspiration',(min,max)=>{assert.equal(max,8);bardicRolls++;return 3;});
 assert.equal(bardicRolls,1);assert.equal(restored.state.actors.ally.reactionAvailable,true);assert.equal(restored.inspiration?.ally,undefined);assert.equal(hp.ally-restored.state.actors.ally.hp,12);assert.equal(hp['npc-guard']-restored.state.actors['npc-guard'].hp,24);assert.equal(hp['npc-mage']-restored.state.actors['npc-mage'].hp,24);assert.equal(restored.queue.length,0);
 assert.equal(restored.profiles.caster.standardSlots[2],c.profiles.caster.standardSlots[2]);
});
test('declining or timing out a failed Fireball Inspiration decision preserves the die and applies every original target once',()=>{
 for(const timeout of [false,true]){
  const {c,actors}=inspiredBlast(),dc=c.profiles.caster.spells.fireball.dc,hp=c.state.actors.ally.hp;
  partyCombatStep(c,actors,'caster',cast,(min,max)=>max===20?dc-2:max===6?3:min);const token=structuredClone(c.inspiration!.ally),window=c.window!.id;
  const noReroll=()=>{throw new Error('Decline must not reroll committed blast, saves or Inspiration')};
  if(timeout){assert.equal(partyCombatExpire(c,actors,window,noReroll),true);assert.equal(partyCombatExpire(c,actors,window,noReroll),false);}
  else partyCombatStep(c,actors,'ally','decline',noReroll);
  assert.deepEqual(c.inspiration!.ally,token);assert.equal(c.state.actors.ally.reactionAvailable,true);assert.equal(hp-c.state.actors.ally.hp,24);assert.equal(c.state.actors['npc-guard'].hp,476);assert.equal(c.state.actors['npc-mage'].hp,476);
  assert.throws(()=>partyCombatStep(c,actors,'ally','bardic-inspiration',noReroll),/unavailable/);
 }
});

test('Missing seat coordinates are recovered in seat order independently of key order. Existing X and queued turns survive',()=>{
 const actors={one:hero('One'),two:hero('Two','fighter'),three:hero('Three','fighter'),four:hero('Four','fighter')};
 const initial=beginPartyCombat(actors,low);
 const {tacticalScene:_grid,gridPositionSnapshot:_snapshot,...retained}=initial;
 const c:PartyCombat={...retained,positions:{'npc-mage':30,'npc-guard':5}};
 const original=JSON.stringify([c.state,c.queue,c.window,c.casts,c.profiles]);
 const scene=hydratePartyGrid(c);
 assert.deepEqual(c.players.map(id=>[scene.tokens[id].x,scene.tokens[id].y]),[[0,0],[0,5],[0,-5],[-5,0]]);
 assert.equal(c.positions.four,-5);assert.equal(c.positions['npc-mage'],30);
 const restored=JSON.parse(JSON.stringify(c));
 assert.deepEqual(hydratePartyGrid(restored),scene);
 assert.equal(JSON.stringify([restored.state,restored.queue,restored.window,restored.casts,restored.profiles]),original);
});
