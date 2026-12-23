import {setHeroPurse,creditHeroCoins} from '../src/economy-purse.ts';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openStore} from '../src/store.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../src/game.ts';
import {startSession,sessionAct,sessionView} from '../src/session.ts';
import {makeScene,resolveExploration,sceneActions} from '../src/table-scene.ts';
import {tableWorldTravel,tableWorldActions} from '../src/table-world.ts';
import {actJourney,journeyActions,journeyCheckAdvantage,journeyTravelMinutes,settleJourneyTime,journeyCanRecoverExhaustion,journeyEncumbrance,assertJourneyPickup} from '../src/campaign-journey.ts';
const cfg={heroName:'Journey QA',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',locale:'en-US' as const,archetype:'STRIKER' as const,classId:'fighter' as const,strictDnd2024:true};
const high=(lo:number,hi:number)=>hi;
const quiet=()=>{throw Error('No die should be rolled');};
function actor(){const g=startSession(createGame(cfg));g.minutes=0;g.journey={pace:'Normal',accountedMinute:0};return g;}
function supplied(food=10,water=10){const g=actor();g.journey!.supplies={foodLb:food,waterGallons:water,size:'Medium',daysWithoutFood:0};return g;}

test('live journey decisions apply PHB2024 pace check effects and authored duration without invented route miles',()=>{
 const g=actor();assert.ok(journeyActions(g).some(a=>a.id==='journey:pace:Fast'));
 assert.equal(actJourney(g,'journey:pace:Fast',quiet),true);
 assert.equal(journeyCheckAdvantage(g,'perception'),-1);assert.equal(journeyCheckAdvantage(g,'survival'),-1);assert.equal(journeyCheckAdvantage(g,'stealth'),-1);
 assert.equal(journeyTravelMinutes(g,'archive'),22.5);
 actJourney(g,'journey:pace:Slow',quiet);assert.equal(journeyCheckAdvantage(g,'perception'),1);assert.equal(journeyCheckAdvantage(g,'survival'),1);assert.equal(journeyCheckAdvantage(g,'stealth'),0);
 assert.equal(journeyTravelMinutes(g,'archive'),45);
 g.journey!.routes={[g.node+':archive']:{miles:6,difficultTerrain:true}};
 assert.equal(journeyTravelMinutes(g,'archive'),360);
 assert.throws(()=>actJourney(g,'journey:pace:Turbo',quiet),/unavailable/);
});

test('unknown provision and weight histories stay unknown; no inventory is invented on load',()=>{
 const g=actor();assert.equal(journeyEncumbrance(g),null);settleJourneyTime(g,0,1440,quiet);
 assert.equal(g.hero.exhaustion,0);assert.equal(g.journey!.supplies,undefined);
 assert.throws(()=>assertJourneyPickup(g,1),/manifest/);
 const legacy=actor();legacy.journey=undefined;settleJourneyTime(legacy,0,1440,quiet);assert.equal(legacy.journey,undefined);
});

test('complete carried weight uses real canonical coin/capacity boundaries and blocks only evidenced excess',()=>{
 const g=actor();g.hero.stats.str=10;setHeroPurse(g.hero,{cp:50,sp:0,ep:0,gp:0,pp:0});g.journey!.carry={gearWeightLb:149,totalCoins:50};
 assert.equal(journeyEncumbrance(g)?.totalWeightLb,150);assert.equal(assertJourneyPickup(g,0).pickupAllowed,true);
 assert.throws(()=>assertJourneyPickup(g,0,1),/capacity/);assert.throws(()=>assertJourneyPickup(g,-1),/Invalid/);
 creditHeroCoins(g.hero,{cp:1,sp:0,ep:0,gp:0,pp:0});assert.throws(()=>journeyTravelMinutes(g,'archive'),/capacity/);
});

test('elapsed day debits measured food and water once across repeated settlement and JSON reload',()=>{
 const g=supplied(2,2);settleJourneyTime(g,0,1439,quiet);assert.equal(g.journey!.supplies!.foodLb,2);
 settleJourneyTime(g,1439,1440,quiet);assert.equal(g.journey!.supplies!.foodLb,1);assert.equal(g.journey!.supplies!.waterGallons,1);
 const after=JSON.stringify(g);settleJourneyTime(g,0,1440,quiet);assert.equal(JSON.stringify(g),after);
 const loaded=JSON.parse(after);settleJourneyTime(loaded,1440,2880,quiet);assert.equal(loaded.journey.supplies.foodLb,0);assert.equal(loaded.hero.exhaustion,0);
});

test('exact half rations do not invent 2014 saves or dehydration exhaustion',()=>{
 const g=supplied(.5,.5);settleJourneyTime(g,0,1440,quiet);assert.equal(g.hero.exhaustion,0);assert.equal(g.journey!.events![0].foodSave,undefined);
});

test('2024 malnutrition makes one CON10 save below half food and dehydration adds its own exhaustion',()=>{
 const g=supplied(.25,.25);const before=g.hero.exhaustion;let calls=0;
 settleJourneyTime(g,0,1440,(lo,hi)=>{calls++;assert.deepEqual([lo,hi],[1,20]);return 1;});
 assert.equal(calls,1);assert.equal(g.hero.exhaustion,before+2);
 assert.equal(g.journey!.events![0].foodSave!.face,1);assert.equal(journeyCanRecoverExhaustion(g),false);
 const valid=supplied(.25,1);settleJourneyTime(valid,0,1440,high);assert.equal(valid.hero.exhaustion,0);
});

test('five foodless days automatically cause malnutrition without a fifth-day free save',()=>{
 const g=supplied(0,5);let calls=0;
 for(let day=1;day<=5;day++)settleJourneyTime(g,(day-1)*1440,day*1440,(lo,hi)=>{calls++;return hi;});
 assert.equal(calls,4);assert.equal(g.hero.exhaustion,1);assert.equal(g.journey!.supplies!.daysWithoutFood,5);
});

test('full food/water clears deprivation recovery locks and malformed RNG cannot partially debit stock',()=>{
 const g=supplied(1,0);settleJourneyTime(g,0,1440,quiet);assert.equal(journeyCanRecoverExhaustion(g),false);
 g.journey!.supplies!.foodLb=1;g.journey!.supplies!.waterGallons=1;settleJourneyTime(g,1440,2880,quiet);assert.equal(journeyCanRecoverExhaustion(g),true);
 const invalid=supplied(0,1),before=JSON.stringify(invalid);assert.throws(()=>settleJourneyTime(invalid,0,1440,()=>21),/Invalid/);assert.equal(JSON.stringify(invalid),before);
});

test('lifestyle requires explicitly offered downtime, charges exact copper value and does not charge twice',()=>{
 const g=supplied(0,0);assert.equal(journeyActions(g).some(a=>a.id.includes('lifestyle')),false);
 g.journey!.downtime={lifestyles:['Modest']};const gold=g.hero.gold;
 actJourney(g,'journey:lifestyle:Modest',quiet);assert.equal(g.hero.gold,gold-1);
 assert.throws(()=>actJourney(g,'journey:lifestyle:Modest',quiet),/unavailable/);
 settleJourneyTime(g,0,1440,quiet);assert.equal(g.hero.exhaustion,0);assert.equal(g.hero.gold,gold-1);
});

test('Bastions require DM authorization, canonical facility selection and real seven-day orders',()=>{
 const g=actor();g.hero.level=5;assert.equal(journeyActions(g).some(a=>a.id.includes('bastion')),false);
 g.journey!.bastionOffer={enabled:true,id:'real-home',present:true,facilities:[]};
 g.hero.level=4;assert.throws(()=>actJourney(g,'journey:bastion:select:barrack',quiet),/unavailable/);
 g.hero.level=5;actJourney(g,'journey:bastion:select:barrack',quiet);actJourney(g,'journey:bastion:select:armory',quiet);
 actJourney(g,'journey:bastion:found',quiet);assert.equal(g.journey!.bastion!.facilities.length,2);
 g.minutes=6*1440;assert.throws(()=>actJourney(g,'journey:bastion:maintain',quiet),/unavailable/);
 g.minutes=7*1440;setHeroPurse(g.hero,{cp:0,sp:0,ep:0,gp:100,pp:0});const gold=g.hero.gold;actJourney(g,'journey:bastion:order:armory-2:stock',quiet);
 assert.equal(g.hero.gold,gold-100);assert.equal(g.journey!.bastion!.lastTurnDay,7);
 assert.throws(()=>actJourney(g,'journey:bastion:order:armory-2:stock',quiet),/unavailable/);
});

test('real table route action advances explicit authored time for every actor and records unknown legacy time honestly',()=>{
 const s=makeScene(cfg,1,true);s.phase='explore';s.actors={one:actor(),two:actor()};s.floor='one';
 s.campaign!.routes=undefined; // Retained saves predate new-world route authoring.
 const from=s.campaign!.current,target=s.campaign!.graph.nodes.find(n=>n.id===from)!.links[0];
 assert.ok(tableWorldActions(s).some(a=>a.id==='travel:'+target));
 s.campaign!.routeMinutes={[from+':'+target]:60};actJourney(s.actors.one,'journey:pace:Fast',quiet);
 tableWorldTravel(s,['one','two'],target,quiet);assert.equal(s.actors.one.minutes,45);assert.equal(s.actors.two.minutes,45);assert.equal(s.campaign!.lastTravel!.minutes,45);
 const next=s.campaign!.graph.nodes.find(n=>n.id===target)!.links[0];tableWorldTravel(s,['one','two'],next,quiet);
 assert.equal(s.campaign!.lastTravel!.minutes,null);assert.equal(s.actors.one.minutes,45);
 const before=JSON.stringify(s);assert.throws(()=>tableWorldTravel(s,['one','two'],'not-linked',quiet),/unavailable/);assert.equal(JSON.stringify(s),before);
});


test('public solo actions retain the travel pace and settle daily supplies through actual game advancement',()=>{
 let g=supplied(1,1);g.minutes=1430;g.journey!.accountedMinute=1430;
 assert.ok(sessionView(g).actions.some(a=>a.id==='journey:pace:Fast'));
 g=sessionAct(g,'journey:pace:Fast',undefined,high);
 const target=g.graph.find(n=>n.id===g.node)!.links.find(id=>id!=='spire')!;
 g=sessionAct(g,'travel:'+target,undefined,high);
 assert.equal(g.minutes,1452.5);assert.equal(g.journey!.supplies!.foodLb,0);assert.equal(g.journey!.supplies!.waterGallons,0);assert.equal(g.hero.exhaustion,0);
 const saved=JSON.parse(JSON.stringify(g));assert.equal(saved.journey.pace,'Fast');assert.equal(saved.journey.events.length,1);
});

test('public table exploration routes journey choices and then uses the chosen party pace',()=>{
 const s=makeScene(cfg,1,true);s.phase='explore';s.actors={one:actor(),two:actor()};s.floor='one';
 assert.ok(sceneActions(s,'one').some(a=>a.id==='journey:pace:Slow'));
 resolveExploration(s,['one','two'],'one','journey:pace:Slow',high);
 const from=s.campaign!.current,to=s.campaign!.graph.nodes.find(n=>n.id===from)!.links[0];s.campaign!.routeMinutes={[from+':'+to]:60};
 resolveExploration(s,['one','two'],'one','travel:'+to,high);
 assert.equal(s.actors.one.minutes,90);assert.equal(s.actors.two.minutes,90);assert.equal(s.actors.two.journey!.pace,'Slow');
});


test('public CREATE and TURN persist journey pace and actual travel time, and duplicate TURN cannot travel again',async()=>{
 const out=resolve('.local','campaign-journey-'+randomUUID());mkdirSync(out,{recursive:true});const file=resolve(out,'proof.sqlite');
 let store=openStore(file);const db=new DatabaseSync(file);db.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY');
 const campaign_id=randomUUID(),player_id=randomUUID();
 const request=(type:string,action:string,state_version:number)=>({type,action,state_version,campaign_id,player_id,turn_id:randomUUID()});
 try{
  const created=await store.handle({...request('CREATE','',0),config:{...cfg,worldPrompt:'Frontier routes'},offline:true});
  const fast=await store.handle(request('TURN','journey:pace:Fast',created.state_version));
  const row=()=>String(db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id)!.state),before=JSON.parse(row());
  const target=fast.view.actions.find(a=>a.id.startsWith('travel:'))!.id;
  const turn=request('TURN',target,fast.state_version);const traveled=await store.handle(turn),after=row(),state=JSON.parse(after);
  assert.equal(state.journey.pace,'Fast');assert.equal(state.minutes-before.minutes,22.5);
  store.close();store=openStore(file);
  const duplicate=await store.handle(turn);assert.equal(duplicate.result,'duplicate');assert.equal(row(),after);assert.equal(duplicate.state_version,traveled.state_version);
  writeFileSync(resolve(out,'report.json'),JSON.stringify({status:'pass',scope:'Public CREATE, journey pace TURN, travel TURN, retained SQLite reopen and duplicate replay',minutesBefore:before.minutes,minutesAfter:state.minutes,pace:state.journey.pace,duplicate:duplicate.result,files:['src/campaign-journey.ts','src/table-world.ts','tests/campaign-journey.test.ts'],boundary:'Default provisions, complete carry manifests, table route durations and DM Bastion content remain explicit data requirements; browser and owner acceptance not performed'},null,2));
 }finally{db.close();store.close();}
});
