import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,act,legalActions,beginEncounter,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {classCombatActions,classSpellComponentsAvailable,ensureClassCombat,classMainActionAvailable} from '../src/class-actions.ts';
import type {Config} from '../src/contract.ts';
const low:RNG=lo=>lo;
const noRoll:RNG=()=>{throw new Error('Hand interaction must not roll');};
function combat(classId:ClassId='wizard',level=3):Session{
 const config:Config={heroName:'Components',classId,archetype:classToArchetype(classId),strictDnd2024:true,locale:'en-US',speciesId:'elf',backgroundId:'soldier',setting:'fantasy',tone:'heroic',worldPrompt:'A library',lines:'',veils:''};
 const g=startSession(createGame({...config,worldRoster:buildWorldRoster(config,'solo-components')},low));
 g.pilot!.sheet=buildCharacter({classId,level,origin:{speciesId:'elf',backgroundId:'soldier'}});g.hero.level=level;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.tempHP=0;
 g.enemy={name:{ru:'Цель',en:'Target'},hp:1000,maxHp:1000,ac:15,bonus:0,damage:1,phase:1,round:1,zone:0,intent:'strike',stunned:0,mark:0,resistance:0,legendary:0,partialControl:0,difficulty:'low',saveDC:10,cr:0,arena:false,controlPenalty:0,totalDPR:1,legendaryDamage:0};g.phase='combat';g.pilot!.combatSerial=1;ensureClassCombat(g);return g;
}
const ids=(g:Session)=>classCombatActions(g).map(a=>a.id);
const turn=(g:Session,id:string,rng:RNG=noRoll)=>act(g,id,undefined,rng) as Session;

test('starter Wizard Fire Bolt rejects both occupied hands before dice/resources; real stow restores cast on the same turn',()=>{
 let g=combat();const before=structuredClone(g),slots=structuredClone(g.pilot!.sheet.slots),round=g.enemy!.round;
 assert.ok(!ids(g).includes('class:spell:wizard:fire-bolt'));
 assert.throws(()=>turn(g,'class:spell:wizard:fire-bolt'),/unavailable/i);assert.deepEqual(g,before);
 assert.ok(legalActions(g).some(a=>a.id==='class:equipment:stow-weapon'));
 g=turn(g,'class:equipment:stow-weapon');assert.ok(classMainActionAvailable(g));assert.equal(g.enemy!.round,round);assert.equal(g.bonusUsed,false);assert.deepEqual(g.pilot!.sheet.slots,slots);
 g=turn(g,'class:spell:wizard:fire-bolt',low);assert.equal(g.pending!.kind,'class:fire-bolt');assert.equal(g.classCombat!.normalActions,0);assert.equal(g.enemy!.round,round);assert.deepEqual(g.pilot!.sheet.slots,slots);
});

test('cleric and warlock always have legal equipment declarations; stow/draw retain exact weapon across JSON and next combat',()=>{
 for(const classId of ['cleric','warlock'] as const){
  let g=combat(classId);const original=structuredClone(g.pilot!.sheet.equipment!),slots=structuredClone(g.pilot!.sheet.slots);
  const spell=classId==='cleric'?'guiding-bolt':'eldritch-blast';assert.ok(!ids(g).includes(`class:spell:${classId}:${spell}`));
  assert.ok(ids(g).includes('class:equipment:stow-weapon'));g=turn(g,'class:equipment:stow-weapon');assert.ok(ids(g).includes(`class:spell:${classId}:${spell}`));
  assert.equal(g.pilot!.sheet.equipment!.weapon,null);assert.equal(g.classCombat!.stowedWeapon!.weapon,original.weapon);
  g.enemy=undefined;g.phase='explore';g=JSON.parse(JSON.stringify(g));
  g=beginEncounter(g,'low',low) as Session;
  assert.ok(ids(g).includes('class:equipment:draw-weapon'));g=turn(g,'class:equipment:draw-weapon');
  assert.deepEqual(g.pilot!.sheet.equipment,original);assert.equal(g.classCombat!.stowedWeapon,undefined);assert.deepEqual(g.pilot!.sheet.slots,slots);
 }
});

test('second equipment interaction spends Utilize and preserves turn order; no hidden spell/action payment',()=>{
 let g=combat();const round=g.enemy!.round,resources=structuredClone(g.pilot!.sheet.resources);
 g=turn(g,'class:equipment:stow-weapon');assert.equal(g.classCombat!.normalActions,1);
 g=turn(g,'class:equipment:draw-weapon');assert.equal(g.classCombat!.normalActions,0);assert.equal(g.enemy!.round,round);assert.equal(g.bonusUsed,false);assert.deepEqual(g.pilot!.sheet.resources,resources);
 assert.ok(!ids(g).includes('class:equipment:stow-weapon'));assert.ok(ids(g).includes('class:end-turn'));
});

test('V-only Healing Word and Vicious Mockery need no free hand; Silence blocks V but not S+M Ice Knife',()=>{
 const bard=combat('bard');bard.pilot!.sheet.equipment!.offhand=null;bard.hero.hp=1;
 assert.ok(ids(bard).includes('class:spell:bard:healing-word'));assert.ok(ids(bard).includes('class:spell:bard:vicious-mockery'));
 bard.flags.push('silence');assert.ok(!ids(bard).includes('class:spell:bard:healing-word'));assert.ok(!ids(bard).includes('class:spell:bard:vicious-mockery'));
 const druid=combat('druid');druid.flags.push('silence');assert.ok(ids(druid).includes('class:spell:druid:ice-knife'));
 assert.ok(!ids(druid).includes('class:druid:produce-flame'));
});

test('shared staff, shield and untrained armor use actual rules; Produce Flame later hurl is not a recast',()=>{
 let g=combat('druid');assert.ok(!ids(g).includes('class:druid:produce-flame'));assert.ok(ids(g).includes('class:spell:druid:ice-knife'));
 g=turn(g,'class:equipment:stow-weapon');assert.equal(g.pilot!.sheet.equipment!.material!.access,'carried');assert.ok(ids(g).includes('class:druid:produce-flame'));
 g=turn(g,'class:druid:produce-flame');g.flags.push('silence');assert.ok(ids(g).includes('class:spell:druid:produce-flame'));
 g=turn(g,'class:spell:druid:produce-flame',low);assert.equal(g.pending!.kind,'class:produce-flame');
 const wizard=combat();wizard.pilot!.sheet.equipment!.armor='plate';assert.ok(!ids(wizard).some(a=>a.startsWith('class:spell:')));
});

test('True Strike uses the held proficient dagger itself for priced M and S; no focus or free hand or V is invented',()=>{
 let g=combat('bard');g.pilot!.sheet.equipment={armor:'leather',shield:false,weapon:'dagger',hands:1,offhand:'dagger'};g.flags.push('silence');
 assert.ok(classSpellComponentsAvailable(g,'bard','true-strike'));assert.ok(ids(g).includes('class:spell:bard:true-strike'));
 const slots=structuredClone(g.pilot!.sheet.slots);g=turn(g,'class:spell:bard:true-strike',low);assert.equal(g.pending!.kind,'class:true-strike');assert.deepEqual(g.pilot!.sheet.slots,slots);
 const absent=combat('bard');absent.pilot!.sheet.equipment!.weapon=null;assert.ok(!ids(absent).includes('class:spell:bard:true-strike'));
});

test('Hex initial cast checks components; transferring an existing curse does not recast or expend another slot',()=>{
 let g=combat('warlock');g.flags.push('silence');assert.ok(!ids(g).some(a=>a.startsWith('class:warlock:hex:')));
 g.flags=[];g=turn(g,'class:warlock:hex:str');const slots=structuredClone(g.pilot!.sheet.slots);
 g.classCombat!.hex!.droppedAt={combatId:g.classCombat!.combatId,round:1};g.enemy!.round=2;g.bonusUsed=false;g.flags.push('silence');ensureClassCombat(g);
 assert.ok(ids(g).includes('class:warlock:hex-transfer'));g=turn(g,'class:warlock:hex-transfer');assert.deepEqual(g.pilot!.sheet.slots,slots);
});

test('main and offhand stow keep owned identities distinct and cannot draw a third held object',()=>{
 let g=combat();g.pilot!.sheet.equipment!.material!.access='carried';g.pilot!.sheet.equipment!.offhand='dagger';
 g=turn(g,'class:equipment:stow-offhand');assert.equal(g.classCombat!.stowedOffhand,'dagger');assert.equal(g.pilot!.sheet.equipment!.weapon,'dagger');assert.ok(ids(g).includes('class:spell:wizard:fire-bolt'));
 // Refresh only through the existing turn reducer; the actual retained identity
 // must remain available after the class state is persisted and refreshed.
 g.enemy!.round++;ensureClassCombat(g);g=turn(g,'class:equipment:draw-focus');
 assert.ok(!ids(g).includes('class:equipment:draw-offhand'));assert.equal(g.classCombat!.stowedOffhand,'dagger');
});

test('Minor Illusion component source is S+M, never V; unknown component metadata never grants a cast',()=>{
 const g=combat();g.flags.push('silence');assert.ok(classSpellComponentsAvailable(g,'wizard','minor-illusion'));
 g.pilot!.sheet.equipment!.material=undefined;assert.equal(classSpellComponentsAvailable(g,'wizard','minor-illusion'),false);
 assert.equal(classSpellComponentsAvailable(g,'wizard','unknown-spell'),false);
});

test('SQLite TURN stow survives reopen/replay and later TURN draw restores the exact owned starter weapon',async()=>{
 const {mkdirSync,mkdtempSync}=await import('node:fs');const {randomUUID}=await import('node:crypto');
 const {default:Database}=await import('better-sqlite3');const {openStore}=await import('../src/store.ts');
 const source=combat();source.version=1;const owned=structuredClone(source.pilot!.sheet.equipment),inventory=structuredClone(source.inventory),slots=structuredClone(source.pilot!.sheet.slots);
 mkdirSync('.local/solo-components',{recursive:true});const file=mkdtempSync('.local/solo-components/weapon-')+'/proof.sqlite';openStore(file).close();
 const cid=randomUUID(),pid=randomUUID(),db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,1,?)').run(cid,pid,JSON.stringify(source));
 const read=()=>JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(cid) as {state:string}).state) as Session;
 const request=(action:string,version:number)=>({type:'TURN',campaign_id:cid,player_id:pid,turn_id:randomUUID(),state_version:version,action});
 let store=openStore(file);
 try{
  const stow=request('class:equipment:stow-weapon',1);assert.equal((await store.handle(stow)).state_version,2);const stored=read();
  assert.equal(stored.pilot!.sheet.equipment!.weapon,null);assert.equal(stored.classCombat!.stowedWeapon!.weapon,owned!.weapon);assert.deepEqual(stored.inventory,inventory);assert.deepEqual(stored.pilot!.sheet.slots,slots);
  store.close();store=openStore(file);await store.handle({...request('',2),type:'RESUME'});assert.deepEqual(read(),stored);
  assert.equal((await store.handle(stow)).result,'duplicate');assert.deepEqual(read(),stored);
  const draw=request('class:equipment:draw-weapon',2);assert.equal((await store.handle(draw)).state_version,3);const ready=read();
  assert.deepEqual(ready.pilot!.sheet.equipment,owned);assert.equal(ready.classCombat!.stowedWeapon,undefined);assert.deepEqual(ready.inventory,inventory);assert.deepEqual(ready.pilot!.sheet.slots,slots);assert.equal(ready.enemy!.round,source.enemy!.round);
  assert.equal(ready.classCombat!.normalActions,0,'second item interaction uses Utilize');assert.equal((await store.handle(draw)).result,'duplicate');assert.deepEqual(read(),ready);
 }finally{store.close();db.close();}
});
test('stowing one of two different Light weapons retains a valid primary and exactly one stored item',()=>{
 let g=combat();const gear=g.pilot!.sheet.equipment!;gear.material!.access='carried';gear.offhand='sickle'
 g=turn(g,'class:equipment:stow-weapon')
 assert.equal(g.pilot!.sheet.equipment!.weapon,'sickle');assert.equal(g.pilot!.sheet.equipment!.offhand,null)
 assert.equal(g.classCombat!.stowedOffhand,'dagger')
 assert.ok(ids(g).includes('class:spell:wizard:fire-bolt'))
 assert.ok(ids(g).includes('class:equipment:draw-offhand'))
})
