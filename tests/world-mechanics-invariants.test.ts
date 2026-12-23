import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createClassBalanceAdapter,seededRng} from '../scripts/live-balance.ts';
import {forge,adjudicateDeclaration,routeSpeech} from '../src/director.ts';
import {beginEncounter,act,createGame,legalActions,recommendBattleAction,view} from '../src/game.ts';
import {validateWorldGraph} from '../src/world-graph.ts';
import {resolveWorldCommand} from '../src/world-intent.ts';
import {buildWorldRoster,validateWorldRoster} from '../src/world-roster.ts';
import {soloGridView} from '../src/solo-grid.ts';
import {beginPartyCombat} from '../src/party-combat.ts';
import {startSession} from '../src/session.ts';
import {attackContext} from '../src/campaign-environment.ts';
import {exhaustionEffects,resolveHazardExposure} from '../src/world-physics.ts';
import {exhaustion2024} from '../packages/rules-engine/journey.ts';
import {canPlaceArea,directTargetGeometry,installEncounterTerrain,type EncounterTerrain} from '../packages/rules-engine/tactical-grid.ts';
import type {Config} from '../src/contract.ts';

const cfg:Config={heroName:'Марта',classId:'ranger',archetype:'MARKSMAN',speciesId:'human',backgroundId:'sage',
 setting:'fantasy',tone:'heroic',worldPrompt:'Ледяная крепость',lines:'',veils:'',locale:'ru-RU',strictDnd2024:true};
const terrain=(y:number,cover:'total'|'half'|'three_quarters'='total'):EncounterTerrain=>({
 obstacles:[{id:'obstacle',kind:'wall',x:10,y,widthFt:5,heightFt:5,cover}]});
async function world(other=false){
 const c=await forge(other?{...cfg,locale:'en-US',setting:'cyberpunk',heroName:'Rook',worldPrompt:'An orbital freight port'}:cfg,{mode:'offline'});
 if(other)c.seed.graph!.nodes.reverse();
 for(const n of c.seed.graph!.nodes){
  n.name={ru:'Платформа '+n.id,en:'Dock '+n.id};
  n.lighting='bright';
 }
 return c;
}
async function encounter(y:number,other=false){
 const c=await world(other),graph=c.seed.graph!;
 const location=other?graph.nodes.find(n=>n.role==='branch')!.id:graph.start;
 graph.nodes.find(n=>n.id===location)!.terrain=terrain(y);
 const rng=seededRng(2026990201),a=createClassBalanceAdapter('ranger',5,'boss',true,true,false);
 const g=a.create(rng);
 g.graph=validateWorldGraph(graph).nodes;g.node=location;
 g.config={...g.config,...c};
 const result=beginEncounter(g,'boss',rng);
 assert.equal(result.node,location,'combat cannot relocate the party to a benchmark arena');
 result.combatTarget='minion';
 return result;
}
test('regenerating the world and renaming actors preserves mechanics; moving a barrier changes legal actions',async()=>{
 for(const other of [false,true]){
  const g=await encounter(5,other),before=structuredClone(g);
  const actions=legalActions(g);
  assert.equal(attackContext(g).cover.targetable,false);
  assert.equal(attackContext(g,'main').cover.targetable,true);
  assert.equal(actions.some(a=>a.id==='attack'||a.spellId==='hunters-mark'),false);
  assert.equal(recommendBattleAction(g,actions)?.id,'target-main');
  assert.deepEqual(g,before);
  const open=await encounter(10,other),choices=legalActions(open);
  assert.equal(attackContext(open).cover.targetable,true);
  assert.ok(choices.some(a=>a.id==='attack'));
  assert.ok(choices.some(a=>a.spellId==='hunters-mark'));
  assert.deepEqual(legalActions(JSON.parse(JSON.stringify(open))).map(a=>a.id),choices.map(a=>a.id));
 }
});
test('solid barriers block movement and areas; walking changes the reference frame only once',async()=>{
 const closed=await encounter(0),board=soloGridView(closed);
 assert.ok(!legalActions(closed).some(a=>['move','dash'].includes(a.id)));
 assert.equal(canPlaceArea(board,board.tokens.hero,board.tokens.main,60),false);
 const open=await encounter(10),prior=soloGridView(open);
 const moved=act(open,'move',undefined,seededRng(531)),after=soloGridView(moved);
 assert.equal(after.obstacles[0].x-prior.obstacles[0].x,after.tokens.main.x-prior.tokens.main.x);
 assert.notEqual(after.obstacles[0].x,prior.obstacles[0].x);
 assert.deepEqual(soloGridView(JSON.parse(JSON.stringify(moved))),after);
});
test('generated geometry cannot grant a bonus, inject a target, duplicate a wall or overlap a player',async()=>{
 const c=await world(),graph=c.seed.graph!;
 const wall=terrain(0).obstacles[0];
 for(const obstacles of [[{...wall,acBonus:50}],[{...wall,blocksLineOfEffect:false}],[wall,wall],[{...wall,x:1}],[{...wall,targetId:'hero'}]]){
  assert.throws(()=>validateWorldGraph({...graph,nodes:graph.nodes.map(n=>({...n,terrain:{obstacles}}))}));
 }
 const board=soloGridView(await encounter(10)),snapshot=structuredClone(board);
 assert.throws(()=>installEncounterTerrain(board,{obstacles:[{...wall,x:0}]}),/overlap/);
 assert.deepEqual(board,snapshot);
 assert.throws(()=>directTargetGeometry(board,'hero','unknown'));
});
test('one geometry contract applies to actual solo and party encounters, including metric and vertical clearance',async()=>{
 const solo=soloGridView(await encounter(10));
 const hero=startSession(createGame(await world(true),lo=>lo));
 const party=beginPartyCombat({hero},lo=>lo,{terrain:terrain(0),lighting:'bright'}).tacticalScene!;
 assert.equal(directTargetGeometry(party,'hero','npc-mage').targetable,false);
 for(const [board,id] of [[solo,'main'],[party,'npc-mage']] as const){
  const from=board.tokens.hero,point={x:15,y:15,z:0};
  for(const metric of ['euclidean','grid_5ft'] as const){
   installEncounterTerrain(board,{obstacles:[],distanceMetric:metric});
   assert.equal(canPlaceArea(board,from,point,15),metric==='grid_5ft');
  }
  for(const cover of ['half','three_quarters','total'] as const){
   installEncounterTerrain(board,terrain(0,cover));
   assert.equal(directTargetGeometry(board,'hero',id).cover,cover);
  }
  installEncounterTerrain(board,{obstacles:[{...terrain(0).obstacles[0],z:15,verticalHeightFt:5}]});
  assert.equal(directTargetGeometry(board,'hero',id).targetable,true);
 }
});
test('GM cannot choose between identical labels, override an unavailable command or spend on clarification',async()=>{
 const g=await encounter(10),before=structuredClone(g);
 const v=view(g),actions=v.actions.filter(a=>a.spellId==='hunters-mark').map(a=>({...a,label:'Метка'}));
 assert.ok(actions.length>1);
 for(const order of [actions,actions.slice().reverse()]){
  const snapshot={...v,actions:order};
  assert.equal((await routeSpeech(snapshot,'Метка')).id,'say');
  assert.equal((await adjudicateDeclaration(snapshot,'Метка',g,{id:order[0].id})).verdict,'CLARIFY');
  assert.equal((await adjudicateDeclaration(snapshot,'Применяю умение',g,{id:'unknown'})).verdict,'CLARIFY');
 }
 assert.deepEqual(g,before);
});
test('a renamed spell resolves through its mechanical key only, and never guesses an area or slot',async()=>{
 const c=await world(),roster=buildWorldRoster(c,'case-invariant');
 for(const spellId of ['entangle','moonbeam','hunters-mark','ensnaring-strike']){
  const spell=roster.lexicon.find(e=>e.canonicalId==='spell:'+spellId)!;
  spell.diegeticName='Хрустальный переплёт';
  const a={id:'cast:variant-a',label:'А',spellId},b={...a,id:'cast:variant-b'};
  const say='Кастую Хрустальный переплёт';
  assert.deepEqual(resolveWorldCommand(say,roster,[a]),{id:a.id});
  assert.deepEqual(resolveWorldCommand(say,roster,[b,a]),{error:'clarification'});
  assert.deepEqual(resolveWorldCommand(say,roster,[]),{error:'unavailable_spell'});
  spell.diegeticName=spellId;
 }
});
test('travel and hazards use the same exhaustion effects from zero through death',()=>{
 for(let level=0;level<=6;level++){
  const effects=exhaustionEffects(level,35),engine=exhaustion2024(level,35);
  assert.equal(effects.d20Penalty,Math.abs(engine.d20Modifier));
  assert.equal(effects.speedFeet,engine.speedFeet);assert.equal(effects.dead,engine.dead);
  assert.equal(resolveHazardExposure('extreme-cold',{exhaustion:level,saveTotal:9,saveDC:10}).exhaustion,Math.min(level+1,6));
 }
});

test('world qualifiers are not damage or creature-type evidence in either locale',()=>{
 for(const locale of ['ru-RU','en-US'] as const){
  const roster=buildWorldRoster({...cfg,locale,worldPrompt:locale==='ru-RU'?'Ледяная крепость':'Frost Citadel'},'cold-country');
  const fire=roster.lexicon.find(e=>e.canonicalId==='spell:fireball')!;
  const before=JSON.parse(JSON.stringify(roster));
  validateWorldRoster(before);
  fire.description=locale==='ru-RU'?'Ледяной импульс':'An acidic frost pulse';
  assert.throws(()=>validateWorldRoster(roster),/DAMAGE_PHYSICS_CONFLICT/);
  const other=buildWorldRoster({...cfg,locale,worldPrompt:locale==='ru-RU'?'Тепловой рубеж':'Thermal Border'},'hot-country');
  const entry=other.lexicon.find(e=>e.canonicalId==='spell:fireball')!;
  entry.diegeticName='Foil · '+other.ontology.worldQualifier;
  entry.description='Область / Area';
  assert.throws(()=>validateWorldRoster(other),/DAMAGE_PHYSICS_MISSING/);
 }
});
