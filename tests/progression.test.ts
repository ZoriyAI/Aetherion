import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, act, beginEncounter } from '../src/game.ts';
import type { Game, RNG } from '../src/game.ts';
import type { Config } from '../src/contract.ts';
import { CLASS_CATALOG, buildCharacter } from '../src/classes.ts';
import { initPilot, advancePilot, pilotView } from '../src/progression.ts';
import type { PilotState } from '../src/progression.ts';
const low:RNG=(min)=>min;
const high:RNG=(_min,max)=>max;
const config:Config={locale:'en-US',setting:'fantasy',heroName:'Pilot',classId:'wizard',archetype:'CASTER',tone:'heroic',worldPrompt:'',lines:'',veils:'',scope:'oneshot'};
const pilot=(g:Game):PilotState=>(g as Game&{pilot:PilotState}).pilot;
function start(overrides:Partial<Config>={}){return initPilot(createGame({...config,...overrides},low));}
function discover(g=start()) {return advancePilot(advancePilot(g,'search',undefined,high),'roll',undefined,high);}

test('legacy snapshots and actions retain their exact API and state',()=>{
 const {classId:_,...legacy}=config;const g=createGame(legacy,low);
 assert.equal(initPilot(g),g);assert.deepEqual(pilotView(g),awaitlessView(g));
 assert.deepEqual(advancePilot(g,'search',undefined,low),act(g,'search',undefined,low));
});
import { view as awaitlessView } from '../src/game.ts';

test('twelve class defaults and background HP/stats are applied once through normal modifiers',()=>{
 for(const c of CLASS_CATALOG){
  const g=start({classId:c.id,archetype:c.archetype});const sheet=buildCharacter({classId:c.id});
  assert.deepEqual(g.hero.stats,sheet.abilities);assert.equal(g.hero.maxHp,sheet.maxHp);assert.equal(g.hero.hp,sheet.maxHp);assert.equal(g.modifiers['pilot-chassis'].hitDie,c.hitDie);
  assert.deepEqual(initPilot(g),g);assert.equal(pilot(g).gear.items.length,0);
 }
 const farmer=start({backgroundId:'farmer'}),sage=start({backgroundId:'sage'});
 assert.equal(farmer.hero.maxHp,pilot(farmer).sheet.maxHp);assert.ok(pilot(farmer).sheet.feats.includes('tough'));assert.ok(pilot(sage).sheet.feats.includes('magic-initiate'));
});

test('real search earns levels, awards preserved loot once, and exposes a level-three subclass choice',()=>{
 const original=start();const g=discover(original);
 assert.equal(g.inventory.lens,1);assert.equal(g.hero.level,3);assert.equal(pilot(g).sheet.totalLevel,3);assert.equal(g.hero.maxHp,pilot(g).sheet.maxHp);
 assert.equal(pilot(g).gear.items.length,4);assert.ok(pilotView(g).actions.some(a=>a.id==='pilot:subclass:wizard:abjurer'));
 const chosen=advancePilot(g,'pilot:subclass:wizard:abjurer');
 assert.equal(pilot(chosen).sheet.classes[0].subclassId,'abjurer');assert.equal(pilot(chosen).gear.items.length,4);assert.equal(pilot(original).sheet.totalLevel,1);
 assert.throws(()=>advancePilot(chosen,'pilot:subclass:wizard:evoker'),/unavailable/);
 assert.deepEqual(pilot(JSON.parse(JSON.stringify(chosen))),pilot(chosen));
});

test('multiclass planning grants no level or HP until actual experience and rejects illegal plans',()=>{
 let g=start();const snap=structuredClone(g);
 assert.throws(()=>advancePilot(g,'pilot:plan:barbarian'),/unavailable/);assert.deepEqual(g,snap);
 g=advancePilot(g,'pilot:plan:fighter');assert.equal(g.hero.level,1);assert.equal(pilot(g).sheet.classes.length,1);
 g=discover(g);assert.deepEqual(pilot(g).sheet.classes.map(c=>[c.classId,c.level]),[['wizard',1],['fighter',2]]);
 assert.equal(g.hero.hp,g.hero.maxHp);assert.equal(pilot(g).sheet.proficiencyBonus,2);assert.equal(pilot(g).sheet.pendingSubclass.length,0);assert.equal(g.hero.maxHp,pilot(g).sheet.maxHp);
});

test('attunement completes a real hour and Hit Die, persists, and cannot be forged in combat',()=>{
 let g=discover();g=advancePilot(g,'travel:market',undefined,low);const before=g;
 assert.throws(()=>advancePilot(g,'pilot:cast:pilot-frost:1'),/unavailable/);
 g=advancePilot(g,'pilot:attune:pilot-frost',undefined,low);
 assert.equal(g.minutes-before.minutes,60);assert.equal(g.hero.hitDice,before.hero.hitDice-1);assert.equal(g.shortRests,before.shortRests+1);assert.ok(pilot(g).gear.attunedIds.includes('pilot-frost'));
 const fight=beginEncounter(g,'low',low);assert.throws(()=>advancePilot(fight,'pilot:attune:pilot-staff'),/unavailable/);
 const after=advancePilot(fight,'pilot:cast:pilot-frost:1',undefined,low);
 assert.equal(pilot(after).gear.items.find(i=>i.id==='pilot-frost')!.charges,6);assert.equal(pilot(fight).gear.items.find(i=>i.id==='pilot-frost')!.charges,7);
 assert.ok(!after.enemy||after.enemy.round>fight.enemy!.round);assert.equal(after.pending,undefined);
});

test('charge costs, antimagic and spent-state saves are enforced by real transitions',()=>{
 let g=discover();g=advancePilot(g,'travel:market',undefined,low);g=advancePilot(g,'pilot:attune:pilot-staff',undefined,low);g=beginEncounter(g,'moderate',low);
 const snapshot=structuredClone(g);assert.throws(()=>advancePilot(g,'pilot:cast:pilot-staff:4'),/unavailable/);assert.deepEqual(g,snapshot);
 const blocked=structuredClone(g);blocked.flags.push('emp_antimagic');assert.throws(()=>advancePilot(blocked,'pilot:cast:pilot-staff:1'),/unavailable/);
 let shot=advancePilot(g,'pilot:cast:pilot-staff:3',undefined,low);assert.equal(pilot(shot).gear.items.find(i=>i.id==='pilot-staff')!.charges,4);
 shot=JSON.parse(JSON.stringify(shot));assert.equal(pilot(shot).gear.items.find(i=>i.id==='pilot-staff')!.charges,4);assert.equal(pilotView(shot).gear!.items.find(i=>i.id==='pilot-staff')!.charges,4);
});

test('long-rest dawn crossing recharges once while repeated view reads never recharge',()=>{
 let g=discover();g=advancePilot(g,'travel:market',undefined,low);g=advancePilot(g,'pilot:attune:pilot-staff',undefined,low);g=beginEncounter(g,'low',low);
 g=advancePilot(g,'pilot:cast:pilot-staff:3',undefined,high);
 // Retained setup finishes this isolated encounter through the real artifact action.
 while(g.enemy&&g.hero.hp>0&&pilotView(g).actions.some(a=>a.id==='pilot:cast:pilot-staff:1'))g=advancePilot(g,'pilot:cast:pilot-staff:1',undefined,high);
 assert.equal(g.enemy,undefined);
 const item=pilot(g).gear.items.find(i=>i.id==='pilot-staff')!;const charges=item.charges!;
 for(let i=0;i<5;i++)pilotView(g);assert.equal(pilot(g).gear.items.find(i=>i.id==='pilot-staff')!.charges,charges);
 const before=g.minutes;
 // The actual eight-hour rest crosses the next dawn after legal journeys advance time.
 while(g.minutes%1440<960){const dest=g.node==='market'?'harbor':'market';g=advancePilot(g,'travel:'+dest,undefined,low);}
 g=advancePilot(g,'long-rest',undefined,high);assert.ok(g.minutes>before);assert.ok(pilot(g).gear.items.find(i=>i.id==='pilot-staff')!.charges!>charges);assert.notEqual(pilot(g).gear.lastRecharge.dawn,null);
});

test('all bilingual pilot actions have unique IDs, details, and immutable public sheet data',()=>{
 for(const locale of ['ru-RU','en-US'] as const){const g=discover(start({locale}));const output=pilotView(g);assert.equal(new Set(output.actions.map(a=>a.id)).size,output.actions.length);
  for(const action of output.actions.filter(a=>a.id.startsWith('pilot:'))){assert.ok(action.label&&action.detail);}
  assert.equal(output.inventory.filter(i=>i.id.startsWith('pilot-')).length,4);output.sheet!.abilities.int=1;assert.notEqual(pilot(g).sheet.abilities.int,1);
 }
});
