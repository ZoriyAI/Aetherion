import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {CLASS_CATALOG,addClassLevel,buildCharacter,chooseLevelHitPoints,chooseSubclass,chooseAbilityScoreImprovement,spendCharacterSlot,type ClassCharacter} from '../src/classes.ts';
import {createGame,milestone,modifier,createBalanceHero} from '../src/game.ts';
import {startSession,sessionAct,sessionView,type Session} from '../src/session.ts';
import {openStore} from '../src/store.ts';
import {soloFixtureJson} from './fixtures/tactical-state.ts';
import type {Config} from '../src/contract.ts';

const origin={speciesId:'elf' as const,backgroundId:'guard' as const,bonuses:{str:2,wis:1}};
const versatile={str:14,dex:14,con:14,int:14,wis:14,cha:14};
const cfg:Config={heroName:'HP explorer',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',locale:'en-US',archetype:'STRIKER',classId:'fighter',speciesId:'elf',backgroundId:'guard',originBonuses:{str:2,wis:1},strictDnd2024:true};
const hpActions=(g:Session)=>sessionView(g).actions.filter(a=>a.id.startsWith('pilot:hp:'));
function earnedLevel(){
 let g=startSession(createGame(cfg));
 g.hero.hp-=3;
 const before={hp:g.hero.hp,maxHp:g.hero.maxHp};
 milestone(g,'dice-level-earned',100);
 assert.equal(g.hero.maxHp,before.maxHp,'legacy game leveling must not issue fixed HP before a choice');
 assert.equal(g.hero.hp,before.hp);
 // A legitimate earlier action remains available and performs normal synchronization.
 g=sessionAct(g,'short-rest',undefined,()=>{throw new Error('Short rest must not roll unrequested Hit Dice');});
 return {g,before};
}

test('every 2024 class offers one real die or the correct fixed value without a starting-level reroll',()=>{
 for(const c of CLASS_CATALOG){
  const first=buildCharacter({classId:c.id,origin}),pending=addClassLevel(first,c.id,undefined,'pending'),con=modifier(first.abilities.con);
  assert.equal(pending.maxHp,first.maxHp);assert.equal(pending.hitDice[`d${c.hitDie}`],2);
  const fixed=chooseLevelHitPoints(pending,c.id,2,'fixed');
  assert.equal(fixed.maxHp-first.maxHp,Math.max(1,c.hitDie/2+1+con));
  for(const face of [1,c.hitDie]){
   const rolled=chooseLevelHitPoints(pending,c.id,2,'roll',face);
   assert.equal(rolled.maxHp-first.maxHp,Math.max(1,face+con));
   assert.throws(()=>chooseLevelHitPoints(rolled,c.id,2,'roll',c.hitDie),/not pending/);
   assert.throws(()=>chooseLevelHitPoints(rolled,c.id,2,'fixed'),/not pending/);
  }
  assert.throws(()=>chooseLevelHitPoints(first,c.id,1,'roll',c.hitDie),/not pending/);
  for(const face of [0,c.hitDie+1,1.5,NaN])assert.throws(()=>chooseLevelHitPoints(pending,c.id,2,'roll',face),/Die result/);
 }
});

test('legacy fixed HP survive JSON/rebuild while only subsequently earned levels require choice',()=>{
 const legacy=JSON.parse(JSON.stringify(buildCharacter({classId:'wizard',level:3,origin}))) as ClassCharacter;
 assert.equal(legacy.hitPointChoices,undefined);
 const pending=addClassLevel(legacy,'wizard',undefined,'pending');
 assert.equal(pending.maxHp,legacy.maxHp);
 assert.deepEqual(pending.hitPointChoices,[{classId:'wizard',level:4,method:'pending'}]);
 const settled=chooseLevelHitPoints(pending,'wizard',4,'roll',6),subclass=chooseSubclass(settled,'wizard','evoker');
 assert.equal(subclass.maxHp,settled.maxHp);assert.deepEqual(subclass.hitPointChoices,settled.hitPointChoices);
 const next=addClassLevel(subclass,'wizard',undefined,'pending');
 assert.equal(next.maxHp,settled.maxHp);
 const fixed=chooseLevelHitPoints(next,'wizard',5,'fixed');
 assert.equal(fixed.maxHp-settled.maxHp,4+modifier(settled.abilities.con));
});

test('multiclass level one uses the secondary die fixed value, and unresolved gaps remain independently addressable',()=>{
 let sheet=buildCharacter({classId:'fighter',abilities:versatile,origin});
 const first=sheet.maxHp;
 sheet=addClassLevel(sheet,'wizard',undefined,'pending');
 sheet=addClassLevel(sheet,'fighter',undefined,'pending');
 sheet=addClassLevel(sheet,'wizard',undefined,'pending');
 assert.equal(sheet.maxHp,first);
 assert.deepEqual(sheet.hitPointChoices?.map(c=>`${c.classId}:${c.level}`),['wizard:1','fighter:2','wizard:2']);
 sheet=chooseLevelHitPoints(sheet,'wizard',2,'roll',1);
 sheet=chooseLevelHitPoints(sheet,'fighter',2,'roll',10);
 sheet=chooseLevelHitPoints(sheet,'wizard',1,'fixed');
 assert.equal(sheet.maxHp,first+(1+2)+(10+2)+(4+2));
 assert.deepEqual(sheet.hitDice,{d10:2,d6:2});
 assert.throws(()=>buildCharacter({classId:sheet.classId,classes:sheet.classes,abilities:sheet.baseAbilities,origin:sheet.origin,hitPointChoices:[...sheet.hitPointChoices!,sheet.hitPointChoices![0]]}),/duplicate/);
});

test('minimum-one HP rolls retain the Constitution snapshot for retroactive ASI and preserve spent slots',()=>{
 let sheet=buildCharacter({classId:'wizard',level:3,abilities:{...versatile,con:8},origin});
 sheet=spendCharacterSlot(sheet,1);
 sheet=addClassLevel(sheet,'wizard',undefined,'pending');
 const before=sheet.maxHp;
 sheet=chooseLevelHitPoints(sheet,'wizard',4,'roll',1);
 assert.equal(sheet.maxHp-before,1);
 const improved=chooseAbilityScoreImprovement(sheet,'wizard',4,{con:2});
 assert.equal(improved.maxHp-sheet.maxHp,4,'a CON modifier increase adds one HP per attained level even for a prior minimum-one roll');
 assert.equal(improved.slots.standardMax[0]-improved.slots.standard[0],1);
 assert.deepEqual(improved.hitPointChoices,sheet.hitPointChoices);
});

test('strict session exposes both localized choices without blocking rest, commits once and preserves damage and later levels',()=>{
 let {g,before}=earnedLevel();
 assert.equal(g.hero.maxHp,before.maxHp);assert.equal(g.hero.hp,before.hp);
 assert.equal(hpActions(g).length,2);
 assert.match(hpActions(g)[0].label,/d10/);
 const ru=structuredClone(g);ru.config.locale='ru-RU';assert.match(hpActions(ru)[0].label,/бросить d10/);
 g=startSession(JSON.parse(JSON.stringify(g)));
 assert.equal(hpActions(g).length,2,'reload must retain pending choice');
 g=sessionAct(g,'pilot:hp:fighter:2:fixed',undefined,()=>{throw new Error('A fixed HP choice must not request dice');});
 const gain=6+modifier(g.pilot!.sheet.abilities.con);
 assert.equal(g.hero.maxHp,before.maxHp+gain);assert.equal(g.hero.maxHp-g.hero.hp,3);
 assert.equal(hpActions(g).length,0);
 assert.throws(()=>sessionAct(g,'pilot:hp:fighter:2:roll',undefined,()=>{throw new Error('Settled choices cannot reroll');}),/unavailable/);
 const settled={hp:g.hero.hp,maxHp:g.hero.maxHp};
 milestone(g,'dice-level-later',150);g=sessionAct(g,'short-rest');
 assert.equal(g.hero.hp,settled.hp);assert.equal(g.hero.maxHp,settled.maxHp);
 assert.deepEqual(hpActions(g).map(a=>a.id),['pilot:hp:fighter:3:roll','pilot:hp:fighter:3:fixed']);
 let calls=0;
 g=sessionAct(g,'pilot:hp:fighter:3:roll',undefined,(lo,hi)=>{assert.deepEqual([lo,hi],[1,10]);calls++;return 1;});
 assert.equal(calls,1);assert.equal(g.hero.maxHp-settled.maxHp,1+modifier(g.pilot!.sheet.abilities.con));
 assert.match(g.gm,/d10: 1/);assert.equal(g.hero.maxHp-g.hero.hp,3);
 assert.equal(sessionView(g).actions.some(a=>a.id.startsWith('inspiration-reroll')),false);
});

test('higher-level strict balance fixtures initialize with their historical HP and no retroactive choices',()=>{
 for(const c of CLASS_CATALOG){
  const base=createBalanceHero(c.archetype,5,lo=>lo,0,{...cfg,classId:c.id,archetype:c.archetype});
  const g=startSession(base);
  assert.equal(g.hero.level,5);assert.equal(g.hero.hp,g.hero.maxHp);
  assert.deepEqual(g.pilot!.sheet.hitPointChoices,undefined);
  assert.equal(hpActions(g).length,0);
 }
});

test('SQLite resume and duplicate TURN retain fixed and genuinely rolled HP rather than applying either again',async()=>{
 for(const method of ['fixed','roll']){
 const {g}=earnedLevel();
 const dir=join('.local','dice-level-'+randomUUID());mkdirSync(dir,{recursive:true});
 const file=join(dir,'campaign.sqlite'),campaign_id=randomUUID(),player_id=randomUUID();
 let store=openStore(file);const db=new DatabaseSync(file);
 db.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY');
 db.prepare('INSERT INTO campaigns (id,owner,state_version,state) VALUES(?,?,?,?)').run(campaign_id,player_id,g.version,soloFixtureJson(campaign_id,g));
 const request={campaign_id,player_id,type:'TURN',action:`pilot:hp:fighter:2:${method}`,state_version:g.version,turn_id:randomUUID()};
 try{
  const first=await store.handle(request);
  const die=first.view.lastRoll?.dice?.[0];
  if(method==='roll'){assert.equal(die?.sides,10);assert.ok(Number.isInteger(die?.value)&&die!.value>=1&&die!.value<=10);}
  else assert.equal(die,undefined);
  assert.equal(first.view.hero.maxHp,g.hero.maxHp+(method==='roll'?die!.value:6)+modifier(g.hero.stats.con));
  const saved=db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id)!.state;
  store.close();store=openStore(file);
  const duplicate=await store.handle(request);assert.equal(duplicate.result,'duplicate');
  assert.equal(db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id)!.state,saved);
  const resumed=await store.handle({...request,type:'RESUME',turn_id:randomUUID(),action:'',state_version:first.state_version});
  assert.equal(resumed.view.hero.maxHp,first.view.hero.maxHp);assert.equal(resumed.view.hero.hp,first.view.hero.hp);
  assert.equal(resumed.view.actions.some(a=>a.id.startsWith('pilot:hp:')),false);
 }finally{db.close();store.close();}
 }
});

test('live multiclass planning uses the newly gained class die and queues every missing class level',()=>{
 let g=startSession(createGame({...cfg,baseScores:{str:15,dex:10,con:13,int:14,wis:12,cha:8}}));
 g=sessionAct(g,'pilot:plan:wizard');
 const before=g.hero.maxHp;
 milestone(g,'multiclass-hp-gap',450);
 g=sessionAct(g,'short-rest');
 assert.equal(g.hero.level,4);assert.equal(g.hero.maxHp,before);
 assert.deepEqual(hpActions(g).map(a=>a.id),[
  'pilot:hp:wizard:1:roll','pilot:hp:wizard:1:fixed',
  'pilot:hp:wizard:2:roll','pilot:hp:wizard:2:fixed',
  'pilot:hp:wizard:3:roll','pilot:hp:wizard:3:fixed',
 ]);
 let calls=0;
 g=sessionAct(g,'pilot:hp:wizard:2:roll',undefined,(lo,hi)=>{assert.deepEqual([lo,hi],[1,6]);calls++;return 2;});
 assert.equal(calls,1);assert.deepEqual(g.lastRoll?.dice,[{sides:6,value:2}]);
 g=sessionAct(g,'pilot:hp:wizard:1:fixed');
 g=sessionAct(g,'pilot:subclass:wizard:evoker');
 g=sessionAct(g,'pilot:hp:wizard:3:fixed');
 const con=modifier(g.hero.stats.con);
 assert.equal(g.hero.maxHp,before+(2+con)+2*(4+con));
 assert.equal(hpActions(g).length,0);
 const saved=g.hero.maxHp;
 g=sessionAct(g,'short-rest');assert.equal(g.hero.maxHp,saved);
});

test('unsettled HP cannot interrupt a pending legitimate roll or revive a zero-HP hero',()=>{
 let g=startSession(createGame(cfg));
 milestone(g,'pending-action-level',100);
 g=sessionAct(g,'search',undefined,(lo,hi)=>hi);
 assert.ok(g.pending,'a previously legitimate exploration action still reaches its roll');
 assert.equal(g.pilot!.sheet.hitPointChoices?.[0]?.method,'pending');
 assert.equal(hpActions(g).length,0,'HP selection waits for the current action to finish');
 assert.ok(sessionView(g).actions.some(a=>a.id==='roll'));
 const source=JSON.stringify(g);
 assert.throws(()=>sessionAct(g,'pilot:hp:fighter:2:fixed'),/unavailable/);
 assert.equal(JSON.stringify(g),source);
 g=sessionAct(g,'roll',undefined,(lo,hi)=>hi);
 assert.equal(g.pending,undefined);
 assert.equal(hpActions(g).length,2);
 g.hero.hp=0;g.phase='death';
 assert.equal(hpActions(g).length,0);
 assert.throws(()=>sessionAct(g,'pilot:hp:fighter:2:fixed'),/unavailable/);
 assert.equal(g.hero.hp,0);
});

test('explicit non-strict campaigns retain legacy automatic fixed HP without issuing choices',()=>{
 let g=startSession(createGame({...cfg,strictDnd2024:false}));
 const before=g.hero.maxHp;
 milestone(g,'legacy-story-level',100);
 g=sessionAct(g,'short-rest',undefined,lo=>lo);
 assert.equal(g.hero.level,2);assert.ok(g.hero.maxHp>before);
 assert.equal(g.pilot!.sheet.hitPointChoices,undefined);assert.equal(hpActions(g).length,0);
});
