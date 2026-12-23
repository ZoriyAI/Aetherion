import {test}from'node:test';
import assert from'node:assert/strict';
import {createGame,act,view,encounterSheet}from'../src/game.ts';
import {buildWorldRoster}from'../src/world-roster.ts';
import type {Config}from'../src/contract.ts';
import {startSession,type Session}from'../src/session.ts';
import {tradeAction,enterMarket,marketActions}from'../src/society.ts';
import {campaignMarketCount,campaignMarketConsume,campaignMarketCarrying,campaignMarketInventoryView,campaignMarketQuote,campaignMarketTrade,campaignMarketEquip}from'../src/campaign-market.ts';
const high=(lo:number,hi:number)=>hi;
const game=()=>{const config:Config={heroName:'Market QA',locale:'en-US',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',archetype:'STRIKER',classId:'fighter',speciesId:'human',backgroundId:'soldier',strictDnd2024:true};config.worldRoster=buildWorldRoster(config,'market-qa');const g=startSession(createGame(config,high))as Session;g.node='market';g.hero.gold=200;enterMarket(g,()=>4);tradeAction(g,'market:open');return g;};
test('live game shop sells useful retained goods and a purchased dagger changes actual held weapon',()=>{
 let g=game();assert.ok(marketActions(g).some(a=>a.id==='market:buy:dagger'));
 g=act(g,'market:buy:dagger',undefined,high)as Session;assert.equal(campaignMarketCount(g,'dagger'),1);assert.equal(g.hero.gold,198);
 g=act(g,'market:equip:stow',undefined,high)as Session;g=act(g,'market:equip:dagger',undefined,high)as Session;
 assert.equal(g.pilot!.sheet.equipment!.weapon,'dagger');assert.equal(encounterSheet(g).weaponDice.sides,4);assert.ok(campaignMarketInventoryView(g).some(i=>i.id==='market:dagger'&&i.equipped));
 assert.throws(()=>campaignMarketTrade(g,'dagger','sell','indifferent'));
 campaignMarketEquip(g,'stow');campaignMarketTrade(g,'dagger','sell','indifferent');assert.equal(campaignMarketCount(g,'dagger'),0);assert.equal(g.hero.gold,199);
});
test('real purchased armor and shield use character AC, hands and don/doff durations',()=>{
 const g=game();tradeAction(g,'market:buy:leather');tradeAction(g,'market:equip:doff-armor');const before=g.minutes;
 tradeAction(g,'market:equip:leather');assert.equal(g.minutes,before+1);assert.equal(g.hero.ac,11+Math.floor((g.pilot!.sheet.abilities.dex-10)/2));
 tradeAction(g,'market:buy:shield');assert.throws(()=>campaignMarketEquip(g,'shield'),'two-handed weapon requires stowing');campaignMarketEquip(g,'stow');const ac=g.hero.ac;campaignMarketEquip(g,'shield');assert.equal(g.hero.ac,ac+2);
});
test('held light goods have exact copper prices, persist and consume without generating inventory',()=>{
 const g=game();const before=g.hero.gold;tradeAction(g,'market:buy:torch');tradeAction(g,'market:buy:tinderbox');tradeAction(g,'market:buy:oil');assert.equal(g.hero.gold,before-.61);
 const reloaded=JSON.parse(JSON.stringify(g))as Session;assert.equal(campaignMarketCount(reloaded,'torch'),1);campaignMarketConsume(reloaded,'torch');assert.equal(campaignMarketCount(reloaded,'torch'),0);assert.throws(()=>campaignMarketConsume(reloaded,'torch'));assert.throws(()=>campaignMarketConsume(reloaded,'oil',0));assert.throws(()=>campaignMarketConsume(reloaded,'tinderbox'));
});
test('world10 quotes preserve anti-arbitrage, gold precision and known weight guards with explicit unknown coverage',()=>{
 const g=game();for(const mood of ['friendly','indifferent','hostile']as const){g.society!.discount=true;for(const id of ['torch','potion','chain-mail']as const)assert.ok(campaignMarketQuote(g,id,'buy',mood)>=campaignMarketQuote(g,id,'sell',mood));}
 g.society!.discount=false;const snapshot=JSON.stringify(g);assert.throws(()=>{g.hero.gold=.001});assert.equal(JSON.stringify(g),snapshot);
 g.hero.gold=200;g.hero.stats.str=1;assert.throws(()=>campaignMarketTrade(g,'chain-mail','buy','indifferent'));assert.equal(campaignMarketCount(g,'chain-mail'),0);
 const load=campaignMarketCarrying(g);assert.ok(load.gearWeightLb>0);assert.equal(load.totalCoins,47);assert.equal(load.complete,false);g.inventory.cloak=1;assert.ok(campaignMarketCarrying(g).unknownIds.includes('cloak'));
});
test('real committed barter check lowers market prices and cannot repeat during the same visit',()=>{
 let g=game();const before=campaignMarketQuote(g,'potion','buy','indifferent');g=act(act(g,'market:haggle',undefined,high),'roll',undefined,high)as Session;
 assert.ok(g.lastRoll);assert.equal(g.society!.discount,true);assert.ok(campaignMarketQuote(g,'potion','buy','indifferent')<before);assert.throws(()=>act(g,'market:haggle',undefined,high));assert.ok(view(g).actions.length>0);
});
test('Light weapons require two distinct copies; the second hand, sale and carrying agree',()=>{
 const g=game();
 const has=(id:string)=>marketActions(g).some(a=>a.id==='market:'+id)
 tradeAction(g,'market:equip:stow');tradeAction(g,'market:buy:dagger');tradeAction(g,'market:equip:dagger')
 const weight=campaignMarketCarrying(g).gearWeightLb
 assert.equal(has('equip:offhand:dagger'),false);assert.throws(()=>tradeAction(g,'market:equip:offhand:dagger'),/distinct/)
 tradeAction(g,'market:buy:dagger');assert.ok(has('equip:offhand:dagger'));tradeAction(g,'market:equip:offhand:dagger')
 assert.equal(g.pilot!.sheet.equipment!.offhand,'dagger');assert.equal(campaignMarketCarrying(g).gearWeightLb,weight+1)
 assert.equal(has('sell:dagger'),false);assert.throws(()=>tradeAction(g,'market:sell:dagger'),/Stow/)
 tradeAction(g,'market:equip:stow-offhand');assert.ok(has('sell:dagger'));tradeAction(g,'market:sell:dagger')
 assert.equal(g.pilot!.sheet.equipment!.weapon,'dagger');assert.equal(campaignMarketCount(g,'dagger'),1)
 assert.equal(has('sell:dagger'),false);assert.equal(campaignMarketCarrying(g).gearWeightLb,weight)
})
test('a real market can equip a Light pair or a two-handed club, never all three',()=>{
 const g=game();const balance=g.hero.gold;const weight=campaignMarketCarrying(g).gearWeightLb
 for(const key of ['shortsword','sickle','greatclub'])tradeAction(g,'market:buy:'+key)
 assert.equal(g.hero.gold,balance-11.2);assert.equal(campaignMarketCarrying(g).gearWeightLb,weight+14)
 tradeAction(g,'market:equip:shortsword');tradeAction(g,'market:equip:offhand:sickle')
 assert.throws(()=>tradeAction(g,'market:equip:greatclub'),/Light/);assert.equal(g.pilot!.sheet.equipment!.offhand,'sickle')
 tradeAction(g,'market:equip:stow');tradeAction(g,'market:equip:greatclub')
 assert.equal(g.pilot!.sheet.equipment!.hands,2);assert.equal(g.pilot!.sheet.equipment!.offhand,null)
 assert.equal(encounterSheet(g).weaponDice.sides,8);assert.equal(campaignMarketCarrying(g).gearWeightLb,weight+14)
})
test('a weapon stowed in battle retains weight before a market visit; a sold copy cannot be redrawn',async()=>{
 const {ensureClassCombat}=await import('../src/class-actions.ts')
 const g=game(),gear=g.pilot!.sheet.equipment!,state=ensureClassCombat(g)
 const weight=campaignMarketCarrying(g).gearWeightLb
 g.society!.market=undefined
 state.stowedWeapon={weapon:gear.weapon!,hands:gear.hands};gear.weapon=null;gear.hands=1
 assert.equal(campaignMarketCarrying(g).gearWeightLb,weight)
 enterMarket(g,()=>4);tradeAction(g,'market:open');tradeAction(g,'market:buy:dagger');tradeAction(g,'market:equip:dagger')
 assert.equal(g.classCombat!.stowedWeapon,undefined)
 g.classCombat!.stowedWeapon={weapon:'dagger',hands:1};g.pilot!.sheet.equipment!.weapon=null
 tradeAction(g,'market:sell:dagger');assert.equal(g.classCombat!.stowedWeapon,undefined)
 assert.equal(campaignMarketCarrying(g).gearWeightLb,weight)
})
