import test from 'node:test'
import assert from 'node:assert/strict'
import {ensureHeroPurse,readHeroPurse,heroGold,purseToCopper,purseCoinCount,purseWeightLb,copperToPurse,spendPurse,creditPurse,spendHeroCopper,creditHeroCoins,setHeroPurse,purseView,type Purse2024} from '../src/economy-purse.ts'
import {createGame,act,view} from '../src/game.ts'
import {hydrateState} from '../src/persistence.ts'
import {startSession,sessionAct} from '../src/session.ts'
import {enterMarket,tradeAction} from '../src/society.ts'
import {campaignMarketCarrying,campaignMarketTrade,campaignMarketCount} from '../src/campaign-market.ts'
import {journeyEncumbrance,journeyTravelMinutes,actJourney} from '../src/campaign-journey.ts'
const low=(lo:number)=>lo
const cfg={heroName:'Coin QA',locale:'en-US' as const,setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',archetype:'STRIKER' as const,classId:'fighter' as const,speciesId:'human' as const,backgroundId:'soldier' as const,strictDnd2024:true}
const coins=(partial:Partial<Purse2024>):Purse2024=>({cp:0,sp:0,ep:0,gp:0,pp:0,...partial})
test('D20 exact five-denomination conversion, count, weight and deterministic merchant change preserve total value',()=>{
 const p={cp:15,sp:8,ep:0,gp:62,pp:1}
 assert.equal(purseToCopper(p),7295);assert.equal(purseCoinCount(p),86);assert.equal(purseWeightLb(p),86/50)
 assert.deepEqual(spendPurse(coins({gp:1}),1),coins({cp:9,sp:4,ep:1}))
 assert.deepEqual(spendPurse(coins({ep:3,sp:9}),100),coins({ep:1,sp:9}))
 assert.deepEqual(creditPurse(coins({ep:3}),coins({gp:1})),coins({ep:3,gp:1}))
 for(let total=0;total<=500;total++)for(const cost of [0,1,7,49,50,99,total].filter(v=>v<=total)){
  const result=spendPurse(copperToPurse(total),cost);assert.equal(purseToCopper(result),total-cost)
 }
 const initial=JSON.stringify(p);assert.throws(()=>spendPurse(p,8000),/Insufficient/);assert.equal(JSON.stringify(p),initial)
 for(const invalid of [-1,.001,NaN,Infinity])assert.throws(()=>spendPurse(p,invalid))
 assert.throws(()=>purseToCopper(coins({cp:.1})));assert.throws(()=>purseToCopper(coins({pp:Number.MAX_SAFE_INTEGER})))
})
test('D20 legacy migration executes once, records policy, keeps wealth, preserves existing counts and derives the compatibility gold field after JSON/structuredClone',()=>{
 const game=createGame(cfg,low),{purse:_p,purseMigration:_m,...oldHero}=game.hero
 const old={...game,hero:{...oldHero,gold:62.95}}
 const migrated=hydrateState(JSON.stringify(old));assert.deepEqual(migrated.hero.purse,coins({pp:6,gp:2,ep:1,sp:4,cp:5}));assert.equal(migrated.hero.gold,62.95)
 assert.deepEqual(migrated.hero.purseMigration,{source:'legacy-gold',policy:'descending-exact-change-v1',totalCp:6295})
 const reloaded=hydrateState(JSON.stringify(migrated));assert.deepEqual(reloaded.hero.purse,migrated.hero.purse);assert.deepEqual(reloaded.hero.purseMigration,migrated.hero.purseMigration)
 setHeroPurse(reloaded.hero,coins({cp:15,sp:8,ep:7,gp:62,pp:1}))
 const cloned=structuredClone(reloaded);cloned.hero.gold=999999
 ensureHeroPurse(cloned.hero);assert.equal(cloned.hero.gold,76.45);assert.deepEqual(cloned.hero.purse,reloaded.hero.purse)
 const before=readHeroPurse(cloned.hero);assert.throws(()=>{cloned.hero.gold=.001});assert.deepEqual(cloned.hero.purse,before)
 cloned.hero.gold+=5;assert.equal(purseToCopper(cloned.hero.purse!),8145);assert.equal(cloned.hero.gold,81.45)
})
test('D20 pure purse projection never normalizes or mutates the owned denomination composition',()=>{
 const hero={gold:0,purse:coins({cp:100,sp:3,ep:2,gp:1,pp:4})},before=JSON.stringify(hero)
 const p=purseView(hero);assert.deepEqual(p.denominations,hero.purse);assert.equal(p.coinCount,110);assert.equal(p.weightLb,2.2);assert.equal(heroGold(hero),43.3)
 p.denominations.cp=0;assert.equal(JSON.stringify(hero),before)
})
test('D20 real market uses the same purse for exact purchase, change and sale and retains denominations after JSON',()=>{
 const g=startSession(createGame(cfg,low));g.node='market';enterMarket(g,()=>4);tradeAction(g,'market:open')
 setHeroPurse(g.hero,coins({gp:1}));const weight=campaignMarketCarrying(g)
 campaignMarketTrade(g,'torch','buy','indifferent')
 assert.equal(g.hero.gold,.99);assert.deepEqual(g.hero.purse,coins({cp:9,sp:4,ep:1}));assert.equal(campaignMarketCount(g,'torch'),1)
 assert.equal(campaignMarketCarrying(g).totalCoins,14);assert.equal(campaignMarketCarrying(g).gearWeightLb,weight.gearWeightLb+1)
 const reload=hydrateState(JSON.stringify(g));assert.deepEqual(reload.hero.purse,g.hero.purse)
 campaignMarketTrade(reload,'torch','sell','indifferent');assert.equal(reload.hero.gold,.99);assert.deepEqual(reload.hero.purse,g.hero.purse)
 assert.equal(campaignMarketCount(reload,'torch'),0)
})
test('D19 real purse coin mass overrides stale journey coin totals and change can make an otherwise affordable pickup too heavy',()=>{
 const g=startSession(createGame(cfg,low));g.node='market';enterMarket(g,()=>4);tradeAction(g,'market:open')
 g.hero.stats.str=1;setHeroPurse(g.hero,coins({gp:1}))
 g.journey={pace:'Normal',accountedMinute:g.minutes,carry:{gearWeightLb:14.98,totalCoins:0}}
 assert.equal(journeyEncumbrance(g)?.totalWeightLb,15)
 creditHeroCoins(g.hero,coins({cp:1}));assert.equal(journeyEncumbrance(g)?.totalWeightLb,15.02);assert.throws(()=>journeyTravelMinutes(g,'archive'),/capacity/)
 setHeroPurse(g.hero,coins({gp:1}));g.hero.stats.str=5;g.journey!.carry!.gearWeightLb=74
 // 74lb gear + 1lb torch + 14 coins of change exceeds 75lb; old one-coin mass would fit.
 const before=JSON.stringify(g);assert.throws(()=>campaignMarketTrade(g,'torch','buy','indifferent'),/capacity/);assert.equal(JSON.stringify(g),before)
 g.journey!.carry!.gearWeightLb=72;campaignMarketTrade(g,'torch','buy','indifferent');assert.equal(g.journey!.carry!.gearWeightLb,73);assert.equal(journeyEncumbrance(g)?.totalWeightLb,73.28)
})
test('D20 actual donation, loot, lifestyle and SQLite-ready serialized actions all use one purse',()=>{
 const g=createGame(cfg,low);assert.deepEqual(g.hero.purse,coins({gp:25}))
 g.node='market';const donated=act(g,'donate',undefined,low);assert.equal(donated.hero.gold,10);assert.equal(purseToCopper(donated.hero.purse!),1000);assert.equal(view(donated).hero.gold,10)
 const session=startSession(createGame(cfg,low));const chest=Object.values(session.objects!)[0];chest.locked=false;session.node='archive'
 const before=heroGold(session.hero),looted=sessionAct(session,'object:loot',undefined,low)
 assert.equal(heroGold(looted.hero),before+5);assert.equal(purseToCopper(looted.hero.purse!),Math.round((before+5)*100))
 looted.journey={pace:'Normal',accountedMinute:looted.minutes,downtime:{lifestyles:['Modest']}}
 actJourney(looted,'journey:lifestyle:Modest',low);assert.equal(heroGold(looted.hero),before+4)
 assert.equal(hydrateState(JSON.stringify(looted)).hero.gold,before+4)
})
