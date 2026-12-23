import test from 'node:test';
import assert from 'node:assert/strict';
import {createBalanceHero,beginEncounter,type RNG} from '../src/game.ts';
import {ensureClassCombat,classHasConcentration,loseClassConcentration} from '../src/class-actions.ts';
import {activeMoonbeam,moonbeamContains,moonbeamTick,moonbeamHeroMove} from '../src/solo-moonbeam.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {startSession,sessionAct,sessionView,type Session} from '../src/session.ts';
import {hydrateSoloGrid} from '../src/solo-grid.ts';
import {attackContext,localLight} from '../src/campaign-environment.ts';
import type {Config} from '../src/contract.ts';
const low:RNG=min=>min,noRoll:RNG=()=>{throw new Error('Unexpected dice')};
function duel(locale:'ru-RU'|'en-US'='ru-RU'):Session{const config:Config={locale,setting:'fantasy',strictDnd2024:true,heroName:'Ива',archetype:'CASTER',classId:'druid',speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'Лес',lines:'',veils:'',scope:'oneshot'};const g:Session=beginEncounter(startSession(createBalanceHero('CASTER',5,low,0,{...config,worldRoster:buildWorldRoster(config,'moonbeam-test')})),'low',low);g.enemy!.hp=g.enemy!.maxHp=200;ensureClassCombat(g);hydrateSoloGrid(g);return g;}
const choices=(g:Session)=>sessionView(g).actions.filter(a=>a.id.startsWith('class:moonbeam:'));
const cast=(g:Session)=>sessionAct(g,choices(g).find(a=>a.id.endsWith(':2:standard'))!.id,undefined,low);
const reveal=(g:Session)=>sessionAct(JSON.parse(JSON.stringify(g)),'roll',undefined,noRoll);
test('Appearance makes actual CON save and shared 2d10; serializable pending keeps exact slot/dice without early HP changes',()=>{for(const locale of ['ru-RU','en-US'] as const){const g=duel(locale),before=structuredClone(g);assert.ok(choices(g).length);assert.deepEqual(g,before);const paid=cast(g);assert.equal(paid.classCombat!.normalActions,0);assert.equal(paid.pilot!.sheet.slots.standard[1],g.pilot!.sheet.slots.standard[1]-1);assert.equal(paid.enemy!.hp,200);assert.deepEqual(paid.classCombat!.moonbeamPending!.dice,[1,1]);assert.equal(paid.pending!.kind,'class:moonbeam');assert.doesNotMatch(JSON.stringify(sessionView(paid)),/moonbeamPending|savedAt/);const resolved=reveal(paid);assert.equal(resolved.enemy!.hp,198);assert.ok(classHasConcentration(resolved));assert.deepEqual(g,before);}});
test('2024 end-of-enemy-turn save is distinct from appearance; never at start of next hero turn; each turn only once',()=>{const resolved=reveal(cast(duel()));const after=sessionAct(resolved,'class:end-turn',undefined,low);assert.equal(after.enemy!.hp,196);assert.equal(after.classCombat!.moonbeam!.savedAt.main,'main:1');assert.equal(after.enemy!.round,2);const hp=after.enemy!.hp;const host={damageEnemy:(g:Session,n:number)=>{g.enemy!.hp-=n;return n;}} as any;moonbeamTick(after,'main','main',low,host);assert.equal(after.enemy!.hp,hp-2);moonbeamTick(after,'main','main',noRoll,host);assert.equal(after.enemy!.hp,hp-2);});
test('Moving beam is a Magic Action on later turns, not a new slot; occupants already inside do not re-enter',()=>{const g=reveal(cast(duel()));assert.equal(choices(g).filter(a=>a.id.includes(':move:')).length,0);const later=sessionAct(g,'class:end-turn',undefined,low),before=later.pilot!.sheet.slots.standard[1];const move=choices(later).find(a=>a.id.includes(':move:'))!;assert.ok(move);const paid=sessionAct(later,move.id,undefined,low);assert.equal(paid.pilot!.sheet.slots.standard[1],before);assert.equal(paid.classCombat!.normalActions,0);assert.equal(paid.pending,undefined);assert.equal(paid.classCombat!.moonbeamMove,undefined);assert.equal(paid.enemy!.hp,later.enemy!.hp);});
test('Cylinder geometry includes 40-ft height, excludes diagonal beyond radius, honors concentration expiry',()=>{const origin={x:0,y:0,z:0};assert.equal(moonbeamContains(origin,{x:0,y:0,z:40}),true);assert.equal(moonbeamContains(origin,{x:0,y:0,z:45}),false);assert.equal(moonbeamContains(origin,{x:5,y:5,z:0}),false);const g=reveal(cast(duel()));g.minutes=g.classCombat!.moonbeam!.expiresMinute;assert.equal(activeMoonbeam(g),undefined);loseClassConcentration(g);assert.equal(g.classCombat!.moonbeam,undefined);});
test('Silence/components, actual slots, and normal action reject cast without dice/resources; moving active beam needs no recast components',()=>{for(const modify of [(g:Session)=>g.flags.push('silence'),(g:Session)=>{g.pilot!.sheet.equipment!.material=null;},(g:Session)=>{g.pilot!.sheet.slotUsedThisTurn=true;},(g:Session)=>{g.classCombat!.normalActions=0;}]){const g=duel(),id=choices(g)[0].id;modify(g);const before=structuredClone(g);assert.equal(choices(g).length,0);assert.throws(()=>sessionAct(g,id,undefined,noRoll),/unavailable/);assert.deepEqual(g,before);}const later=sessionAct(reveal(cast(duel())),'class:end-turn',undefined,low);later.flags.push('silence');later.pilot!.sheet.equipment!.material=null;assert.ok(choices(later).some(a=>a.id.includes(':move:')));});
test('Radiant resistance and half save use one canonical application; natural 20 is an ordinary CON save',()=>{const g=duel();g.enemy!.actor!.defenses={resistances:['radiant'],vulnerabilities:['radiant']};const paid=cast(g),resolved=reveal(paid);assert.equal(resolved.enemy!.hp,198);const success=sessionAct(g,choices(g)[0].id,undefined,(_min,max)=>max===20?20:3),saved=reveal(success);assert.equal(saved.enemy!.hp,198);});
test('Dim Light illuminates only the Cylinder, persists through save, and vanishes with concentration',()=>{const g=reveal(cast(duel()));g.enemy!.tacticalScene!.lighting='darkness';g.pilot!.sheet.originMechanics.darkvisionFt=0;assert.equal(attackContext(g).sees,true);assert.equal(localLight(g).light,'darkness');loseClassConcentration(g);assert.equal(attackContext(g).sees,false);});
test('New Entangle replaces Moonbeam concentration without retaining either pending alias',()=>{const g=reveal(cast(duel())),later=sessionAct(g,'class:end-turn',undefined,low),stowed=sessionAct(later,'class:equipment:stow-weapon',undefined,noRoll),id=sessionView(stowed).actions.find(a=>a.id.startsWith('class:entangle:'))!.id,paid=sessionAct(stowed,id,undefined,low);assert.equal(paid.classCombat!.moonbeam,undefined);assert.ok(paid.classCombat!.entangle);});

test('Swept move persists successive entry groups; no future rolls before reveal, and self concentration failure stops the remaining path',()=>{
 const g=duel();g.classCombat!.moonbeam={origin:{x:-20,y:0,z:0},combatId:g.pilot!.combatSerial,castRound:0,expiresRound:11,expiresMinute:g.minutes+1,slotLevel:2,dc:13,savedAt:{}};
 let rolls=0;const fail:RNG=(_min,max)=>{rolls++;return max===20?1:8;};
 const action=choices(g).find(a=>a.id==='class:moonbeam:move:20:0:0')!;assert.ok(action);
 const stage=sessionAct(g,action.id,undefined,fail);assert.equal(rolls,3);assert.equal(stage.enemy!.hp,200);assert.equal(stage.classCombat!.moonbeamPending!.saves[0].target,'self');assert.equal(stage.classCombat!.moonbeam!.origin.x,-5);
 const concentration=sessionAct(JSON.parse(JSON.stringify(stage)),'roll',undefined,fail);assert.equal(rolls,4);assert.equal(concentration.pending!.kind,'class:moonbeam-concentration');assert.ok(concentration.classCombat!.moonbeam);const stopped=sessionAct(JSON.parse(JSON.stringify(concentration)),'roll',undefined,noRoll);assert.equal(rolls,4);assert.equal(stopped.enemy!.hp,200);assert.equal(stopped.classCombat!.moonbeam,undefined);assert.equal(stopped.classCombat!.moonbeamMove,undefined);assert.equal(stopped.pending,undefined);
});
test('A successful self save and concentration test resumes a serialized path and rolls the next group only then',()=>{
 const g=duel();g.classCombat!.moonbeam={origin:{x:-20,y:0,z:0},combatId:g.pilot!.combatSerial,castRound:0,expiresRound:11,expiresMinute:g.minutes+1,slotLevel:2,dc:13,savedAt:{}};
 let rolls=0;const pass:RNG=(_min,max)=>{rolls++;return max===20?20:2;};
 const stage=sessionAct(g,'class:moonbeam:move:20:0:0',undefined,pass);assert.equal(rolls,3);
 const concentration=sessionAct(JSON.parse(JSON.stringify(stage)),'roll',undefined,pass);assert.equal(rolls,4);assert.equal(concentration.pending!.kind,'class:moonbeam-concentration');const next=sessionAct(JSON.parse(JSON.stringify(concentration)),'roll',undefined,pass);assert.equal(rolls,7);assert.equal(next.classCombat!.moonbeamPending!.saves[0].target,'main');assert.equal(next.enemy!.hp,200);assert.equal(next.classCombat!.moonbeam!.origin.x,15);
 const end=sessionAct(JSON.parse(JSON.stringify(next)),'roll',undefined,noRoll);assert.equal(end.enemy!.hp,198);assert.equal(end.classCombat!.moonbeamMove,undefined);assert.deepEqual(end.classCombat!.moonbeam!.origin,{x:20,y:0,z:0});
});

test('Appearance includes ally and caster with real individual CON saves and one shared damage roll',async()=>{
 const {bindSupport,combatSupport}=await import('../src/solo-support.ts');const g=duel();g.enemy!.zone=0;bindSupport(g,'order_light');hydrateSoloGrid(g);
 const action=choices(g).find(a=>a.id==='class:moonbeam:cast:0:0:0:2:standard')!;assert.ok(action);let con=0,dice=0;
 const paid=sessionAct(g,action.id,undefined,(_min,max)=>{if(max===20){con++;return 20;}dice++;return 3;});
 assert.equal(con,3);assert.equal(dice,2);assert.deepEqual(paid.classCombat!.moonbeamPending!.saves.map(s=>s.target).sort(),['ally','main','self']);
 const allyBefore=combatSupport(paid)!.hp,heroBefore=paid.hero.hp;
 const end=sessionAct(JSON.parse(JSON.stringify(paid)),'roll',undefined,(_min,max)=>max);
 assert.equal(end.enemy!.hp,197);assert.equal(combatSupport(end)!.hp,allyBefore-3);assert.equal(end.hero.hp,heroBefore-3);assert.ok(activeMoonbeam(end));
});
test('Upcasting uses actual selected slot and adds one d10 for each slot above second',()=>{
 const g=duel();let saves=0,damage=0;const action=choices(g).find(a=>a.id.endsWith(':3:standard'))!;
 const paid=sessionAct(g,action.id,undefined,(_min,max)=>{if(max===20){saves++;return 1;}damage++;return 2;});
 assert.equal(saves,1);assert.equal(damage,3);assert.equal(paid.pilot!.sheet.slots.standard[2],g.pilot!.sheet.slots.standard[2]-1);assert.deepEqual(paid.classCombat!.moonbeamPending!.dice,[2,2,2]);assert.equal(reveal(paid).enemy!.hp,194);
});

test('Heroic Inspiration is offered for the actual player save, never for monster saves, and changes the persisted result',()=>{
 const g=duel();g.enemy!.zone=0;hydrateSoloGrid(g);const id='class:moonbeam:cast:0:0:0:2:standard';
 const paid=sessionAct(g,id,undefined,(_min,max)=>max===20?1:2);assert.equal(paid.classCombat!.moonbeamPending!.saves[0].target,'self');assert.ok(sessionView(paid).actions.some(a=>a.id==='reveal-roll'));
 const shown=sessionAct(paid,'reveal-roll',undefined,noRoll),before=shown.hero.hp;
 const rerolled=sessionAct(shown,'inspiration-reroll',undefined,(_min,max)=>max);assert.equal(rerolled.hero.hp,before-2);assert.equal(rerolled.enemy!.hp,196);assert.equal(rerolled.hero.inspiration,false);assert.equal(rerolled.pending!.kind,'class:moonbeam-concentration');
 const concentration=sessionAct(rerolled,'roll',undefined,noRoll);assert.ok(activeMoonbeam(concentration));
 const npc=cast(duel());assert.deepEqual(sessionView(npc).actions.map(a=>a.id),['roll']);
});
test('Entering the beam pauses actual hero movement for the CON save and Concentration choice, then resumes the committed route',()=>{
 const g=duel();g.classCombat!.moonbeam={origin:{x:10,y:0,z:0},combatId:g.pilot!.combatSerial,castRound:0,expiresRound:11,expiresMinute:g.minutes+1,slotLevel:2,dc:13,savedAt:{}};
 const paid=sessionAct(g,'move',undefined,(_min,max)=>max===20?20:2);assert.equal(paid.pending!.kind,'class:moonbeam');assert.equal(paid.enemy!.zone,1);assert.equal(paid.movementUsed,false);assert.equal(paid.classCombat!.moonbeamResume!.kind,'hero-move');
 const concentration=sessionAct(JSON.parse(JSON.stringify(paid)),'roll',undefined,(_min,max)=>max);assert.equal(concentration.pending!.kind,'class:moonbeam-concentration');assert.equal(concentration.enemy!.zone,1);
 const moved=sessionAct(JSON.parse(JSON.stringify(concentration)),'roll',undefined,noRoll);assert.equal(moved.enemy!.zone,0);assert.equal(moved.movementUsed,true);assert.equal(moved.enemy!.round,1);assert.equal(moved.pending,undefined);
});

test('Successful CON save is applied inside the canonical damage pipeline after flat reduction',()=>{
 const g=duel();g.enemy!.actor!.defenses={flatReductions:{radiant:1}};let damage=0;
 const paid=sessionAct(g,choices(g)[0].id,undefined,(_min,max)=>max===20?20:++damage===1?3:2);
 assert.equal(paid.classCombat!.moonbeamPending!.dice.reduce((n,v)=>n+v,0),5);assert.equal(reveal(paid).enemy!.hp,198);
});
