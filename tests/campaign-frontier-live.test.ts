import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,legalActions} from '../src/game.ts';
import {startSession,sessionAct,sessionView} from '../src/session.ts';
import {createCampaignFrontier,campaignFrontierActions,actCampaignFrontier,completeFrontierLongRest} from '../src/campaign-frontier.ts';
import {heroGold,creditHeroCopper} from '../src/economy-purse.ts';
import {NODES} from '../src/rules-content.ts';
import type {WorldSeed} from '../src/contract.ts';
const low=(lo:number)=>lo,noRoll=()=>{throw Error('No die should be drawn');};
const config={heroName:'Frontier QA',archetype:'VANGUARD' as const,classId:'fighter' as const,speciesId:'human',setting:'fantasy' as const,tone:'heroic' as const,worldPrompt:'',lines:'',veils:'',locale:'en-US' as const,strictDnd2024:false};
test('strict games have no authored frontier offer or effects',()=>{
 const g=createGame({...config,strictDnd2024:true},low);assert.equal(createCampaignFrontier(g),undefined);assert.deepEqual(campaignFrontierActions(g),[]);assert.ok(!legalActions(g).some(a=>a.id.startsWith('frontier:')));assert.throws(()=>actCampaignFrontier(g,'frontier:enable',noRoll));
});
test('non-strict actual session route opts in, follows market lead, escapes, earns Renown, receives shelter supplies and buys camp upgrade',()=>{
 let g=startSession(createGame(config,low));assert.equal(g.frontier!.enabled,false);assert.ok(sessionView(g).actions.some(a=>a.id==='frontier:enable'));assert.deepEqual(campaignFrontierActions(g).map(a=>a.id),['frontier:enable']);
 g=sessionAct(g,'frontier:enable',undefined,noRoll);g=sessionAct(g,'travel:market',undefined,low);assert.equal(g.node,'market');g=sessionAct(g,'frontier:pursuit',undefined,noRoll);assert.equal(g.frontier!.chase!.distanceFeet,40);assert.ok(legalActions(g).every(a=>a.id.startsWith('frontier:')),'A live pursuit cannot be bypassed by a rest or travel');
 for(let i=0;i<3;i++)g=sessionAct(g,'frontier:dash',undefined,noRoll);assert.equal(g.frontier!.chase!.status,'escaped');assert.equal(g.frontier!.renown,2);assert.equal(g.frontier!.jobCompleted,true);assert.ok(!legalActions(g).some(a=>a.id==='frontier:pursuit'));
 g=sessionAct(g,'travel:sanctuary',undefined,low);const supplies=g.hero.supplies;g=sessionAct(g,'frontier:shelter',undefined,noRoll);assert.equal(g.hero.supplies,supplies+1);assert.ok(!legalActions(g).some(a=>a.id==='frontier:shelter'));
 g=sessionAct(g,'travel:market',undefined,low);g=sessionAct(g,'travel:forge',undefined,low);creditHeroCopper(g.hero,2000);const gold=heroGold(g.hero);g=sessionAct(g,'frontier:alchemy',undefined,noRoll);assert.equal(heroGold(g.hero),gold-20);assert.equal(g.frontier!.campUpgrades.length,1);assert.ok(!legalActions(g).some(a=>a.id==='frontier:alchemy'));
 g=sessionAct(g,'travel:market',undefined,low);g=sessionAct(g,'travel:sanctuary',undefined,low);const potions=g.inventory.potion;assert.ok(legalActions(g).some(a=>a.id==='long-rest'));g=sessionAct(g,'long-rest',undefined,noRoll);assert.equal(g.inventory.potion,potions+1);assert.equal(g.phase,'camp');const once=JSON.stringify(g);completeFrontierLongRest(g);assert.equal(JSON.stringify(g),once,'Same completed rest cannot pay twice');
 const restored=JSON.parse(JSON.stringify(g));completeFrontierLongRest(restored);assert.equal(JSON.stringify(restored),JSON.stringify(g));
});
test('unsourced world without required real landmarks does not fabricate a frontier scenario',()=>{
 const g=createGame(config,low);g.graph=g.graph.filter(n=>n.id!=='market');assert.equal(createCampaignFrontier(g),undefined);assert.deepEqual(campaignFrontierActions(g),[]);
});
test('actual custom seed sharing default landmark identities receives no optional Glass Harbor event',()=>{
 const text={ru:'Другой мир',en:'Another world'},seed:WorldSeed={nodes:Object.fromEntries(NODES.map(n=>[n.id,{name:text,desc:text,secret:text,poi:text}])) as WorldSeed['nodes'],npc:{name:text},boss:{name:text},front:{title:text,goal:text}};
 const g=startSession(createGame({...config,seed},low));assert.equal(g.frontier,undefined);assert.ok(!sessionView(g).actions.some(a=>a.id.startsWith('frontier:')));
});
test('pursuit exhausting Dash uses actual CON save and current speed, not average or invented d20',()=>{
 let g=startSession(createGame(config,low));g=sessionAct(g,'frontier:enable',undefined,noRoll);g=sessionAct(g,'travel:market',undefined,low);g=sessionAct(g,'frontier:pursuit',undefined,noRoll);
 g.frontier!.chase!.dashesUsed=20;g.hero.exhaustion=1;g.hero.stats.con=1;const before=g.frontier!.chase!.distanceFeet;g=sessionAct(g,'frontier:dash',undefined,(lo,hi)=>{assert.equal(hi,20);return 1;});assert.equal(g.lastRoll!.test,'save');assert.equal(g.lastRoll!.saveSucceeded,false);assert.equal(g.hero.exhaustion,2);assert.equal(g.frontier!.chase!.distanceFeet,before+20);assert.equal(g.pilot!.sheet.exhaustion,2);
});
