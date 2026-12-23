import {soloFixtureJson} from './fixtures/tactical-state.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCharacter, classToArchetype } from '../src/classes.ts';
import type { ClassId } from '../src/classes.ts';
import { act as gameAct, createGame, createBalanceHero, legalActions } from '../src/game.ts';
import { initPilot, pilotView, advancePilot, type PilotState } from '../src/progression.ts';
import { buildWorldRoster } from '../src/world-roster.ts';
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync} from 'node:fs'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import type {ClassGame} from '../src/class-actions.ts'
import type {Config} from '../src/contract.ts'
const low=(min:number)=>min,high=(_min:number,max:number)=>max;
function game(id:ClassId,level=1):ClassGame{
 const config:Config={locale:'en-US',setting:'fantasy',strictDnd2024:true,heroName:'Class',archetype:classToArchetype(id),classId:id,speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'A city of crystal',lines:'',veils:'',scope:'oneshot'};
 const g=initPilot(createGame({...config,worldRoster:buildWorldRoster(config,'class-action-world')},low)) as ClassGame;
 g.pilot!.sheet=buildCharacter({classId:id,level,origin:{speciesId:'dwarf',backgroundId:'soldier'}});g.hero.level=level;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;
 g.enemy={name:{ru:'Цель',en:'Target'},hp:1000,maxHp:1000,ac:15,bonus:0,damage:1,phase:1,round:1,zone:0,intent:'strike',stunned:0,mark:0,resistance:0,legendary:0,partialControl:0,difficulty:'low',saveDC:10,cr:0,arena:false,controlPenalty:0,totalDPR:1,legendaryDamage:0};g.phase='combat';g.pilot!.combatSerial=1;return g;
}


import {ensureClassCombat,classKnowsSpell} from '../src/class-actions.ts';
import {shieldPayments} from '../src/solo-shield.ts';
const act=(...args:Parameters<typeof gameAct>)=>gameAct(...args) as ClassGame;
const hit=(min:number,max:number)=>max===20?12:min;
const crit=(min:number,max:number)=>max===20?20:min;
const noRoll=()=>{throw new Error('A suspended packet must not reroll')};
function duel(extra=false):ClassGame{
 const g=game('wizard',5);g.hero.ac=10;
 g.pilot!.sheet.equipment={armor:null,shield:false,weapon:null,hands:1};
 ensureClassCombat(g).loadout.wizard=['shield'];
 g.enemy!.damageDice={count:1,sides:4,flat:2};
 if(extra){g.enemy!.legendaryDamage=3;g.enemy!.legendaryDice={count:1,sides:4,flat:2};g.enemy!.minion={name:{ru:'Страж',en:'Guard'},hp:20,maxHp:20,ac:10,bonus:0,damage:3,stunned:0,damageDice:{count:1,sides:4,flat:2}};}
 return g;
}
const ids=(g:ClassGame)=>legalActions(g).map(a=>a.id);
test('Prepared Shield is visible to the spell query but never offered as an action',()=>{
 const g=duel();
 assert.equal(classKnowsSpell(g,'wizard','shield'),true);
 assert.ok(!ids(g).includes('class:spell:wizard:shield'));
 ensureClassCombat(g).loadout.wizard=[];
 assert.equal(classKnowsSpell(g,'wizard','shield'),false);
 assert.deepEqual(shieldPayments(g,false),[]);
});
test('Shield is voluntary; decline commits original packet and preserves slot and Reaction',()=>{
 const g=duel(),p=act(g,'guard',undefined,hit);
 assert.equal(p.hero.hp,g.hero.hp);assert.equal(p.enemy!.round,1);assert.ok(ids(p).includes('reaction:shield:standard:1'));
 assert.throws(()=>act(p,'attack',undefined,hit),/unavailable/);
 assert.ok(!pilotView(p).actions.some(a=>a.id.startsWith('pilot:')));assert.throws(()=>advancePilot(p,'pilot:plan:rogue'),/unavailable/);
 assert.equal(p.shieldWindow!.amount,0);assert.ok(p.shieldWindow!.deferred);
 const dice:number[]=[];
 const q=act(JSON.parse(JSON.stringify(p)),'reaction:take-hit',undefined,(lo,hi)=>{dice.push(hi);return lo});
 assert.deepEqual(dice,[4]);
 assert.equal(q.hero.hp,g.hero.hp-3);assert.deepEqual(q.pilot!.sheet.slots,g.pilot!.sheet.slots);assert.equal(q.reactionUsed,false);assert.equal(q.enemy!.round,2);
});
test('Shield applies +5 to original hit and remaining legendary/minion attacks, then expires at next turn',()=>{
 const g=duel(true),p=act(g,'guard',undefined,hit);
 const q=act(p,'reaction:shield:standard:1',undefined,hit);
 assert.equal(q.hero.hp,g.hero.hp);assert.equal(q.pilot!.sheet.slots.standard[0],g.pilot!.sheet.slots.standard[0]-1);
 assert.equal(q.shieldWindow,undefined);assert.equal(q.enemy!.round,2);assert.equal(q.shieldActive,false);assert.equal(q.pilot!.sheet.slotUsedThisTurn,false);
 const next=act(q,'guard',undefined,hit);assert.ok(next.shieldWindow);assert.throws(()=>act(next,'reaction:shield:standard:9',undefined,hit),/unavailable/);
});
test('A natural20 remains critical after Shield and doubles dice only',()=>{
 const dice:number[]=[];
 const g=duel(),p=act(g,'guard',undefined,crit),q=act(p,'reaction:shield:standard:1',undefined,(lo,hi)=>{dice.push(hi);return lo});
 assert.deepEqual(dice,[4,4]);
 assert.equal(q.hero.hp,g.hero.hp-4);assert.equal(q.pilot!.sheet.slots.standard[0],g.pilot!.sheet.slots.standard[0]-1);
});
test('Own-turn Opportunity Shield spends this turn allowance; foreign turn permits Shield after own slot',()=>{
 const g=duel(),p=act(g,'move',undefined,hit),q=act(p,'reaction:shield:standard:1',undefined,noRoll);
 assert.equal(q.hero.hp,g.hero.hp);assert.equal(q.enemy!.zone,1);assert.equal(q.enemy!.round,1);assert.equal(q.shieldActive,true);assert.equal(q.reactionUsed,true);assert.equal(q.pilot!.sheet.slotUsedThisTurn,true);
 const blocked=duel();blocked.pilot!.sheet.slotUsedThisTurn=true;
 const moved=act(blocked,'move',undefined,hit);assert.equal(moved.shieldWindow,undefined);assert.equal(moved.hero.hp,blocked.hero.hp-3);
 const foreign=act(blocked,'guard',undefined,hit);assert.ok(foreign.shieldWindow);assert.ok(ids(foreign).includes('reaction:shield:standard:1'));
});
test('Availability uses selected loadout, spell resources, training, hands, conditions, rage and antimagic',()=>{
 const g=duel();assert.ok(shieldPayments(g,true).length);
 for(const change of [
  (x:ClassGame)=>{x.classCombat!.loadout.wizard=[]},
  (x:ClassGame)=>{x.reactionUsed=true},
  (x:ClassGame)=>{x.pilot!.sheet.slots.standard.fill(0)},
  (x:ClassGame)=>{x.pilot!.sheet.active.rage=true},
  (x:ClassGame)=>{x.flags.push('antimagic')},
  (x:ClassGame)=>{x.flags.push('silence')},
  (x:ClassGame)=>{x.hero.conditions.push('Stunned')},
  (x:ClassGame)=>{x.pilot!.sheet.equipment={armor:'chain-mail',shield:false,weapon:null,hands:1}},
  (x:ClassGame)=>{x.pilot!.sheet.equipment={armor:null,shield:false,weapon:'dagger',hands:1,material:{kind:'arcane-focus',form:'orb',access:'held',valueGp:20}}},
 ]){const x=structuredClone(g);change(x);assert.deepEqual(shieldPayments(x,true),[]);}
 const miss=act(g,'guard',undefined,low);assert.equal(miss.shieldWindow,undefined);
 const nova=duel();nova.enemy!.intent='nova';assert.equal(act(nova,'guard',undefined,hit).shieldWindow,undefined);
});
test('Sage Magic Initiate offers a free cast even after own-turn slot expenditure, preserving concentration',()=>{
 const g=duel();g.pilot!.sheet=buildCharacter({classId:'wizard',level:5,origin:{speciesId:'dwarf',backgroundId:'sage'},equipment:{armor:null,shield:false,weapon:null,hands:1}});
 g.pilot!.sheet.slotUsedThisTurn=true;g.role.concentration='shield-of-faith';
 const p=act(g,'move',undefined,(min,max)=>max===20?15:min);
 assert.ok(ids(p).includes('reaction:shield:free:magic-initiate-free'));
 const q=act(p,'reaction:shield:free:magic-initiate-free',undefined,noRoll);
 assert.deepEqual(q.pilot!.sheet.slots,g.pilot!.sheet.slots);assert.equal(q.pilot!.sheet.resources['magic-initiate-free'].remaining,0);assert.equal(q.pilot!.sheet.slotUsedThisTurn,true);assert.equal(q.role.concentration,g.role.concentration);
});
test('SQLite API persists Shield choice, RESUME restores window; replay and stale packets cannot spend twice',async()=>{
 mkdirSync('.local/alpha4',{recursive:true});const file=mkdtempSync('.local/alpha4/shield-api-')+'/game.sqlite';
 const pending=act(duel(),'move',undefined,hit),cid=randomUUID(),pid=randomUUID();
 const msg=(type:string,action='')=>({type,campaign_id:cid,player_id:pid,state_version:1,turn_id:randomUUID(),action});
 openStore(file).close();const db=new Database(file);db.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY;');
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES (?,?,?,?)').run(cid,pid,1,soloFixtureJson(cid,pending));db.close();
 const store=openStore(file);
 try{
  const restored=await store.handle(msg('RESUME'));assert.deepEqual(restored.view.actions.map((a:{id:string})=>a.id).sort(),ids(pending).sort());
  const command=msg('TURN','reaction:shield:standard:1');assert.equal((await store.handle(command)).state_version,2);
  assert.equal((await store.handle(command)).result,'duplicate');assert.equal((await store.handle(msg('TURN','reaction:take-hit'))).result,'stale');
 }finally{store.close()}
 const check=new Database(file,{readonly:true});const row=check.prepare('SELECT state FROM campaigns WHERE id=?').get(cid) as {state:string};check.close();
 const saved=JSON.parse(row.state) as ClassGame;assert.equal(saved.hero.hp,pending.hero.hp);assert.equal(saved.pilot!.sheet.slots.standard[0],pending.pilot!.sheet.slots.standard[0]-1);assert.equal(saved.reactionUsed,true);assert.equal(saved.shieldActive,true);assert.equal(saved.enemy!.zone,1);assert.equal(saved.shieldWindow,undefined);
});


import {beginEncounter} from '../src/game.ts';
import {startSession,sessionAct,sessionView,type Session} from '../src/session.ts';
import {startingEquipment} from '../src/character-equipment.ts';
function starter(classId:'wizard'|'sorcerer',locale:'en-US'|'ru-RU'='en-US'):Session{
 const config:Config={locale,setting:'fantasy',strictDnd2024:true,heroName:'Starter',archetype:classToArchetype(classId),classId,speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'A city of crystal',lines:'',veils:'',scope:'oneshot'};
 return beginEncounter(startSession(createGame({...config,worldRoster:buildWorldRoster(config,'shield-starter-world')},low)),'low',low) as Session;
}
const sessionIds=(g:Session)=>sessionView(g).actions.map(a=>a.id);
test('Real starter Wizard and Sorcerer can stow their owned focus and cast selected Shield without editing equipment or loadout',()=>{
 for(const classId of ['wizard','sorcerer'] as const)for(const locale of ['en-US','ru-RU'] as const){
  const initial=starter(classId,locale),equipment=structuredClone(initial.pilot!.sheet.equipment),round=initial.enemy!.round;
  assert.deepEqual(equipment,startingEquipment(classId));assert.deepEqual(shieldPayments(initial,false),[]);
  const before=JSON.stringify(initial);const menu=sessionView(initial).actions;
  const stow=menu.find(a=>a.id==='class:equipment:stow-focus');assert.ok(stow);assert.match(stow.label,locale==='ru-RU'?/Убрать фокус/:/Stow focus/);assert.equal(JSON.stringify(initial),before);
  const ready=sessionAct(initial,stow.id,undefined,noRoll);
  assert.equal(ready.pilot!.sheet.equipment!.material!.access,'carried');assert.equal(ready.pilot!.sheet.equipment!.weapon,equipment!.weapon);assert.equal(ready.enemy!.round,round);assert.equal(ready.bonusUsed,false);assert.equal(ready.reactionUsed,false);assert.equal(ready.classCombat!.normalActions,1);assert.equal(ready.classCombat!.objectInteractionUsed,true);
  assert.ok(sessionIds(ready).includes('guard'));assert.ok(shieldPayments(ready,false).some(p=>p.kind==='slot'));
  const pending=sessionAct(ready,'guard',undefined,(min,max)=>max===20?19:min);
  assert.ok(pending.shieldWindow);assert.ok(!sessionIds(pending).includes('class:equipment:draw-focus'));assert.ok(sessionIds(pending).includes('reaction:shield:standard:1'));
  const cast=sessionAct(JSON.parse(JSON.stringify(pending)),'reaction:shield:standard:1',undefined,low);
  assert.equal(cast.pilot!.sheet.slots.standard[0],initial.pilot!.sheet.slots.standard[0]-1);assert.equal(cast.pilot!.sheet.equipment!.material!.access,'carried');
 }
});
test('A second focus interaction uses Utilize; the next turn refreshes the free interaction and preserves the owned focus',()=>{
 const initial=starter('wizard'),stowed=sessionAct(initial,'class:equipment:stow-focus',undefined,noRoll),round=stowed.enemy!.round;
 const draw=sessionView(stowed).actions.find(a=>a.id==='class:equipment:draw-focus');assert.ok(draw);assert.match(draw.detail??'',/Utilize Action/);
 const held=sessionAct(JSON.parse(JSON.stringify(stowed)),draw.id,undefined,low);
 assert.equal(held.enemy!.round,round);assert.equal(held.classCombat!.normalActions,0);assert.equal(held.pilot!.sheet.equipment!.material!.access,'held');assert.deepEqual(shieldPayments(held,false),[]);
 const ended=sessionAct(held,'class:end-turn',undefined,low);assert.equal(ended.enemy!.round,round+1);
 const next=sessionView(ended).actions.find(a=>a.id==='class:equipment:stow-focus');assert.ok(next);assert.match(next.detail??'',/Object interaction/);
 const free=sessionAct(ended,next.id,undefined,noRoll);assert.equal(free.enemy!.round,ended.enemy!.round);assert.equal(free.classCombat!.normalActions,1);assert.equal(free.pilot!.sheet.equipment!.material!.valueGp,initial.pilot!.sheet.equipment!.material!.valueGp);
});
test('SQLite API retains the real starter focus interaction; the restored character can react with Shield',async()=>{
 mkdirSync('.local/alpha4',{recursive:true});const file=mkdtempSync('.local/alpha4/shield-starter-api-')+'/game.sqlite';
 const initial=starter('sorcerer'),cid=randomUUID(),pid=randomUUID();
 openStore(file).close();const seed=new Database(file);seed.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY;');seed.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES (?,?,?,?)').run(cid,pid,1,soloFixtureJson(cid,initial));seed.close();
 const store=openStore(file);
 try{
  const command={type:'TURN',campaign_id:cid,player_id:pid,state_version:1,turn_id:randomUUID(),action:'class:equipment:stow-focus'};
  const result=await store.handle(command);assert.equal(result.state_version,2);assert.equal((await store.handle(command)).result,'duplicate');
  const resumed=await store.handle({type:'RESUME',campaign_id:cid,player_id:pid,state_version:2,turn_id:randomUUID(),action:''});assert.equal(resumed.state_version,2);assert.ok(resumed.view.actions.some((a:{id:string})=>a.id==='class:equipment:draw-focus'));
 }finally{store.close()}
 const check=new Database(file,{readonly:true});const row=check.prepare('SELECT state FROM campaigns WHERE id=?').get(cid) as {state:string};check.close();
 const saved=JSON.parse(row.state) as Session;assert.equal(saved.pilot!.sheet.equipment!.material!.access,'carried');assert.equal(saved.classCombat!.objectInteractionUsed,true);assert.equal(saved.pilot!.sheet.slots.standard[0],initial.pilot!.sheet.slots.standard[0]);assert.equal(saved.enemy!.round,initial.enemy!.round);
 assert.ok(shieldPayments(saved,false).some(p=>p.kind==='slot'));
 const pending=sessionAct(saved,'guard',undefined,(min,max)=>max===20?19:min);assert.ok(pending.shieldWindow);assert.ok(sessionIds(pending).includes('reaction:shield:standard:1'));
 const cast=sessionAct(pending,'reaction:shield:standard:1',undefined,low);assert.equal(cast.pilot!.sheet.slots.standard[0],initial.pilot!.sheet.slots.standard[0]-1);
});

test('Shield cancels the hit with no damage RNG, including after reload',()=>{
 const seen:number[]=[];
 const p=act(duel(),'guard',undefined,(a,b)=>{seen.push(b);return hit(a,b)});
 assert.deepEqual(seen,[20,20]);assert.match(p.gm,/d20 12 \+ 0 = 12 vs AC 12/);
 const blocked=act(JSON.parse(JSON.stringify(p)),'reaction:shield:standard:1',undefined,noRoll);
 assert.equal(blocked.hero.hp,p.hero.hp);assert.equal(blocked.enemy!.round,2);
 const old=structuredClone(p);
 old.shieldWindow={...p.shieldWindow!,amount:3,deferred:undefined};
 const legacy=act(old,'reaction:take-hit',undefined,noRoll);
 assert.equal(legacy.hero.hp,p.hero.hp-3);assert.equal(legacy.enemy!.round,2);
});
test('An eligible Monk may consider Shield before seeing damage and Deflect only after declining',()=>{
 const g=game('monk',5);
 g.pilot!.sheet=buildCharacter({classId:'monk',level:5,origin:{speciesId:'dwarf',backgroundId:'sage',magicInitiate:{list:'wizard',ability:'int',cantrips:['light','mage-hand'],spell:'shield'}}});
 g.pilot!.sheet.equipment={armor:null,shield:false,weapon:null,hands:1};
 g.hero.ac=10;g.enemy!.damageDice={count:1,sides:4,flat:2};
 const p=act(g,'guard',undefined,(a,b)=>{assert.equal(b,20);return 12});
 assert.ok(p.shieldWindow);assert.ok(!p.deflectWindow);
 assert.ok(ids(p).some(id=>id.startsWith('reaction:shield:free:')));
 const dice:number[]=[];
 const q=act(p,'reaction:take-hit',undefined,(a,b)=>{dice.push(b);return a});
 assert.deepEqual(dice,[4]);assert.equal(q.deflectWindow?.amount,3);
 assert.deepEqual(ids(q),['reaction:deflect','reaction:take-hit']);
 assert.equal(act(q,'reaction:take-hit',undefined,noRoll).hero.hp,g.hero.hp-3);
});
test('Legendary action follows the hero turn, never round zero or the monster’s own turn',()=>{
 for(const round of [0,1]){
  const g=duel();g.enemy!.round=round;g.enemy!.legendaryDamage=4;g.enemy!.legendaryDice={count:1,sides:6,flat:1};
  const p=act(g,'guard',undefined,hit);
  assert.equal(p.shieldWindow?.after,round===0?'main':'hero-boundary');
  assert.equal(p.shieldWindow?.deferred?.dice.sides,round===0?4:6);
  const q=act(p,'reaction:shield:standard:1',undefined,(a,b)=>{assert.equal(b,20);return hit(a,b)});
  assert.equal(q.chronicle.filter(s=>s.includes('Legendary action: d20')).length,round);
  assert.equal(q.enemy!.round,round+1);assert.equal(q.hero.hp,g.hero.hp);
 }
});
