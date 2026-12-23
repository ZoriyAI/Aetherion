import test from 'node:test';
import assert from 'node:assert/strict';
import {act,createGame,legalActions} from '../src/game.ts';
import {startSession,sessionView,sessionAct,type Session} from '../src/session.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import type {Config} from '../src/contract.ts';
import {enterMarket,tradeAction} from '../src/society.ts';
import {campaignMarketCount} from '../src/campaign-market.ts';
import {localLight,canDodge} from '../src/campaign-environment.ts';
import {createArtifactState} from '../src/artifacts.ts';
import {syncArtifactProperties} from '../src/progression.ts';
import {hydrateSoloGrid} from '../src/solo-grid.ts';

const high=(lo:number,hi:number)=>hi;
const noRoll=()=>{throw Error('Unexpected RNG');};
function fixture(speciesId:'human'|'dwarf'='human'){
 const config:Config={heroName:'Alia',locale:'en-US',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',archetype:'STRIKER',classId:'fighter',speciesId,backgroundId:'soldier',strictDnd2024:true};
 config.worldRoster=buildWorldRoster(config,'light-qa');
 return startSession(createGame(config,high));
}
function duel(speciesId:'human'|'dwarf'='human'):Session{
 const g=fixture(speciesId);
 g.phase='combat';g.enemy={name:{ru:'Цель',en:'Target'},hp:20,maxHp:20,ac:12,bonus:0,damage:1,phase:1,round:1,zone:0,intent:'strike',stunned:0,mark:0,resistance:0,legendary:0,partialControl:0,difficulty:'low',saveDC:10,cr:0,arena:false,controlPenalty:0,totalDPR:1,legendaryDamage:0};
 hydrateSoloGrid(g).lighting='darkness';
 return g;
}
const has=(g:Session,id:string)=>legalActions(g).some(a=>a.id===id);
test('dim light affects sight-based checks, darkness blocks visual search but not travel',()=>{
 const g=fixture();const here=g.graph.find(n=>n.id===g.node)!;
 here.lighting='dim';assert.equal(sessionView(g).light,'Dim light');
 assert.deepEqual(act(g,'search',undefined,high).pending!.rawFaces,[20,20]);
 assert.equal(act(g,'search',undefined,high).pending!.advantage,-1);
 here.lighting='darkness';assert.equal(has(g,'search'),false);
 assert.throws(()=>act(g,'search',undefined,noRoll),/unavailable/);
 assert.ok(legalActions(g).some(a=>a.id.startsWith('travel:')));
 const d=fixture('dwarf');d.minutes=1320;
 assert.equal(act(d,'search',undefined,high).pending!.advantage,-1);
 d.graph.find(n=>n.id===d.node)!.lighting='dim';
 assert.equal(act(d,'search',undefined,high).pending!.advantage,0);
});
test('actual shop torch requires tinderbox, remains at this node and expires at one hour after reload',()=>{
 let g=fixture();g.node='market';g.minutes=1320;g.hero.gold=50;
 enterMarket(g,()=>4);tradeAction(g,'market:open');
 g=sessionAct(g,'market:buy:torch',undefined,noRoll);
 g=sessionAct(g,'market:back',undefined,noRoll);
 assert.ok(!has(g,'light:torch'));
 g=sessionAct(g,'market:open',undefined,noRoll);
 g=sessionAct(g,'market:buy:tinderbox',undefined,noRoll);
 g=sessionAct(g,'market:back',undefined,noRoll);
 g=sessionAct(g,'light:torch',undefined,noRoll);
 assert.equal(campaignMarketCount(g,'torch'),0);assert.equal(campaignMarketCount(g,'tinderbox'),1);
 assert.ok(!has(g,'light:torch'));assert.ok(has(g,'search'));
 assert.deepEqual([20,21,40,41].map(r=>localLight(g,r).light),['bright','dim','dim','darkness']);
 g=JSON.parse(JSON.stringify(g));g.node='archive';assert.equal(localLight(g).light,'darkness');
 g.node='market';g.minutes+=60;assert.equal(localLight(g).light,'darkness');assert.ok(!has(g,'search'));
});
test('both unseen cancel, one-sided darkvision changes who rolls twice and who can Hide',()=>{
 const g=duel();assert.equal(act(g,'attack',undefined,high).pending!.advantage,0);assert.equal(has(g,'hide'),true);
 g.environment={enemyDarkvisionFt:{main:60}};assert.equal(has(g,'hide'),false);
 assert.equal(act(g,'attack',undefined,high).pending!.advantage,-1);
 const dwarf=duel('dwarf');assert.equal(act(dwarf,'attack',undefined,high).pending!.advantage,1);
 const hidden=act(duel(),'hide',undefined,high);assert.equal(hidden.pending!.dc,15);
 const resolved=act(hidden,'roll',undefined,()=>1);assert.ok(resolved.hideSearchDC!>=15);assert.ok(resolved.hero.conditions.includes('Invisible'));
});
test('Dodge never adds AC and cannot apply at zero speed or against an unseen attacker',()=>{
 const g=duel();g.enemy!.tacticalScene!.lighting='bright';const dice:number[]=[];
 const incoming=(lo:number,hi:number)=>{dice.push(hi);return lo};
 const dodged=act(g,'guard',undefined,incoming);
 assert.match(dodged.chronicle.join(' '),new RegExp('vs AC '+g.hero.ac+'[.]'));assert.deepEqual(dice,[20,20]);
 g.hero.conditions=['Grappled'];assert.equal(canDodge(g),false);dice.length=0;
 act(g,'guard',undefined,incoming);assert.deepEqual(dice,[20]);
 g.hero.conditions=[];g.enemy!.tacticalScene!.lighting='darkness';g.environment={enemyDarkvisionFt:{main:60}};
 // Advantage remains because the attacker sees the hero, who cannot see the attacker.
 const values=[1,19,1];const seen=act(g,'guard',undefined,()=>values.shift()??1);assert.match(seen.chronicle.join(' '),/d20 19 /);
});
test('suppression removes a sentient item passive immediately and expires without losing the item',()=>{
 let g=fixture();g.pilot!.gear=createArtifactState([{id:'ring',name:'Ring',templateId:'ring',rarity:'rare',requiresAttunement:false,passive:{acBonus:1},sentience:{purpose:'Save the gate',egoCharisma:18,alignment:'Lawful Good'}}]);
 g.campaignArtifacts={suppressed:{},conflict:{itemId:'ring',demand:'Save the gate',refusal:'suppress-properties',suppressedUntil:g.minutes+10}};
 syncArtifactProperties(g);assert.equal(g.modifiers['pilot-artifacts'].acBonus,1);
 g=sessionAct(g,'campaign-item:conflict:resist',undefined,()=>1);
 assert.equal(g.modifiers['pilot-artifacts'].acBonus,0);
 g.minutes+=10;syncArtifactProperties(g);assert.equal(g.modifiers['pilot-artifacts'].acBonus,1);
 assert.equal(g.pilot!.gear.items[0].id,'ring');
});
