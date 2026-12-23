import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,type PartyCombat} from '../src/party-combat.ts';
import {actMasteryTraining} from '../src/party-mastery.ts';
import {partyControlDC} from '../src/party-grapple.ts';
import {CHARACTER_WEAPONS,type WeaponId} from '../src/character-equipment.ts';
import {tableDecisionDetail,tableDecisionDetailForGM} from '../src/table-decision-detail.ts';

const low:RNG=lo=>lo,hit:RNG=(lo,hi)=>hi===20?15:lo;
const noRoll:RNG=()=>{throw new Error('Projection must not execute a saving throw');};
function fixture(weapon:WeaponId='longsword'){
 const g=startSession(createGame({heroName:'Erin',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',locale:'en-US',archetype:'STRIKER',classId:'fighter',speciesId:'elf',strictDnd2024:true},low));
 g.pilot!.sheet=buildCharacter({classId:'fighter',level:5,abilities:{str:16,dex:20,con:14,int:10,wis:12,cha:8},origin:{speciesId:'elf',backgroundId:'guard'},equipment:{armor:null,shield:false,weapon,hands:CHARACTER_WEAPONS[weapon].grip==='two'?2:1}});
 g.hero.level=5;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.hp=g.hero.maxHp=g.pilot!.sheet.maxHp;
 const actors:Record<string,Session>={h:g},c=beginPartyCombat(actors,low);
 assert.equal(partyCombatView(c,actors,'h').active,'h');return {actors,c};
}
function defense(mode:'grapple'|'push'|'prone'='grapple'){
 const f=fixture(),{c,actors}=f;actors.d=structuredClone(actors.h);actors.d.config.heroName='Dana';
 c.state.actors.d={...structuredClone(c.state.actors.h),id:'d',side:'enemy',reactionAvailable:false};
 c.profiles.d={...structuredClone(c.profiles.h),name:'Dana'};c.positions.d=0;c.players.push('d');
 c.state.initiative.push({actorId:'d',face:1,total:0,surprised:false});
 c.tacticalScene!.tokens.d={...c.tacticalScene!.tokens.h,id:'d',name:'Dana',side:'enemy',x:0,y:5};c.gridPositionSnapshot!.d=0;
 partyCombatStep(c,actors,'h',mode==='grapple'?'grapple:d':`shove-${mode}:d`,noRoll);
 assert.equal(c.window!.trigger,'grapple_defense');return f;
}
function mastery(weapon:WeaponId='greatclub',rng:RNG=hit){
 const f=fixture(weapon),{c,actors}=f;
 actMasteryTraining(actors.h,'mastery:learn:fighter:'+weapon);
 for(const id of ['npc-guard','npc-mage']){c.state.actors[id].hp=c.state.actors[id].maxHp=500;c.profiles[id].spells={};}
 Object.assign(c.tacticalScene!.tokens['npc-mage'],{x:5,y:5,z:0});c.positions['npc-mage']=5;c.gridPositionSnapshot!['npc-mage']=5;
 partyCombatStep(c,actors,'h','attack:npc-guard',rng);
 assert.equal(c.window!.trigger,'weapon_mastery');return f;
}
function freeze(value:unknown):void{
 if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const child of Object.values(value))freeze(child);}
}

test('real defender sees only its offered actions and own base save bonuses, localized independently from room locale',()=>{
 const {c,actors}=defense(),before=structuredClone({c,actors});
 for(const locale of ['ru-RU','en-US'] as const){
  const detail=tableDecisionDetail(c,'d',locale,actors)!;
  assert.equal(detail.kind,'grapple_defense');assert.equal(detail.role,'active_player');assert.equal(detail.id,c.window!.id);
  assert.equal(detail.title,locale==='en-US'?'Grapple Defense':'Защита от захвата');
  assert.deepEqual(detail.choices.map(v=>v.id),partyCombatView(structuredClone(c),structuredClone(actors),'d').actions.map(v=>v.id));
  assert.equal(detail.choices[0].baseBonus,c.profiles.d.saves.str);assert.equal(detail.choices[1].baseBonus,c.profiles.d.saves.dex);
  assert.equal(detail.consumesReaction,false);assert.equal('gm' in detail,false);
  assert.doesNotMatch(JSON.stringify(detail),/targetHp|targetMaxHp|dcFormula|"dc"|standardSlots|savingThrowAdvantages/);
 }
 assert.deepEqual({c,actors},before);
});

test('both real Shove modes use their actual consequence and exact defender bindings',()=>{
 for(const mode of ['push','prone'] as const){const {c,actors}=defense(mode),detail=tableDecisionDetail(c,'d','en-US',actors)!;
  assert.equal(detail.title,'Shove Defense');assert.equal(detail.metrics[0].value,mode==='push'?'Pushed 5 ft away from the attacker':'Prone');
  assert.deepEqual(detail.choices.map(v=>v.id),['control-save:str','control-save:dex','control-save:fail']);
 }
});

test('public, other seats, and the literal gm ID cannot inspect defense options or any private stats',()=>{
 const {c,actors}=defense();c.profiles.d.saves.str=731;c.profiles.d.saves.dex=732;c.state.actors.d.hp=739;c.state.actors.d.maxHp=743;
 for(const viewer of [null,'h','unknown','gm']){
  const detail=tableDecisionDetail(c,viewer,'en-US',actors)!;
  assert.equal(detail.role,'other_players');assert.deepEqual(detail.choices,[]);assert.deepEqual(detail.metrics,[]);
  assert.equal('gm' in detail,false);assert.doesNotMatch(JSON.stringify(detail),/731|732|739|743|baseBonus|dcFormula|targetHp/);
 }
});

test('separate GM function exposes exact control DC only with character context; no guessed DC without it',()=>{
 const {c,actors}=defense(),before=structuredClone({c,actors});
 const detail=tableDecisionDetailForGM(c,'ru-RU',actors)!;
 assert.equal(detail.role,'gm_keeper');assert.equal(detail.gm.dc,partyControlDC(c,actors,'h'));
 assert.equal(detail.gm.targetHp,c.state.actors.d.hp);assert.equal(detail.gm.targetMaxHp,c.state.actors.d.maxHp);
 assert.deepEqual(detail.gm.optionIds,c.window!.options.d.map(a=>a.id));assert.deepEqual(detail.choices,[]);
 assert.equal(tableDecisionDetailForGM(c,'en-US')!.gm.dc,null);assert.equal(tableDecisionDetailForGM(c,'en-US')!.gm.dcFormula,null);
 assert.equal(tableDecisionDetailForGM(c,'en-US',{})!.gm.dc,null,'missing player character context cannot be replaced by STR defaults');
 assert.deepEqual({c,actors},before);
});

test('real Push choices match engine actions, including decline, without inventing attack or damage numbers',()=>{
 const {c,actors}=mastery(),before=structuredClone({c,actors});
 const detail=tableDecisionDetail(c,'h','en-US',actors)!;
 assert.equal(detail.kind,'weapon_mastery');assert.equal(detail.role,'active_player');assert.equal(detail.title,'Weapon Mastery: Push');
 assert.deepEqual(detail.choices.map(v=>v.id),partyCombatView(structuredClone(c),structuredClone(actors),'h').actions.map(v=>v.id));
 assert.ok(detail.choices.some(v=>v.id==='mastery:push:10'));assert.ok(detail.choices.some(v=>v.id==='decline'));
 assert.equal(detail.metrics.find(v=>v.label==='Target saving throw')!.value,'Not required');
 assert.doesNotMatch(JSON.stringify(detail),/500|armor|resistan|immunit|"hp"|"damage"|"face"|"total"/i);
 assert.deepEqual({c,actors},before);
});

test('all optional real mastery windows retain exact offered option IDs and localized labels',()=>{
 for(const weapon of ['greatsword','greataxe','longbow','quarterstaff'] as const){
  const {c,actors}=mastery(weapon,weapon==='greatsword'?low:hit),detail=tableDecisionDetail(c,'h','ru-RU',actors)!;
  assert.deepEqual(detail.choices.map(v=>v.id),partyCombatView(structuredClone(c),structuredClone(actors),'h').actions.map(v=>v.id),weapon);
  assert.match(detail.title,/Мастерство оружия/);assert.ok(detail.choices.every(v=>v.label.length>0));
 }
});

test('Topple projects no enemy saves or defenses, no raw option text, and keeps exact own DC inside GM only',()=>{
 const {c,actors}=mastery('quarterstaff');c.profiles['npc-guard'].saves.con=821;
 c.window!.options.h[0].label='TOP SECRET HP 932 DC 948';c.window!.options.h[0].detail='enemy CON 821';
 const active=tableDecisionDetail(c,'h','en-US',actors)!,other=tableDecisionDetail(c,'d','en-US',actors)!;
 assert.doesNotMatch(JSON.stringify([active,other]),/821|932|948|TOP SECRET|"dc"|baseBonus/);
 assert.deepEqual(other.choices,[]);assert.deepEqual(other.metrics,[]);
 const effect=c.queue[0];assert.equal(effect.kind,'weapon-mastery');if(effect.kind!=='weapon-mastery')throw new Error('Expected mastery');
 assert.equal(tableDecisionDetailForGM(c,'en-US',actors)!.gm.dc,8+effect.abilityModifier+effect.proficiency);
});

test('missing, resolved, mismatched, responded, and nested unrelated windows yield no detail',()=>{
 assert.equal(tableDecisionDetail(fixture().c,'h','en-US'),null);
 const f=defense(),c=f.c;
 const variants:Array<(v:PartyCombat)=>void>=[
  v=>{v.window=undefined;},v=>{v.outcome='won';},v=>{v.window!.id+='stale';},
  v=>{v.state.windows.at(-1)!.responded.push('d');},v=>{v.window!.eligible=[];},
  v=>{v.queue.shift();},v=>{v.window!.trigger='bardic_inspiration';},v=>{v.window!.options.d=[];},
  v=>{const e=v.queue[0];if(e.kind==='unarmed-control')e.ability='str';},
 ];
 for(const change of variants){const variant=structuredClone(c);change(variant);assert.equal(tableDecisionDetail(variant,'d','en-US'),null);assert.equal(tableDecisionDetailForGM(variant,'en-US',f.actors),null);}
});

test('deeply frozen combat and actor context can be projected repeatedly without changes, RNG or shared output references',()=>{
 for(const f of [defense(),mastery()]){
  const before=JSON.stringify(f);freeze(f.c);freeze(f.actors);
  const seat=f.c.window!.trigger==='grapple_defense'?'d':'h';
  for(let n=0;n<3;n++){
   const active=tableDecisionDetail(f.c,seat,'ru-RU',f.actors)!;tableDecisionDetailForGM(f.c,'ru-RU',f.actors);
   active.choices[0].label='Changed locally';active.source.name='Changed locally';
   assert.notEqual(tableDecisionDetail(f.c,seat,'ru-RU',f.actors)!.choices[0].label,'Changed locally');
  }
  assert.equal(JSON.stringify(f),before);
 }
});

test('actual declared defense executes once through its existing action, closes detail, and preserves Reaction',()=>{
 const {c,actors}=defense(),action=tableDecisionDetail(c,'d','en-US',actors)!.choices.find(v=>v.id==='control-save:dex')!;
 let rolls=0;partyCombatStep(c,actors,'d',action.id,(lo,hi)=>{rolls++;assert.deepEqual([lo,hi],[1,20]);return 1;});
 assert.equal(rolls,1);assert.equal(c.state.actors.d.reactionAvailable,false);assert.equal(c.lastRoll!.ability,'dex');
 assert.equal(tableDecisionDetail(c,'d','en-US',actors),null);
});
