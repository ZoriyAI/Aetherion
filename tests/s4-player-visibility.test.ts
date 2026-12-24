import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,createBalanceHero,beginEncounter,type RNG} from '../src/game.ts';
import {startSession,sessionAct,sessionView,type Session} from '../src/session.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {bladeTrap} from '../src/solo-traps.ts';
import {projectSoloPlayerView,playerVisibleText} from '../src/player-visibility.ts';
import type {Config} from '../src/contract.ts';
const low:RNG=lo=>lo;
export function visibilityFixture(locale:Config['locale']='en-US',strict=true,classId:Config['classId']='fighter',level=3){
 const config:Config={heroName:'Visibility Hero',locale,setting:'fantasy',archetype:classId==='cleric'?'SUPPORT':'STRIKER',classId,speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'A frontier',lines:'',veils:'',strictDnd2024:strict};
 const g=beginEncounter(startSession(createBalanceHero(config.archetype,level,low,0,{...config,worldRoster:buildWorldRoster(config,'visibility')})),'low',low) as Session;
 g.enemy!.zone=0;g.enemy!.hp=g.enemy!.maxHp=500;g.hero.hp=g.hero.maxHp=500;return g;
}
export function visibilityTrap(locale:Config['locale']='en-US'){
 const config:Config={heroName:'Trap Hero',locale,setting:'fantasy',archetype:'SPECIALIST',speciesId:'dwarf',classId:'rogue',backgroundId:'criminal',tone:'heroic',worldPrompt:'',lines:'',veils:'',strictDnd2024:true};
 const g=startSession(createGame({...config,worldRoster:buildWorldRoster(config,'visibility-trap')},low));
 const poi=g.pois.find(p=>p.id==='harbor:cache')!;poi.state='noticed';poi.bladeTrap={...bladeTrap(poi,1)!,detected:false};g.hero.hp=g.hero.maxHp=50;
 return sessionAct(g,'trap-search:harbor:cache',undefined,low);
}

test('strict projection hides real attack defense and exact enemy HP without changing source state or additional view fields',()=>{
 for(const locale of ['ru-RU','en-US'] as const){
  const g=sessionAct(visibilityFixture(locale),'attack',undefined,low),view={...sessionView(g),levelDecision:{kind:'hit-points',levels:[4]}};
  const before=structuredClone({g,view}),safe=projectSoloPlayerView(view,g);
  assert.equal(safe.enemy!.hp,null);assert.equal(safe.enemy!.maxHp,null);assert.equal('alive' in safe.enemy!&&safe.enemy.alive,true);
  assert.equal(safe.pendingRoll!.dc,null);assert.equal(safe.pendingRoll!.bonus,g.pending!.bonus);
  assert.deepEqual(safe.levelDecision,view.levelDecision);assert.deepEqual(safe.hero,view.hero);assert.deepEqual({g,view},before);
  assert.equal(g.pending!.dc,view.pendingRoll!.dc);assert.equal(g.enemy!.hp,500);
 }
});

test('hidden trap DC stays hidden before and after the real check; actor result and outcomes remain',()=>{
 for(const locale of ['ru-RU','en-US'] as const){
  const pending=visibilityTrap(locale),result=sessionAct(pending,'roll',undefined,low);
  assert.equal(projectSoloPlayerView(sessionView(pending),pending).pendingRoll!.dc,null);
  const safe=projectSoloPlayerView(sessionView(result),result);assert.equal(safe.lastRoll!.dc,null);
  assert.equal(safe.lastRoll!.face,result.lastRoll!.face);assert.equal(safe.lastRoll!.total,result.lastRoll!.total);assert.equal(safe.lastRoll!.success,result.lastRoll!.success);
  assert.equal(result.lastRoll!.dc,pending.pending!.dc);
 }
});

test('known death and concentration difficulties stay numeric while public actor controls remain intact',()=>{
 const g=visibilityFixture();g.phase='death';g.hero.hp=0;g.hero.conditions=['Unconscious'];
 const pending=sessionAct(g,'death-save',undefined,low),safe=projectSoloPlayerView(sessionView(pending),pending);
 assert.equal(safe.pendingRoll!.dc,10);assert.equal('dcVisibility' in safe.pendingRoll!&&safe.pendingRoll.dcVisibility,'public');
 assert.equal(safe.pendingRoll!.bonus,pending.pending!.bonus);assert.deepEqual(safe.actions.map(a=>a.id),sessionView(pending).actions.map(a=>a.id));
 const resolved=sessionAct(pending,'roll',undefined,low);assert.equal(projectSoloPlayerView(sessionView(resolved),resolved).lastRoll!.dc,10);
 let trap=sessionAct(visibilityTrap(),'roll',undefined,low);trap.role.concentration='shield-of-faith';
 trap=sessionAct(trap,'poi:harbor:cache',undefined,low);trap=sessionAct(trap,'roll',undefined,low);
 assert.match(trap.pending!.kind,/^trap-concentration:/u);
 const concentration=projectSoloPlayerView(sessionView(trap),trap);assert.equal(concentration.pendingRoll!.dc,trap.pending!.dc);
 assert.equal(concentration.pendingRoll!.bonus,trap.pending!.bonus);assert.equal('roller' in concentration.pendingRoll!&&concentration.pendingRoll.roller,'hero');
});

test('enemy spell save exposes the hero known spell DC but hides enemy modifier and total on both sides of reveal',()=>{
 let g=visibilityFixture('en-US',true,'cleric',5);g.pilot!.sheet.equipment!.weapon=null;g.pilot!.sheet.equipment!.shield=false;
 const action=sessionView(g).actions.find(a=>a.id.endsWith(':sacred-flame'));assert.ok(action,'actual offered cleric spell');
 g=sessionAct(g,action.id,undefined,low);assert.equal(g.classCombat!.pending!.kind,'save');
 const safe=projectSoloPlayerView(sessionView(g),g);assert.equal(safe.pendingRoll!.dc,g.pending!.dc);assert.equal(safe.pendingRoll!.bonus,null);
 const resolved=sessionAct(g,'roll',undefined,low),shown=projectSoloPlayerView(sessionView(resolved),resolved);
 assert.equal(shown.lastRoll!.bonus,null);assert.equal(shown.lastRoll!.total,null);assert.equal(shown.lastRoll!.face,resolved.lastRoll!.face);
 assert.equal(shown.lastRoll!.dc,g.pending!.dc);assert.equal(shown.lastRoll!.success,resolved.lastRoll!.success);
});

test('descriptions, recommendations, labels and chronicles cannot reintroduce hidden thresholds or exact health',()=>{
 const g=sessionAct(visibilityFixture(),'attack',undefined,low),v=sessionView(g);
 v.gm='Enemy HP: 731/899. Attack vs AC 827; trap DC 937.';v.chronicle=['Enemy has 731 HP. Trap DC=937. Foe — 831 · saved, HP lost: 8.'];
 v.actions[0].detail='Advice: target AC 827 / DC 937 / 731/899 HP';v.pendingRoll!.label='Enemy AC 827';
 const safe=projectSoloPlayerView(v,g);assert.doesNotMatch(JSON.stringify(safe),/731|899|827|937|831/);
 assert.match(safe.chronicle[0],/HP lost: 8/);assert.equal(v.gm,'Enemy HP: 731/899. Attack vs AC 827; trap DC 937.');
 assert.equal(playerVisibleText('СЛ 937 · КД 827 · 731/899 ХП; потеря ХП: 8.','ru-RU'),'СЛ скрыта · КД скрыт · ХП скрыты; потеря ХП: 8.');
 assert.equal(playerVisibleText('DC 15','en-US',{publicDCs:[15]}),'DC 15');
});

test('health states show observable condition and strict minions have no exact HP or AC',()=>{
 const g=visibilityFixture(),v=sessionView(g);assert.ok(v.enemy);
 v.enemy.minion={name:'Minion',hp:3,maxHp:20,ac:19};
 for(const [hp,expected] of [[500,'unharmed'],[400,'wounded'],[200,'bloodied'],[0,'defeated']] as const){
  v.enemy.hp=hp;const safe=projectSoloPlayerView(v,g);assert.equal('health' in safe.enemy!&&safe.enemy.health,expected);
  assert.equal(safe.enemy!.minion!.hp,null);assert.equal(safe.enemy!.minion!.maxHp,null);assert.equal(safe.enemy!.minion!.ac,null);
  assert.equal('bloodied' in safe.enemy!.minion!&&safe.enemy!.minion!.bloodied,true);
 }
});

test('non-strict retained games keep their complete original network shape without source mutation',()=>{
 const g=sessionAct(visibilityFixture('en-US',false),'attack',undefined,low),v=sessionView(g),safe=projectSoloPlayerView(v,g);
 assert.deepEqual(safe,v);assert.notEqual(safe,v);assert.equal(safe.pendingRoll!.dc,g.pending!.dc);assert.equal(safe.enemy!.hp,g.enemy!.hp);
});

test('a name cannot publish a hidden save or suppress a fixed hero DC, even on an old save',()=>{
 for(const locale of ['ru-RU','en-US'] as const){
  const g=visibilityFixture(locale)
  const view=sessionView(g)
  const fakeLabel=locale==='ru-RU'?'Спасбросок от смерти':'Malnutrition · Constitution save'
  const last={label:fakeLabel,dc:10,face:13,total:13,bonus:0,test:'save' as const,success:true}
  for(const kind of ['trap-save:private-marker',undefined]){
   const shown=projectSoloPlayerView({...view,lastRoll:{...last,kind}},g)
   assert.equal(shown.lastRoll!.dc,null)
   assert.doesNotMatch(JSON.stringify(shown),/private-marker/)
  }
  for(const kind of ['death','malnutrition-save']){
   const shown=projectSoloPlayerView({...view,lastRoll:{...last,label:'Δ-17',kind}},g)
   assert.equal(shown.lastRoll!.dc,10)
   assert.equal('roller' in shown.lastRoll!&&shown.lastRoll.roller,'hero')
  }
 }
})
