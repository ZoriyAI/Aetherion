import test from 'node:test';
import {makeScene,finishCombatStep} from '../src/table-scene.ts';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,partyCombatExpire,type PartyCombat} from '../src/party-combat.ts';
import {refreshPartyGrapples,partyCreatureSize,partyGrappleFreeHands,partyControlDC,applyPartyForcedPosition} from '../src/party-grapple.ts';
import {matchCombatAction} from '../src/table-combat-intent.ts';
const low:RNG=lo=>lo,noRoll:RNG=()=>{throw new Error('No declared roll');};
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
function fixture(species='elf',locale:'ru-RU'|'en-US'='en-US'){
 const h=startSession(createGame({heroName:'Erin',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',locale,archetype:'STRIKER',classId:'fighter',speciesId:species,strictDnd2024:true},low));
 h.pilot!.sheet=buildCharacter({classId:'fighter',level:5,abilities:{str:16,dex:20,con:14,int:10,wis:12,cha:8},origin:{speciesId:species,backgroundId:'guard'},equipment:{armor:null,shield:false,weapon:'longsword',hands:1}});
 h.hero.level=5;h.hero.stats={...h.pilot!.sheet.abilities};h.hero.hp=h.hero.maxHp=h.pilot!.sheet.maxHp;
 const actors:Record<string,Session>={h},c=beginPartyCombat(actors,low);assert.equal(partyCombatView(c,actors,'h').active,'h');
 return {actors,c};
}
const ids=(c:PartyCombat,a:Record<string,Session>,id='h')=>partyCombatView(c,a,id).actions.map(v=>v.id);
test('Grapple consumes one actual attack, rolls only defender STR save, preserves Hide, Help and all other resources',()=>{
 const {c,actors}=fixture();assert.ok(ids(c,actors).includes('grapple:npc-guard'));
 c.state.actors.h.hidden={dc:20,grantsInvisible:true};c.state.actors.h.conditions.push('Invisible');c.state.help.push({helperId:'other',targetId:'npc-guard'});
 const hp=c.state.actors['npc-guard'].hp,slots=copy(c.profiles.h.standardSlots),reaction=c.state.actors.h.reactionAvailable,version=c.state.turn;let calls=0;
 partyCombatStep(c,actors,'h','grapple:npc-guard',(lo,hi)=>{calls++;assert.deepEqual([lo,hi],[1,20]);return 1;});
 assert.equal(calls,1);assert.equal(c.state.ledger.action,'Attack');assert.equal(c.state.ledger.attacksRemaining,1);assert.equal(c.state.ledger.attacksMade,1);
 assert.equal(c.lastRoll!.actorId,'npc-guard');assert.equal(c.lastRoll!.ability,'str');assert.equal(c.lastRoll!.success,false);assert.equal(c.state.actors['npc-guard'].hp,hp);
 assert.deepEqual(c.grapples,[{from:'h',to:'npc-guard',dc:partyControlDC(c,actors,'h'),reach:5}]);assert.ok(c.state.actors['npc-guard'].conditions.includes('Grappled'));
 assert.ok(c.state.actors.h.hidden);assert.ok(c.state.actors.h.conditions.includes('Invisible'));assert.equal(c.state.help.length,1);
 assert.equal(c.state.actors.h.reactionAvailable,reaction);assert.equal(c.state.turn,version);assert.deepEqual(c.profiles.h.standardSlots,slots);assert.equal(partyGrappleFreeHands(c,actors,'h'),0);
 assert.ok(ids(c,actors).includes('attack:npc-guard'),'other hand still holds the one-handed weapon');
});
test('NPC chooses its stronger DEX save, normal20 succeeds and incapacitated target fails without dice',()=>{
 const {c,actors}=fixture();c.profiles['npc-guard'].saves={...c.profiles['npc-guard'].saves,str:-1,dex:5};
 partyCombatStep(c,actors,'h','grapple:npc-guard',(_lo,hi)=>hi);
 assert.equal(c.lastRoll!.ability,'dex');assert.equal(c.lastRoll!.success,true);assert.equal(c.grapples?.length??0,0);
 c.state.actors['npc-guard'].conditions.push('Unconscious');
 partyCombatStep(c,actors,'h','grapple:npc-guard',noRoll);assert.equal(c.grapples!.length,1);
});
test('Shove uses no weapon hit/damage roll: explicit prone or forced five-foot push with no Opportunity Attack',()=>{
 for(const mode of ['prone','push'] as const){const {c,actors}=fixture(),hp=c.state.actors['npc-guard'].hp,round=c.state.round;
  partyCombatStep(c,actors,'h',`shove-${mode}:npc-guard`,low);
  assert.equal(c.state.actors['npc-guard'].hp,hp);assert.equal(c.state.round,round);assert.equal(c.window,undefined);
  if(mode==='prone'){assert.ok(c.state.actors['npc-guard'].conditions.includes('Prone'));assert.equal(c.positions['npc-guard'],5);}
  else assert.equal(c.positions['npc-guard'],10);
 }
});
test('full-grid adjacency, size, occupied hands and total cover reject control without RNG or state mutation',()=>{
 const {c,actors}=fixture();const g=c.tacticalScene!;
 g.tokens['npc-guard'].y=10;assert.equal(ids(c,actors).includes('grapple:npc-guard'),false);g.tokens['npc-guard'].y=0;
 c.controlSizes={'npc-guard':'Huge'};assert.equal(ids(c,actors).includes('grapple:npc-guard'),false);assert.equal(ids(c,actors).includes('shove-prone:npc-guard'),false);c.controlSizes['npc-guard']='Large';assert.ok(ids(c,actors).includes('grapple:npc-guard'));
 actors.h.pilot!.sheet.equipment!.shield=true;assert.equal(ids(c,actors).includes('grapple:npc-guard'),false);assert.ok(ids(c,actors).includes('shove-prone:npc-guard'));
 const before=structuredClone({c,actors});assert.throws(()=>partyCombatStep(c,actors,'h','grapple:npc-guard',noRoll),/unavailable/);assert.deepEqual({c,actors},before);
 actors.h.pilot!.sheet.equipment!.shield=false;g.obstacles.push({id:'wall',kind:'wall',x:0,y:0,widthFt:5,heightFt:10,cover:'total',blocksLineOfEffect:true});assert.equal(ids(c,actors).includes('grapple:npc-guard'),false);
});
test('variable species size requires a persisted explicit choice; fixed Small species never inherits Medium',()=>{
 const {c,actors}=fixture('human');assert.equal(partyCreatureSize(c,actors,'h'),undefined);assert.ok(ids(c,actors).includes('control-size:Small'));assert.equal(ids(c,actors).includes('grapple:npc-guard'),false);
 partyCombatStep(c,actors,'h','control-size:Small',noRoll);assert.equal(c.controlSizes!.h,'Small');assert.ok(ids(c,actors).includes('grapple:npc-guard'));
 assert.equal(partyCreatureSize(copy(c),actors,'h'),'Small');assert.throws(()=>partyCombatStep(c,actors,'h','control-size:Medium',noRoll));
 const small=fixture('gnome');assert.equal(partyCreatureSize(small.c,small.actors,'h'),'Small');small.c.controlSizes={'npc-guard':'Large'};assert.equal(ids(small.c,small.actors).includes('grapple:npc-guard'),false);
});
test('carrying is explicit, costs one extra foot per foot and preserves the grip; ordinary separation releases it',()=>{
 let {c,actors}=fixture();partyCombatStep(c,actors,'h','grapple:npc-guard',low);
 assert.ok(ids(c,actors).includes('drag:npc-guard:-5'));
 partyCombatStep(c,actors,'h','drag:npc-guard:-5',noRoll);assert.equal(c.positions.h,-5);assert.equal(c.positions['npc-guard'],0);assert.equal(c.state.ledger.movementSpent,10);assert.equal(c.grapples!.length,1);
 const restored=copy(c);partyCombatStep(restored,actors,'h','release-grapple:npc-guard',noRoll);assert.equal(restored.grapples!.length,0);assert.equal(restored.state.actors['npc-guard'].conditions.includes('Grappled'),false);
 c.state.actors['npc-guard'].reactionAvailable=false;
 partyCombatStep(c,actors,'h','move:-5',noRoll);assert.equal(c.grapples!.length,0);assert.equal(c.state.actors['npc-guard'].conditions.includes('Grappled'),false);
});
test('grapple ends on grappler incapacitation or forced separation and never removes an independent Grappled condition',()=>{
 for(const cause of ['incapacitated','separation']){const {c,actors}=fixture();c.state.actors['npc-guard'].conditions.push('Grappled');partyCombatStep(c,actors,'h','grapple:npc-guard',low);
  if(cause==='incapacitated')c.state.actors.h.conditions.push('Stunned');else applyPartyForcedPosition(c,'npc-guard',{x:15,y:0,z:0});
  refreshPartyGrapples(c);assert.equal(c.grapples!.length,0);assert.ok(c.state.actors['npc-guard'].conditions.includes('Grappled'));
 }
});
test('player escape chooses Athletics or Acrobatics, costs its Action and never contests/rerolls the grappler',()=>{
 const {c,actors}=fixture();c.grapples=[{from:'npc-guard',to:'h',dc:12,reach:5}];refreshPartyGrapples(c);assert.ok(ids(c,actors).includes('escape-grapple:athletics:npc-guard'));assert.ok(ids(c,actors).includes('escape-grapple:acrobatics:npc-guard'));
 const before=c.state.actors['npc-guard'].hp;let calls=0;
 partyCombatStep(c,actors,'h','escape-grapple:acrobatics:npc-guard',(lo,hi)=>{calls++;assert.deepEqual([lo,hi],[1,20]);return 20;});
 assert.equal(calls,1);assert.equal(c.state.ledger.action,'Escape');assert.equal(c.lastRoll!.kind,'ability-check');assert.equal(c.grapples!.length,0);assert.equal(c.state.actors['npc-guard'].hp,before);assert.equal(ids(c,actors).some(id=>id.startsWith('attack:')),false);
});
test('failed escape can use optional Inspiration once, persists the first check and consumes no Reaction',()=>{
 const {c,actors}=fixture();c.grapples=[{from:'npc-guard',to:'h',dc:10,reach:5}];refreshPartyGrapples(c);c.inspiration={h:{sourceId:'bard',sides:6,expiresAtMinute:actors.h.minutes+60}};
 partyCombatStep(c,actors,'h','escape-grapple:acrobatics:npc-guard',()=>1);assert.equal(c.window!.trigger,'bardic_inspiration');
 const saved=copy(c);let calls=0;partyCombatStep(saved,actors,'h','bardic-inspiration',(lo,hi)=>{calls++;assert.deepEqual([lo,hi],[1,6]);return 6;});
 assert.equal(calls,1);assert.equal(saved.lastRoll!.face,1);assert.equal(saved.lastRoll!.bardicBonus,6);assert.equal(saved.lastRoll!.success,true);assert.equal(saved.state.actors.h.reactionAvailable,true);assert.equal(saved.grapples!.length,0);
});
test('release is available outside the grappler turn without an Action, roll or resource payment',()=>{
 const {c,actors}=fixture();partyCombatStep(c,actors,'h','grapple:npc-guard',low);
 const turn=c.state.turn,action=c.state.ledger.action;c.state.activeIndex=c.state.initiative.findIndex(v=>v.actorId==='npc-guard');
 // Keep a real saved interruption open so the autonomous NPC policy cannot
 // advance while this out-of-turn free declaration is exercised.
 c.window={id:'hold',trigger:'hold',eligible:['h'],options:{h:[{id:'hold',label:'Hold'}]}};c.state.windows=[{id:'hold',trigger:'hold',eligible:['h'],responded:[],timing:'before',resumePhase:'action'}];
 assert.ok(ids(c,actors).includes('release-grapple:npc-guard'));partyCombatStep(c,actors,'h','release-grapple:npc-guard',noRoll);
 assert.equal(c.grapples!.length,0);assert.equal(c.state.turn,turn);assert.equal(c.state.ledger.action,action);assert.equal(c.window!.id,'hold');
});
test('a player defender explicitly chooses STR or DEX with no Reaction use or timeout default; persisted face rolls once',()=>{
 const {c,actors}=fixture();actors.d=structuredClone(actors.h);actors.d.config.heroName='Dana';
 c.state.actors.d={...structuredClone(c.state.actors.h),id:'d',side:'enemy',reactionAvailable:false};c.profiles.d={...structuredClone(c.profiles.h),name:'Dana'};c.positions.d=0;c.players.push('d');
 c.state.initiative.push({actorId:'d',face:1,total:0,surprised:false});c.tacticalScene!.tokens.d={...c.tacticalScene!.tokens.h,id:'d',name:'Dana',side:'enemy',x:0,y:5};c.gridPositionSnapshot!.d=0;
 partyCombatStep(c,actors,'h','grapple:d',noRoll);assert.equal(c.window!.trigger,'grapple_defense');assert.equal(c.queue[0].kind,'unarmed-control');
 const v=partyCombatView(c,actors,'d');assert.equal(v.window!.kind,'decision');assert.equal(v.window!.consumesReaction,false);assert.deepEqual(v.actions.map(a=>a.id),['control-save:str','control-save:dex','control-save:fail']);
 for(const phrase of ['не сопротивляюсь','fail the save voluntarily'])assert.equal(matchCombatAction(phrase,v.actions,[],'d')?.id,'control-save:fail');
 assert.equal(matchCombatAction('не сопротивляюсь?',v.actions,[],'d'),undefined);
 const scene=makeScene(actors.h.config,5,true);scene.actors=actors;scene.combat=c;scene.phase='combat';scene.reactionSeconds=15;
 scene.deadline={id:'previous-reaction',at:1};finishCombatStep(scene);assert.equal(scene.deadline,undefined,'no timeout may select the defender’s saving throw');
 const frozen=JSON.stringify(c);assert.equal(partyCombatExpire(c,actors,c.window!.id,noRoll),false);assert.equal(JSON.stringify(c),frozen);
 const voluntary=copy(c);partyCombatStep(voluntary,structuredClone(actors),'d','control-save:fail',noRoll);assert.equal(voluntary.grapples!.at(-1)!.to,'d');
 const restored=copy(c);let calls=0;partyCombatStep(restored,actors,'d','control-save:dex',(lo,hi)=>{calls++;assert.deepEqual([lo,hi],[1,20]);return 1;});
 assert.equal(calls,1);assert.equal(restored.lastRoll!.ability,'dex');assert.equal(restored.state.actors.d.reactionAvailable,false);assert.equal(restored.grapples!.at(-1)!.to,'d');
});
test('normal NPC turn can spend its actual Action on an escape check while its speed remains zero until success',()=>{
 const {c,actors}=fixture();partyCombatStep(c,actors,'h','grapple:npc-guard',low);const held=partyCombatView(c,actors,'h').participants.find(v=>v.id==='npc-guard')!;assert.ok(held.conditions.includes('Grappled'));
 partyCombatStep(c,actors,'h','end-turn',low);
 assert.ok(c.log.some(line=>line.includes('Athletics')&&line.includes('still Grappled')));
 assert.ok(c.grapples!.some(g=>g.to==='npc-guard'));assert.ok(c.state.events.some(e=>e.actorId==='npc-guard'&&e.kind==='special-action'));
});
test('RU/EN Grapple, both Shove modes and Escape require an exact available target and explicit method',()=>{
 for(const locale of ['ru-RU','en-US'] as const){const {c,actors}=fixture('elf',locale),v=partyCombatView(c,actors,'h'),targets=v.participants.map(p=>({id:p.id,name:p.name,side:p.side}));
  for(const [phrase,id] of locale==='en-US'?[['grapple Gate guard','grapple:npc-guard'],['push Gate guard away','shove-push:npc-guard'],['shove Gate guard prone','shove-prone:npc-guard']]:[['захватываю Дозорного','grapple:npc-guard'],['толкаю Дозорного от себя','shove-push:npc-guard'],['сбиваю Дозорного с ног','shove-prone:npc-guard']])assert.equal(matchCombatAction(phrase,v.actions,targets,'h')?.id,id,phrase);
  for(const phrase of ['shove Gate guard','grapple someone','не захватываю Дозорного','can I grapple Gate guard?'])assert.equal(matchCombatAction(phrase,v.actions,targets,'h'),undefined,phrase);
 }
});
