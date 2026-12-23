import test from 'node:test';
import assert from 'node:assert/strict';
import {createStrictBastion,rollBastionEvent2024,maxSpecialFacilitiesForLevel,DMG2024_SPECIAL_FACILITIES,issueBastionOrder,settleBastionProjects,maintainBastion,resolveBastionChoice,bastionDefenders,availableBastionOperations,type BastionRng} from '../packages/rules-engine/bastion.ts';
import {createGame,advance} from '../src/game.ts';
import {startSession,sessionAct,sessionView} from '../src/session.ts';
import {actJourney,journeyActions} from '../src/campaign-journey.ts';
import {bastionView} from '../src/campaign-bastion.ts';
const quiet=()=>{throw Error('No roll expected');};
const sequence=(...faces:number[]):BastionRng=>(lo,hi)=>{const v=faces.shift();assert.ok(v!==undefined&&v>=lo&&v<=hi,`Expected die ${lo}..${hi}, got ${v}`);return v;};
const home=(ids=['barrack','armory'])=>createStrictBastion({id:'home',level:ids.includes('gaming_hall')?9:5,day:0,catalogIds:ids.includes('gaming_hall')?[...ids,'armory','library']:ids});
test('All 100 default results persist independently of the display locale and the previous campaign table',()=>{
 const bands=[[1,50,'all_is_well'],[51,55,'attack'],[56,58,'criminal_hireling'],[59,63,'extraordinary_opportunity'],[64,72,'friendly_visitors'],[73,76,'guest'],[77,79,'lost_hirelings'],[80,83,'magical_discovery'],[84,91,'refugees'],[92,98,'request_for_aid'],[99,100,'treasure']] as const;
 const campaign=home();
 for(const locale of ['ru-RU','en-US']){
  const saved=JSON.parse(JSON.stringify({locale,campaign,legacy:{...campaign,rulesVersion:'dmg2024-rus'}}));
  assert.equal(saved.campaign.rulesVersion,'dmg2024');
  for(const [lo,hi,id] of bands)for(let n=lo;n<=hi;n++){
   assert.equal(rollBastionEvent2024(n).id,id);
   assert.equal(rollBastionEvent2024(n,saved.campaign.rulesVersion).id,id);
  }
  assert.equal(rollBastionEvent2024(55,saved.legacy.rulesVersion).id,'all_is_well');
  assert.equal(rollBastionEvent2024(55,saved.campaign.rulesVersion).id,'attack');
 }
});
test('Russian primary edition d100 covers100 faces, exact bands and no invented99–100 opportunity',()=>{
 const bands=[[1,5,'attack'],[6,13,'refugees'],[14,63,'all_is_well'],[64,67,'guest'],[68,76,'friendly_visitors'],[77,81,'extraordinary_opportunity'],[82,85,'magical_discovery'],[86,88,'criminal_hireling'],[89,91,'lost_hirelings'],[92,98,'request_for_aid'],[99,100,'treasure']] as const;
 for(const [lo,hi,id] of bands)for(let n=lo;n<=hi;n++)assert.equal(rollBastionEvent2024(n,'dmg2024-rus').id,id);
 for(const n of [0,101,NaN,1.5])assert.throws(()=>rollBastionEvent2024(n));
});
test('catalog29, level slots and feature prerequisites do not confuse tool proficiency with focus feature',()=>{
 assert.equal(DMG2024_SPECIAL_FACILITIES.length,29);assert.equal(DMG2024_SPECIAL_FACILITIES.find(d=>d.id==='training_area')!.hirelings,4);
 assert.deepEqual([4,5,9,13,17,20].map(maxSpecialFacilitiesForLevel),[0,2,4,5,6,6]);
 assert.throws(()=>createStrictBastion({id:'b',level:4,day:0,catalogIds:['armory','barrack']}),/level5/);
 assert.throws(()=>home(['barrack','war_room']),/level/);assert.throws(()=>home(['armory','armory']),/Duplicate/);
 assert.throws(()=>home(['arcane_study','barrack']),/prerequisite/);
 assert.equal(createStrictBastion({id:'b',level:5,day:0,catalogIds:['arcane_study','barrack'],capabilities:['arcane_or_tool_focus']}).facilities.length,2);
});
test('Recruit4 is free, finishes only after7days, preserves JSON reload and never exceeds12',()=>{
 let s=home();const f=s.facilities[0];assert.equal(bastionDefenders(s),0);
 assert.throws(()=>issueBastionOrder(s,6,f.id,'recruit',0),/unavailable/);
 assert.equal(issueBastionOrder(s,7,f.id,'recruit',0),0);assert.equal(bastionDefenders(s),0);
 assert.throws(()=>issueBastionOrder(s,7,f.id,'recruit',0),/unavailable/);
 settleBastionProjects(s,13,quiet);assert.equal(bastionDefenders(s),0);s=JSON.parse(JSON.stringify(s));
 settleBastionProjects(s,14,quiet);assert.equal(bastionDefenders(s),4);settleBastionProjects(s,14,quiet);assert.equal(bastionDefenders(s),4);
 for(const day of [14,21]){issueBastionOrder(s,day,f.id,'recruit',0);settleBastionProjects(s,day+7,quiet);}
 assert.equal(bastionDefenders(s),12);assert.equal(availableBastionOperations(s,28).some(q=>q.operation==='recruit'),false);
});
test('Armory cost uses current defenders and Smithy discount, stock resolves7days and is consumed by real attack dice',()=>{
 const s=home();s.facilities[0].defenders=4;
 assert.throws(()=>issueBastionOrder(s,7,s.facilities[1].id,'stock',49999),/Insufficient/);
 assert.equal(issueBastionOrder(s,7,s.facilities[1].id,'stock',50000),50000);assert.equal(s.facilities[1].stocked,undefined);
 settleBastionProjects(s,14,quiet);maintainBastion(s,14,sequence(51,1,2,3,4,5,6));
 assert.equal(bastionDefenders(s),3);assert.equal(s.facilities[1].stocked,false);assert.deepEqual(s.history.at(-1)!.rolls.map(r=>r.sides),[100,8,8,8,8,8,8]);
 const smithy=home(['armory','smithy']);assert.equal(issueBastionOrder(smithy,7,smithy.facilities[0].id,'stock',5000),5000);
});
test('unprotected attack6d6 and walled4d6 disable random special facility for next turn without charging repair',()=>{
 const s=home();maintainBastion(s,7,sequence(55,2,2,2,2,2,2,1));assert.equal(s.facilities[0].disabledUntilDay,21);
 assert.equal(availableBastionOperations(s,14).some(q=>q.facilityId===s.facilities[0].id),false);settleBastionProjects(s,21,quiet);assert.equal(s.facilities[0].disabledUntilDay,undefined);
 const walls=home();walls.fullyWalled=true;walls.facilities[0].defenders=4;maintainBastion(walls,7,sequence(51,1,2,3,4));assert.equal(bastionDefenders(walls),3);
});
test('criminal hireling player chooses rolled bribe or real arrest and replacement',()=>{
 const s=home();maintainBastion(s,7,sequence(56,1,3));assert.equal(s.pendingEvent!.amount,30000);
 assert.throws(()=>resolveBastionChoice(s,7,'pay',29999,quiet),/funds/);assert.equal(s.facilities[0].hirelings,1);
 resolveBastionChoice(s,7,'arrest',0,quiet);assert.equal(s.facilities[0].hirelings,0);assert.equal(s.facilities[0].disabledUntilDay,21);
 settleBastionProjects(s,21,quiet);assert.equal(s.facilities[0].hirelings,1);
});
test('aid uses one real d6 per sent defender and halves reward on failure; stocked Armory substitutes d8',()=>{
 const s=home();s.facilities[0].defenders=4;maintainBastion(s,7,sequence(92));assert.equal(resolveBastionChoice(s,7,'send-2',0,sequence(1,2,5)),25000);assert.equal(bastionDefenders(s),3);
 const a=home();a.facilities[0].defenders=2;a.facilities[1].stocked=true;maintainBastion(a,7,sequence(92));assert.equal(resolveBastionChoice(a,7,'send-2',0,sequence(8,8,6)),60000);assert.equal(a.facilities[1].stocked,false);
});
test('opportunity paid500GP rerolls same result and never invents loot for unresolved chapter7 content',()=>{
 const s=home();maintainBastion(s,7,sequence(59));assert.equal(resolveBastionChoice(s,7,'pay',50000,sequence(63,99,100)),-50000);assert.equal(s.pendingEvent!.id,'treasure');assert.equal(s.pendingEvent!.treasureRoll,100);assert.deepEqual(s.rewards,[]);
 assert.throws(()=>resolveBastionChoice(s,7,'accept',0,quiet),/validated DM/);
});
test('gaming hall income uses actual d100 plus actual d6 payout only at project completion',()=>{
 const s=home(['gaming_hall','barrack']);issueBastionOrder(s,7,s.facilities[0].id,'gaming',0);assert.equal(settleBastionProjects(s,13,quiet),0);
 assert.equal(settleBastionProjects(s,14,sequence(96,1,2,3,4,5,6,1,2,3,4)),31000);assert.equal(settleBastionProjects(s,14,quiet),0);
});
test('live campaign chooses2 facilities, preserves actual purse, issues paid order and maintains after real elapsed time',()=>{
 let g=startSession(createGame({heroName:'Bastion QA',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',locale:'en-US',archetype:'STRIKER',classId:'fighter',strictDnd2024:true}));
 g.hero.level=5;while(sessionView(g).actions.some(a=>a.id.startsWith('pilot:hp:'))){const choice=sessionView(g).actions.find(a=>a.id.startsWith('pilot:hp:')&&a.id.endsWith(':fixed'))!;g=sessionAct(g,choice.id,undefined,quiet);}g.minutes=0;g.journey={pace:'Normal',accountedMinute:0,bastionOffer:{enabled:true,id:'qa-home',present:true,facilities:[]}};
 actJourney(g,'journey:bastion:select:barrack',quiet);actJourney(g,'journey:bastion:select:armory',quiet);actJourney(g,'journey:bastion:found',quiet);
 assert.equal(bastionView(g)!.defenders,0);assert.equal(journeyActions(g).some(a=>a.id==='journey:bastion:maintain'),false);
 advance(g,7*1440,0,quiet);const barrack=g.journey!.bastion!.facilities[0].id;
 g=sessionAct(g,'journey:bastion:order:'+barrack+':recruit',undefined,quiet);advance(g,7*1440,0,quiet);assert.equal(bastionView(g)!.defenders,4);
 const saved=JSON.stringify(g);assert.throws(()=>actJourney(g,'journey:bastion:maintain',()=>101),/Invalid/);assert.equal(JSON.stringify(g),saved);
 actJourney(g,'journey:bastion:maintain',sequence(68,4));const gold=g.hero.gold;actJourney(g,'journey:bastion:decision:accept',quiet);assert.equal(g.hero.gold,gold+400);
 const loaded=JSON.parse(JSON.stringify(g));assert.equal(bastionView(loaded)!.defenders,4);assert.equal(bastionView(loaded)!.lastTurn!.moneyCp,40000);
});

test('table projection includes only authenticated owners private event/choices; shared board has no private dice or rewards',async()=>{
 const {makeScene}=await import('../src/table-scene.ts');const {projectTableBastion}=await import('../src/table-world.ts');
 const cfg={heroName:'Owner',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',locale:'en-US' as const,archetype:'STRIKER' as const,classId:'fighter' as const,strictDnd2024:true};
 const s=makeScene(cfg,1,true);const one=startSession(createGame(cfg)),two=startSession(createGame({...cfg,heroName:'Other'}));
 one.hero.level=5;one.journey={pace:'Normal',accountedMinute:0,bastion:home()};s.actors={one,two};s.floor='one';
 const h=one.journey.bastion as ReturnType<typeof home>;maintainBastion(h,7,sequence(68,6));h.rewards.push({id:'secret-item',quantity:1,day:7});
 const publicView=JSON.stringify(projectTableBastion(s));const otherView=JSON.stringify(projectTableBastion(s,'two'));
 for(const view of [publicView,otherView]){assert.equal(view.includes('secret-item'),false);assert.equal(view.includes('60000'),false);assert.equal(view.includes('rolls'),false);assert.equal(view.includes('pendingEvent'),false);}
 const own=projectTableBastion(s,'one')!;assert.equal('pendingEvent' in own&&own.pendingEvent!.amount,60000);assert.ok(own.actions.length);
});

test('Arcane Study and Sanctuary produce selected goods after7days with exact book cost',()=>{
 const s=createStrictBastion({id:'mage-home',level:5,day:0,catalogIds:['arcane_study','sanctuary'],capabilities:['arcane_or_tool_focus','holy_or_druidic_focus']});
 assert.equal(issueBastionOrder(s,7,s.facilities[0].id,'blank_book',1000),1000);assert.equal(issueBastionOrder(s,7,s.facilities[1].id,'holy_symbol',0),0);
 settleBastionProjects(s,13,quiet);assert.equal(s.rewards.length,0);settleBastionProjects(s,14,quiet);assert.deepEqual(s.rewards.map(r=>[r.id,r.quantity]),[['blank_book',1],['holy_symbol',1]]);
});
test('Garden requires explicit type; medicinal harvest creates herbs rather than a fabricated finished potion',()=>{
 assert.throws(()=>createStrictBastion({id:'g',level:5,day:0,catalogIds:['garden','barrack']}),/type selection/);
 const s=createStrictBastion({id:'g',level:5,day:0,catalogIds:['garden~medicinal','garden~food']});
 issueBastionOrder(s,7,s.facilities[0].id,'healing_potion_herbs',0);issueBastionOrder(s,7,s.facilities[1].id,'ration_days',0);settleBastionProjects(s,14,quiet);
 assert.deepEqual(s.rewards.map(r=>[r.id,r.quantity]),[['healing_potion_herbs',1],['ration_days',100]]);assert.equal(s.rewards.some(r=>r.id==='potion'),false);
});
test('regular orders require actual home location or explicit Sending; Library learns authored unknown fact only when owner hears it at home',()=>{
 const g=startSession(createGame({heroName:'Research QA',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',locale:'en-US',archetype:'STRIKER',classId:'fighter',strictDnd2024:true}));g.hero.level=5;g.minutes=0;
 g.journey={pace:'Normal',accountedMinute:0,bastionOffer:{enabled:true,id:'library-home',homeNode:g.node,facilities:[]}};
 g.secrets=[{text:{ru:'Подлинная тайна мира.',en:'An authored world secret.'},revealed:false}];
 actJourney(g,'journey:bastion:select:library',quiet);actJourney(g,'journey:bastion:select:barrack',quiet);actJourney(g,'journey:bastion:found',quiet);
 advance(g,7*1440,0,quiet);const homeNode=g.node;g.node='elsewhere';assert.equal(journeyActions(g).some(a=>a.id.includes(':order:')),false);g.node=homeNode;
 actJourney(g,'journey:bastion:order:library-1:research_0',quiet);advance(g,7*1440,0,quiet);assert.equal(g.secrets[0].revealed,false);
 actJourney(g,'journey:bastion:collect:0',quiet);assert.equal(g.secrets[0].revealed,true);assert.throws(()=>actJourney(g,'journey:bastion:collect:0',quiet),/unavailable/);
});

test('market scene retains the authenticated owners Bastion commands alongside shopping',async()=>{
 const {makeScene,sceneActions,resolveExploration}=await import('../src/table-scene.ts');
 const cfg={heroName:'Market Home QA',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',locale:'en-US' as const,archetype:'STRIKER' as const,classId:'fighter' as const,strictDnd2024:true};
 const s=makeScene(cfg,1,true),g=startSession(createGame(cfg));s.phase='explore';s.floor='owner';s.actors={owner:g};
 const market=s.campaign!.graph.nodes.find(n=>n.role==='market')!;assert.ok(market);s.campaign!.current=market.id;g.node=market.id;g.hero.level=5;g.minutes=7*1440;
 g.journey={pace:'Normal',accountedMinute:g.minutes,bastion:home(),bastionOffer:{enabled:true,id:'home',homeNode:market.id,facilities:[]}};
 const {enterMarket}=await import('../src/society.ts');enterMarket(g,()=>1);g.society!.shop=true;const id='journey:bastion:order:barrack-1:recruit';assert.ok(sceneActions(s,'owner').some(a=>a.id===id));assert.equal(sceneActions(s,'other').some(a=>a.id===id),false);
 resolveExploration(s,['owner'],'owner',id,quiet);assert.equal((g.journey.bastion as ReturnType<typeof home>).facilities[0].project!.operation,'recruit');
});
