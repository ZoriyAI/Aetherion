import test from 'node:test';
import assert from 'node:assert/strict';
import type {Config} from '../src/contract.ts';
import {makeScene,createActor,resolveExploration,type Scene} from '../src/table-scene.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {captureTableRitualEvents,tableRitualDetail,type TableRitualEvent} from '../src/table-ritual-detail.ts';
import {beginPartyCombat,partyCombatStep} from '../src/party-combat.ts';
import {createArtifactState} from '../src/artifacts.ts';
import type {RNG} from '../src/game.ts';

const noRoll:RNG=()=>{throw new Error('No die is needed for this utility ritual');};
const low:RNG=lo=>lo;
function scene(locale:Config['locale']='en-US'){
 const config:Config={heroName:'',archetype:'CASTER',locale,setting:'fantasy',worldPrompt:'A library and its witnesses',tone:'heroic',lines:'',veils:'',strictDnd2024:true,worldId:'s4-ritual-projection'};
 config.worldRoster=buildWorldRoster(config,'s4-ritual-projection');
 const s=makeScene(config,1,true);
 s.actors.a=createActor(s,{heroName:'North',classId:'wizard',speciesId:'elf',backgroundId:'sage'});
 s.actors.b=createActor(s,{heroName:'South',classId:'cleric',speciesId:'human',backgroundId:'acolyte'});
 s.phase='explore';s.floor='a';return s;
}
function act(s:Scene,action:string){resolveExploration(s,Object.keys(s.actors),s.floor,action,noRoll);}
function ready(s:Scene,spell='detect-magic'){
 act(s,'ritual:book:'+spell);act(s,'ritual:stow-focus');
}
function start(s:Scene,spell='detect-magic',target=''){
 const before=structuredClone(s),action='ritual:cast:wizard:'+spell+(target?':'+target:'');act(s,action);
 return captureTableRitualEvents(before,s,{actorId:'a',action});
}

for(const locale of ['ru-RU','en-US'] as const)test(`S4 ritual ${locale}: actual pre-start choices and active timer are recipient scoped and pure`,()=>{
 const s=scene(locale);ready(s);
 const choices=tableRitualDetail(s,{kind:'player',playerId:'a'});
 assert.equal(choices.active.length,0);assert.ok(choices.available.some(a=>a.id==='ritual:cast:wizard:detect-magic'));
 assert.equal(tableRitualDetail(s,{kind:'public'}).available.length,0);
 const events=start(s),snapshot=structuredClone(s),eventSnapshot=structuredClone(events);
 assert.equal(events.length,1);assert.equal(events[0].kind,'started');assert.equal(events[0].slotCost,0);
 const own=tableRitualDetail(s,{kind:'player',playerId:'a'},events);
 assert.equal(own.role,'active_player');assert.deepEqual(own.active[0].actions.map(a=>a.id),['ritual:complete','ritual:cancel']);
 assert.equal(own.active[0].timer.requiredMinutes,10.1);assert.equal(own.active[0].timer.elapsedMinutes,0);
 assert.equal(own.active[0].spell?.name,locale==='ru-RU'?'Обнаружение магии':'Detect Magic');
 assert.deepEqual(own.private?.slots,s.actors.a.pilot!.sheet.slots);
 for(const viewer of [{kind:'public'},{kind:'player',playerId:'b'},{kind:'player',playerId:'missing'}] as const){
  const publicView=tableRitualDetail(s,viewer,events),cast=publicView.active[0];
  assert.equal(publicView.role,'other_players');assert.equal(cast.casterName,'North');
  assert.equal(cast.spell,undefined);assert.deepEqual(cast.actions,[]);assert.deepEqual(publicView.available,[]);
  assert.equal(publicView.lastEvent?.spell,undefined);assert.equal(publicView.audit,undefined);
  if(viewer.kind==='public'||viewer.playerId==='missing')assert.equal(publicView.private,undefined);
  else assert.deepEqual(publicView.private?.slots,s.actors.b.pilot!.sheet.slots);
 }
 const gm=tableRitualDetail(s,{kind:'gm'},events);assert.equal(gm.role,'gm_keeper');assert.equal(gm.audit?.events[0].spellId,'detect-magic');
 assert.equal(gm.private,undefined);assert.equal(gm.active[0].actions.length,0);
 assert.deepEqual(s,snapshot);assert.deepEqual(events,eventSnapshot);
 own.private!.wizardBook.push('private-mutation');own.active[0].actions[0].label='changed';gm.audit!.events[0].reason='unknown';
 assert.deepEqual(s,snapshot);assert.deepEqual(events,eventSnapshot);
});

test('S4 ritual voluntary interruption retains actual elapsed time and slots, never reopens historical controls',()=>{
 const s=scene();ready(s);const events=start(s),slots=structuredClone(s.actors.a.pilot!.sheet.slots);
 for(const a of Object.values(s.actors))a.minutes+=6;
 const before=structuredClone(s);act(s,'ritual:cancel');
 events.push(...captureTableRitualEvents(before,s,{actorId:'a',action:'ritual:cancel'}));
 const ended=events.at(-1)!;assert.equal(ended.kind,'interrupted');assert.equal(ended.reason,'voluntary');assert.equal(ended.elapsedMinutes,6);
 assert.deepEqual(s.actors.a.pilot!.sheet.slots,slots);
 const detail=tableRitualDetail(s,{kind:'public'},JSON.parse(JSON.stringify(events)));
 assert.deepEqual(detail.active,[]);assert.equal(detail.lastEvent?.kind,'interrupted');assert.equal(detail.lastEvent?.elapsedMinutes,6);
 assert.deepEqual(detail.available,[]);
});

test('S4 ritual real completion uses canonical10.1 minutes and new effect; readback retains event without a stale active window',()=>{
 const s=scene();ready(s);const events=start(s),before=structuredClone(s);act(s,'ritual:complete');
 events.push(...captureTableRitualEvents(before,s,{actorId:'a',action:'ritual:complete'}));
 assert.equal(events.at(-1)!.kind,'completed');assert.ok(Math.abs(events.at(-1)!.elapsedMinutes-10.1)<1e-9);
 const restored=JSON.parse(JSON.stringify(s)),restoredEvents:TableRitualEvent[]=JSON.parse(JSON.stringify(events));
 assert.deepEqual(tableRitualDetail(restored,{kind:'public'},restoredEvents).active,[]);
 assert.equal(tableRitualDetail(restored,{kind:'public'},restoredEvents).lastEvent?.kind,'completed');
 assert.deepEqual(captureTableRitualEvents(s,restored),[]);
});

test('S4 ritual private Identify target and learned item properties never enter public detail',()=>{
 const s=scene();ready(s,'identify');
 s.actors.a.pilot!.gear=createArtifactState([{id:'private-seal',name:'Private Seal',templateId:'seal',rarity:'common',requiresAttunement:false}]);
 s.actors.a.campaignRituals!.pearl={owned:true,valueGp:100};
 const events=start(s,'identify','private-seal'),before=structuredClone(s);act(s,'ritual:complete');
 events.push(...captureTableRitualEvents(before,s,{actorId:'a',action:'ritual:complete'}));
 assert.equal(events.at(-1)?.kind,'completed');assert.equal(events.at(-1)?.elapsedMinutes,11);
 assert.ok(!JSON.stringify(tableRitualDetail(s,{kind:'public'},events)).includes('private-seal'));
 assert.ok(!JSON.stringify(tableRitualDetail(s,{kind:'player',playerId:'b'},events)).includes('private-seal'));
 assert.equal(tableRitualDetail(s,{kind:'gm'},events).audit!.events[0].targetId,'private-seal');
});

test('S4 ritual unexplained disappearance is unknown, never an invented damage save or failure',()=>{
 const s=scene();ready(s);start(s);const before=structuredClone(s);s.actors.a.minutes+=11;s.actors.a.campaignRituals!.casting=undefined;
 const events=captureTableRitualEvents(before,s);assert.equal(events[0].kind,'ended');assert.equal(events[0].reason,'unknown');
 const json=JSON.stringify(tableRitualDetail(s,{kind:'public'},events));
 assert.ok(!json.includes('dc'));assert.ok(!json.includes('concentrationSave'));
 assert.equal(captureTableRitualEvents(before,s,{actorId:'a',outcome:'interrupted'})[0].kind,'interrupted');
 assert.equal(captureTableRitualEvents(before,s,{actorId:'b',outcome:'completed'})[0].kind,'ended');
});

test('S4 ritual actual combat entry damage interrupts casting before its due time, with no invented saving throw data',()=>{
 const s=scene();ready(s);start(s);s.actors.a.pilot!.sheet.abilities.dex=30;
 const before=structuredClone(s);s.combat=beginPartyCombat(s.actors,low,{hazards:{a:{burning:true,source:'Authored fire'}}});s.phase='combat';
 assert.equal(s.actors.a.campaignRituals!.casting,undefined);
 const events=captureTableRitualEvents(before,s);assert.equal(events[0].kind,'interrupted');assert.equal(events[0].reason,'unknown');
 const detail=tableRitualDetail(s,{kind:'public'},events);assert.deepEqual(detail.active,[]);assert.equal(detail.lastEvent?.kind,'interrupted');
 assert.ok(!JSON.stringify(detail).includes('dc'));
});

test('S4 ritual legal controls follow actual floor, proposal and combat Magic action without mutating combat',()=>{
 const s=scene();ready(s);start(s);s.floor='b';
 assert.deepEqual(tableRitualDetail(s,{kind:'player',playerId:'a'}).active[0].actions,[]);
 s.floor='a';s.proposal={id:'proposal',actor:'a',action:'ritual:complete',text:'Continue',stake:'Continue casting'};
 assert.deepEqual(tableRitualDetail(s,{kind:'player',playerId:'a'}).active[0].actions,[]);s.proposal=undefined;
 s.actors.a.pilot!.sheet.abilities.dex=30;s.combat=beginPartyCombat(s.actors,low);s.phase='combat';
 const snapshot=structuredClone(s),detail=tableRitualDetail(s,{kind:'player',playerId:'a'});
 assert.ok(detail.active[0].actions.some(a=>a.id==='ritual:continue'));assert.deepEqual(s,snapshot);
 partyCombatStep(s.combat,s.actors,'a','ritual:continue',noRoll);
 assert.ok(!tableRitualDetail(s,{kind:'player',playerId:'a'}).active[0].actions.some(a=>a.id==='ritual:continue'));
 const before=structuredClone(s);partyCombatStep(s.combat,s.actors,'a','ritual:cancel',noRoll);
 assert.equal(captureTableRitualEvents(before,s,{actorId:'a',action:'ritual:cancel'})[0].kind,'interrupted');
});
