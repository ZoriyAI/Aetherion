import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,partyCombatExpire,type PartyCombat} from '../src/party-combat.ts';
import {partyHelpTargets} from '../src/party-help.ts';
import {matchCombatAction} from '../src/table-combat-intent.ts';
import {attackHelpAvailable,consumeAttackHelp,CombatTurnEngine} from '../packages/rules-engine/combat.ts';

const low:RNG=min=>min;
const copy=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
function hero(name:string,classId:ClassId,dex:number):Session{
 const g=startSession(createGame({heroName:name,setting:'fantasy',tone:'heroic',worldPrompt:'A trading city',lines:'',veils:'',locale:'en-US',archetype:classToArchetype(classId),classId,strictDnd2024:true},low));
 g.pilot!.sheet=buildCharacter({classId,level:5});
 g.pilot!.sheet.abilities.dex=dex;g.hero.stats={...g.pilot!.sheet.abilities};
 g.hero.level=5;g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.tempHP=0;
 if(classId==='fighter')g.pilot!.sheet.equipment={armor:'chain-mail',shield:false,weapon:'dagger',hands:1};
 return g;
}
function fixture(classId:ClassId='fighter',helperClass:ClassId='fighter'){
 const actors={h:hero('Helper',helperClass,20),a:hero('Ally',classId,18),b:hero('Other ally','fighter',16)};
 const c=beginPartyCombat(actors,low);
 assert.equal(partyCombatView(c,actors,'h').active,'h');
 return {c,actors};
}
function help(c:PartyCombat,actors:Record<string,Session>){
 partyCombatStep(c,actors,'h','help:npc-guard',low);
 assert.equal(c.state.ledger.action,'Help');
 assert.deepEqual(c.state.help,[{helperId:'h',targetId:'npc-guard'}]);
 partyCombatStep(c,actors,'h','end-turn',low);
 assert.equal(partyCombatView(c,actors,'a').active,'a');
}
function rolls(...faces:number[]){
 let count=0;
 const rng:RNG=(lo,hi)=>hi===20?(count++,faces.shift()??10):lo;
 return {rng,count:()=>count};
}
test('attack Help spends only Action, targets a nearby enemy and has bilingual reason text',()=>{
 const {c,actors}=fixture(),before=copy(actors.h.pilot!.sheet.resources),reaction=c.state.actors.h.reactionAvailable;
 const action=partyCombatView(c,actors,'h').actions.find(a=>a.id==='help:npc-guard');
 assert.ok(action);assert.match(action.detail!,/5 ft/);assert.match(action.detail!,/next attack by an ally/);
 actors.h.config.locale='ru-RU';assert.match(partyCombatView(c,actors,'h').actions.find(a=>a.id==='help:npc-guard')!.label,/Помощь/);actors.h.config.locale='en-US';
 assert.ok(!partyCombatView(c,actors,'h').actions.some(a=>a.id==='help:a'||a.id==='help:h'||a.id==='help:npc-mage'));
 partyCombatStep(c,actors,'h',action.id,low);
 assert.equal(c.state.ledger.action,'Help');assert.equal(c.state.ledger.bonusAction,null);
 assert.equal(c.state.actors.h.reactionAvailable,reaction);assert.deepEqual(actors.h.pilot!.sheet.resources,before);
 assert.ok(!partyCombatView(c,actors,'h').actions.some(a=>a.id.startsWith('help:')));
});
test('Help distance uses existing 3D tokens rather than legacy X or fabricated targets',()=>{
 const {c,actors}=fixture();
 c.tacticalScene!.tokens['npc-guard'].y=15;
 assert.ok(!partyHelpTargets(c,'h').includes('npc-guard'));
 const before=structuredClone({c,actors});assert.throws(()=>partyCombatStep(c,actors,'h','help:npc-guard',low),/unavailable/);assert.deepEqual({c,actors},before);
 c.tacticalScene!.tokens['npc-guard'].y=5;
 assert.ok(partyHelpTargets(c,'h').includes('npc-guard'),'The declared grid metric admits a 5 ft diagonal');
 c.tacticalScene!.distanceMetric='euclidean';
 assert.ok(!partyHelpTargets(c,'h').includes('npc-guard'),'The explicit Euclidean metric keeps its longer diagonal');
 const withoutScene={...c,tacticalScene:undefined};assert.throws(()=>partyHelpTargets(withoutScene,'h'),/existing authoritative/);
});
test('first real melee attack consumes Help on a miss; second Extra Attack has no extra d20',()=>{
 let {c,actors}=fixture();help(c,actors);c=copy(c);
 const first=rolls(1,2);partyCombatStep(c,actors,'a','attack:npc-guard',first.rng);
 assert.equal(first.count(),2);assert.equal(c.lastRoll!.face,2);assert.equal(c.lastRoll!.success,false);assert.equal(c.state.help.length,0);
 const second=rolls(10);partyCombatStep(c,actors,'a','attack:npc-guard',second.rng);
 assert.equal(second.count(),1);
});
test('a far ally can use Help on a ranged attack; helper proximity is only checked when helping',()=>{
 const {c,actors}=fixture();help(c,actors);
 c.positions.a=-10;c.tacticalScene!.tokens.a.x=-10;
 c.positions.h=-30;c.tacticalScene!.tokens.h.x=-30;
 const r=rolls(2,18);partyCombatStep(c,actors,'a','throw:npc-guard',r.rng);
 assert.equal(r.count(),2);assert.equal(c.lastRoll!.face,18);assert.equal(c.state.help.length,0);
});
test('Help combines with Disadvantage by cancellation but is still consumed by that attack',()=>{
 const {c,actors}=fixture();help(c,actors);c.mockery.a={from:'npc-mage',turn:c.state.turn};
 const r=rolls(3);partyCombatStep(c,actors,'a','attack:npc-guard',r.rng);
 assert.equal(r.count(),1);assert.equal(c.lastRoll!.face,3);assert.equal(c.state.help.length,0);
});
test('Help is consumed once before a suspended post-roll decision and resume never rerolls',()=>{
 let {c,actors}=fixture('fighter','bard');
 partyCombatStep(c,actors,'h','inspire:a',low);help(c,actors);
 const r=rolls(1,2);partyCombatStep(c,actors,'a','attack:npc-guard',r.rng);
 assert.equal(r.count(),2);assert.equal(c.window?.trigger,'bardic_inspiration');assert.equal(c.state.help.length,0);
 c=copy(c);
 partyCombatStep(c,actors,'a','decline',()=>{throw new Error('The committed attack must not reroll after resume');});
 assert.equal(c.lastRoll!.face,2);assert.equal(c.state.help.length,0);assert.equal(c.state.ledger.attacksMade,1);
});
test('an actual ranged spell attack benefits and only the first Eldritch Blast beam consumes Help',()=>{
 const {c,actors}=fixture('warlock');help(c,actors);c.positions.a=-10;c.tacticalScene!.tokens.a.x=-10;
 assert.ok(partyCombatView(c,actors,'a').actions.some(a=>a.id==='cast:eldritch-blast:npc-guard'));
 const r=rolls(2,18,8);partyCombatStep(c,actors,'a','cast:eldritch-blast:npc-guard',r.rng);
 assert.equal(r.count(),3);assert.equal(c.state.help.length,0);
});
test('save-based spell does not consume attack Help, and helper next turn expires it',()=>{
 const {c,actors}=fixture('cleric');help(c,actors);
 partyCombatStep(c,actors,'a','stow-weapon',low);
 partyCombatStep(c,actors,'a','cast:sacred-flame:npc-guard',low);
 assert.equal(c.state.help.length,1);
 for(let i=0;i<30&&partyCombatView(c,actors,'h').active!=='h';i++){
  if(c.window)partyCombatExpire(c,actors,c.window.id,low);
  else {const id=partyCombatView(c,actors,'h').active!;partyCombatStep(c,actors,id,'end-turn',low);}
 }
 assert.equal(partyCombatView(c,actors,'h').active,'h');assert.equal(c.state.help.length,0);
});
test('Help is available to any next ally, never helper or enemy; all matching sources consume together',()=>{
 const {c}=fixture();
 c.state.help=[{helperId:'h',targetId:'npc-guard'},{helperId:'a',targetId:'npc-guard'},{helperId:'h',allyId:'a',skill:'history'}];
 assert.equal(attackHelpAvailable(c.state,'b','npc-guard'),true);
 assert.equal(consumeAttackHelp(c.state,'b','npc-guard'),true);
 assert.deepEqual(c.state.help,[{helperId:'h',allyId:'a',skill:'history'}]);
 c.state.help=[{helperId:'h',targetId:'npc-guard'}];
 assert.equal(consumeAttackHelp(c.state,'h','npc-guard'),false);assert.equal(c.state.help.length,1);
 assert.equal(consumeAttackHelp(c.state,'npc-mage','npc-guard'),false);assert.equal(c.state.help.length,1);
});
test('engine attack Help needs no selected beneficiary or proficiency; ability-check Help keeps its own requirements',()=>{
 const {c}=fixture(),e=new CombatTurnEngine(c.state,low);
 const before=e.snapshot();
 assert.throws(()=>e.takeAction('h',{action:'Help',kind:'check',allyId:'a',skill:'history',proficient:false,assistancePossible:true}),/proficiency/);
 assert.deepEqual(e.snapshot(),before);
 assert.throws(()=>e.takeAction('h',{action:'Help',kind:'attack',targetId:'h',targetDistance:0,assistancePossible:true}),/enemy/);
 e.takeAction('h',{action:'Help',kind:'attack',targetId:'npc-guard',targetDistance:5,assistancePossible:true});
 assert.deepEqual(e.snapshot().help,[{helperId:'h',targetId:'npc-guard'}]);
});
test('RU/EN spoken Help resolves only a unique currently offered enemy action',()=>{
 const {c,actors}=fixture(),v=partyCombatView(c,actors,'h');
 const targets=v.participants.map(p=>({id:p.id,name:p.name,side:p.side}));
 for(const statement of ['distract Gate guard','help against Gate guard','отвлекаю Gate guard'])assert.equal(matchCombatAction(statement,v.actions,targets,'h')?.id,'help:npc-guard');
 for(const statement of ['distract Ally','distract myself','do not distract Gate guard','distract Gate mage'])assert.equal(matchCombatAction(statement,v.actions,targets,'h'),undefined);
});
