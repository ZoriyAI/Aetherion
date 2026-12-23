import {partyFixtureJson} from './fixtures/tactical-state.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId,type CharacterInput} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,partyCombatExpire,type PartyCombat} from '../src/party-combat.ts';
import {partyMonkDeflect} from '../src/party-combat-rules.ts';
import {hydratePartyGrid} from '../src/party-grid.ts';
import type {PartyMagicSession} from '../src/party-spells.ts';
import {openStore} from '../src/store.ts';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync} from 'node:fs';
import Database from 'better-sqlite3';
import type {Scene} from '../src/table-scene.ts';
const low:RNG=min=>min,ten:RNG=(min,max)=>max===20?10:min;
const noRoll=()=>{throw new Error('Committed attack and damage must not reroll')};
function hero(id:string,input:CharacterInput={classId:'monk',level:5}):PartyMagicSession{
 const g=startSession(createGame({heroName:id,setting:'fantasy',tone:'heroic',worldPrompt:'A city',lines:'',veils:'',locale:'en-US',archetype:classToArchetype(input.classId),classId:input.classId,strictDnd2024:true},low)) as PartyMagicSession;
 g.pilot!.sheet=buildCharacter(input);g.hero.level=g.pilot!.sheet.totalLevel;g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.hero.stats={...g.pilot!.sheet.abilities};g.tempHP=0;g.pilot!.sheet.abilities.dex=20;return g;
}
function fixture(input:CharacterInput={classId:'monk',level:5}){
 const actors={monk:hero('Monk',input),ally:hero('Ally',{classId:'fighter',level:5})};actors.ally.pilot!.sheet.abilities.dex=10;
 if(input.classes?.some(c=>c.classId==='wizard'))actors.monk.partySpellLoadout={wizard:['shield','counterspell']};
 const c=beginPartyCombat(actors,low);assert.equal(partyCombatView(c,actors,'monk').active,'monk');
 c.profiles['npc-guard'].weapon={...c.profiles['npc-guard'].weapon,count:1,sides:6,flat:2,bonus:30};return {c,actors};
}
const options=(c:PartyCombat,actors:Record<string,Session>,id='monk')=>partyCombatView(c,actors,id).actions.map(a=>a.id);
const focus=(actors:Record<string,Session>)=>actors.monk.pilot!.sheet.resources.focus.remaining;
function hit(c:PartyCombat,actors:Record<string,Session>,rng:RNG=ten){partyCombatStep(c,actors,'monk','move:-5',rng);return c;}
test('physical OA commits damage once, permits decline or timeout without resources, and resumes movement once after JSON',()=>{
 for(const timeout of [false,true]){
  const {c,actors}=fixture(),hp=c.state.actors.monk.hp,points=focus(actors);let rolls=0;
  hit(c,actors,(min,max)=>{rolls++;return max===20?10:min});assert.equal(c.window?.trigger,'deflect_attacks');assert.ok(options(c,actors).includes('deflect-attacks'));assert.equal(c.state.actors.monk.hp,hp);assert.equal(c.positions.monk,0);assert.equal(focus(actors),points);
  const before=rolls,restored=JSON.parse(JSON.stringify(c)) as PartyCombat;
  if(timeout){assert.equal(partyCombatExpire(restored,actors,restored.window!.id,noRoll),true);assert.equal(partyCombatExpire(restored,actors,c.window!.id,noRoll),false);}else partyCombatStep(restored,actors,'monk','decline',noRoll);
  assert.equal(rolls,before);assert.equal(restored.state.actors.monk.hp,hp-3);assert.equal(focus(actors),points);assert.equal(restored.state.actors.monk.reactionAvailable,true);assert.equal(restored.positions.monk,-5);assert.equal(restored.tacticalScene!.tokens.monk.x,-5);assert.equal(restored.state.events.filter(e=>e.kind==='movement'&&e.actorId==='monk').length,1);
 }
});
test('Deflect uses true DEX modifier and Monk level, not proficient save bonus, exhaustion penalty or total character level',()=>{
 const {c,actors}=fixture({classId:'monk',classes:[{classId:'monk',level:3},{classId:'fighter',level:5}],abilities:{str:13,dex:16,con:14,int:10,wis:14,cha:8}});
 actors.monk.pilot!.sheet.abilities.dex=16;c.profiles.monk.saves.dex=99;c.profiles.monk.level=20;
 c.profiles['npc-guard'].weapon.flat=12;const hp=c.state.actors.monk.hp;
 hit(c,actors,ten);partyCombatStep(c,actors,'monk','deflect-attacks',low);
 assert.equal(c.state.actors.monk.hp,hp-(13-(1+3+3)));assert.equal(c.state.actors.monk.reactionAvailable,false);assert.equal(c.window,undefined);assert.ok(c.state.events.some(e=>e.kind==='party-deflect-attacks'));assert.ok(!c.state.events.some(e=>e.actorId==='monk'&&e.kind==='party-spell-admitted'));
 const stats=partyMonkDeflect(actors.monk)!;assert.equal(stats.monkLevel,3);assert.equal(stats.dexterityModifier,3);
});
test('zero damage offers optional redirect without Focus cost; pass preserves Focus and does not demand another Reaction',()=>{
 const {c,actors}=fixture(),points=focus(actors),hp=c.state.actors.monk.hp;hit(c,actors);partyCombatStep(c,actors,'monk','deflect-attacks',low);
 assert.equal(c.window?.trigger,'deflect_redirect');assert.equal(focus(actors),points);assert.equal(c.state.actors.monk.reactionAvailable,false);assert.equal(partyCombatView(c,actors,'monk').window!.consumesReaction,false);assert.equal(partyCombatView(c,actors,'monk').window!.kind,'decision');assert.ok(options(c,actors).includes('deflect-redirect:npc-guard'));assert.deepEqual(options(c,actors,'ally'),[]);
 const restored=JSON.parse(JSON.stringify(c)) as PartyCombat;partyCombatStep(restored,actors,'monk','decline',noRoll);assert.equal(focus(actors),points);assert.equal(restored.state.actors.monk.hp,hp);assert.equal(restored.positions.monk,-5);assert.equal(restored.state.actors.monk.reactionAvailable,false);
});
test('redirect pays one Focus only on chosen legal creature, rolls two Martial Arts dice, uses WIS/PB DC and original damage type',()=>{
 const {c,actors}=fixture(),points=focus(actors);hit(c,actors);partyCombatStep(c,actors,'monk','deflect-attacks',low);c.profiles['npc-guard'].resistances=['piercing'];const hp=c.state.actors['npc-guard'].hp;let rolls=0;
 partyCombatStep(c,actors,'monk','deflect-redirect:npc-guard',(min,max)=>{rolls++;return max===20?1:min});
 assert.equal(focus(actors),points-1);assert.equal(c.state.actors['npc-guard'].hp,hp-Math.floor((2+modifierDex(actors.monk))/2));assert.equal(rolls,3);assert.ok(c.log.some(l=>l.includes('DC '+partyMonkDeflect(actors.monk)!.redirectDC)));assert.throws(()=>partyCombatStep(c,actors,'monk','deflect-redirect:npc-guard',noRoll),/unavailable/);assert.equal(focus(actors),points-1);
});
function modifierDex(g:Session){return Math.floor((g.pilot!.sheet.abilities.dex-10)/2)}
test('Shield is offered before any damage roll; declining preserves later Deflect, using Shield consumes the competing Reaction',()=>{
 for(const useShield of [false,true]){
  const input:CharacterInput={classId:'monk',classes:[{classId:'monk',level:3},{classId:'wizard',level:5}],abilities:{str:10,dex:16,con:14,int:13,wis:14,cha:8}};
  const {c,actors}=fixture(input);assert.ok(c.profiles.monk.spells.shield);assert.ok(c.profiles.monk.spells.counterspell);
  c.profiles.monk.ac=12;c.profiles['npc-guard'].weapon.bonus=3;let damageRolls=0;
  hit(c,actors,(min,max)=>{if(max===6)damageRolls++;return max===20?10:min});
  assert.equal(c.window?.trigger,'attack_hit');assert.deepEqual(options(c,actors),['shield','decline']);assert.equal(damageRolls,0);assert.ok(!JSON.stringify(partyCombatView(c,actors,'monk').window).includes('3 damage'));
  if(useShield){const before=c.profiles.monk.standardSlots[0];partyCombatStep(c,actors,'monk','shield',noRoll);assert.equal(c.window,undefined);assert.equal(c.state.actors.monk.reactionAvailable,false);assert.equal(c.profiles.monk.standardSlots[0],before-1);}
  else {partyCombatStep(c,actors,'monk','decline',(min,max)=>{if(max===6)damageRolls++;return min});assert.equal(damageRolls,1);assert.equal(c.window?.trigger,'deflect_attacks');assert.equal(c.state.actors.monk.reactionAvailable,true);}
 }
});
test('class levels and hit damage types govern availability, including Deflect Energy only at Monk13 and Magic Missile never triggers',()=>{
 for(const [level,type,expected] of [[2,'piercing',false],[3,'fire',false],[12,'fire',false],[13,'fire',true],[3,'piercing',true]] as const){
  const {c,actors}=fixture({classId:'monk',level});c.profiles['npc-guard'].weapon.type=type;hit(c,actors);assert.equal(c.window?.trigger==='deflect_attacks',expected);
 }
 const {c,actors}=fixture();actors.monk.pilot!.sheet.resources.focus.remaining=0;hit(c,actors);assert.ok(options(c,actors).includes('deflect-attacks'));partyCombatStep(c,actors,'monk','deflect-attacks',low);assert.equal(c.window,undefined);assert.equal(c.state.actors.monk.reactionAvailable,false);
 const absent=fixture({classId:'fighter',level:5});hit(absent.c,absent.actors);assert.ok(!options(absent.c,absent.actors).includes('deflect-attacks'));
});
test('melee redirect range is5ft, ranged is60ft with Total Cover blocked, and blind monks cannot redirect',()=>{
 for(const ranged of [false,true]){
  const {c,actors}=fixture();c.profiles['npc-guard'].weapon.ranged=ranged;c.profiles['npc-guard'].weapon.range=60;c.profiles['npc-guard'].weapon.longRange=60;
  const scene=hydratePartyGrid(c);scene.tokens['npc-mage'].x=30;c.positions['npc-mage']=30;
  if(ranged){partyCombatStep(c,actors,'monk','end-turn',ten);if(!c.window)partyCombatStep(c,actors,'ally','end-turn',ten);}else hit(c,actors);
  partyCombatStep(c,actors,'monk','deflect-attacks',low);
  assert.equal(options(c,actors).includes('deflect-redirect:npc-mage'),ranged);
  if(ranged){c.tacticalScene!.obstacles.push({id:'wall',kind:'wall',x:15,y:0,widthFt:5,heightFt:5,cover:'total',blocksLineOfEffect:true});assert.throws(()=>partyCombatStep(c,actors,'monk','deflect-redirect:npc-mage',low),/unavailable/);}
 }
 const blind=fixture();blind.c.state.actors.monk.conditions.push('Blinded');hit(blind.c,blind.actors);partyCombatStep(blind.c,blind.actors,'monk','deflect-attacks',low);assert.equal(blind.c.window,undefined);
});
test('a missed attack, incapacitated monk, save-based Fireball and spent Reaction cannot trigger Deflect',()=>{
 const miss=fixture();miss.c.profiles['npc-guard'].weapon.bonus=-30;hit(miss.c,miss.actors);assert.equal(miss.c.window,undefined);
 const spent=fixture();spent.c.state.actors.monk.reactionAvailable=false;hit(spent.c,spent.actors);assert.equal(spent.c.window,undefined);
 const asleep=fixture();asleep.c.state.actors.monk.conditions=['Stunned'];assert.deepEqual(options(asleep.c,asleep.actors),['end-turn']);
});

test('real shared SQLite API admits reduction, reconnects to redirect and deduplicates both resource decisions',async()=>{
 mkdirSync('.local/alpha4',{recursive:true});const file=mkdtempSync('.local/alpha4/party-deflect-api-')+'/table.sqlite';let store=openStore(file);
 const cid=randomUUID(),owner=randomUUID();type Packet=Parameters<typeof store.table.handle>[0];
 let version=0,credential='';const packet=(type:string,extra:Partial<Packet>={}):Packet=>({type,campaign_id:cid,player_id:owner,turn_id:randomUUID(),state_version:version,seat_token:credential,seat_index:1,...extra});
 try{
  const created=await store.table.create(packet('SESSION_CREATE',{table_mode:'shared_device',player_count:2,reaction_seconds:120,offline:true,config:{heroName:'',archetype:'SPECIALIST',locale:'en-US',worldPrompt:'A city of crystal',setting:'fantasy',tone:'heroic',scope:'oneshot',lines:'',veils:'',strictDnd2024:true,startLevel:5}}));credential=created.seat_token;
  const {c,actors}=fixture();hit(c,actors);const originalFocus=focus(actors);store.close();
  const seed=new Database(file);seed.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY;');const row=seed.prepare('SELECT state FROM campaigns WHERE id=?').get(cid) as {state:string};const scene=JSON.parse(row.state) as Scene;
  const seats=seed.prepare('SELECT player_id FROM campaign_seats WHERE campaign_id=? ORDER BY seat_index').all(cid) as {player_id:string}[];
  const rename=(value:unknown)=>JSON.parse(JSON.stringify(value).replaceAll('"monk"',JSON.stringify(seats[0].player_id)).replaceAll('"ally"',JSON.stringify(seats[1].player_id)));
  scene.actors={[seats[0].player_id]:actors.monk,[seats[1].player_id]:actors.ally};scene.combat=rename(c);scene.phase='combat';scene.floor=owner;scene.deadline={id:c.window!.id,at:Date.now()+120000};
  seed.prepare('UPDATE campaigns SET state=? WHERE id=?').run(partyFixtureJson(cid,scene),cid);seed.close();store=openStore(file);
  const reduction=packet('REACTION_DECISION',{decision:'use',action_id:'deflect-attacks',window_id:c.window!.id});assert.equal((await store.table.handle(reduction)).result,'ok');version=store.table.project(cid,owner).state_version;assert.equal(version,1);assert.equal((await store.table.handle(reduction)).result,'duplicate');
  const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(cid) as {state:string}).state) as Scene}finally{db.close()}};
  const reduced=read();assert.equal(reduced.actors[owner].pilot!.sheet.resources.focus.remaining,originalFocus);assert.equal(reduced.combat!.state.actors[owner].reactionAvailable,false);assert.equal(reduced.combat!.window!.trigger,'deflect_redirect');const deadline=reduced.deadline!.at;
  store.close();store=openStore(file);await store.table.handle(packet('SEAT_RESUME'));
  assert.equal(read().deadline!.at,deadline);assert.deepEqual(read().combat!.queue,reduced.combat!.queue);assert.equal(store.table.project(cid,owner).state_version,1);
  const redirect=packet('REACTION_DECISION',{decision:'use',action_id:'deflect-redirect:npc-guard',window_id:reduced.combat!.window!.id});assert.equal((await store.table.handle(redirect)).result,'ok');version=store.table.project(cid,owner).state_version;assert.equal(version,2);assert.equal((await store.table.handle(redirect)).result,'duplicate');
  const saved=read();assert.equal(saved.actors[owner].pilot!.sheet.resources.focus.remaining,originalFocus-1);assert.equal(saved.combat!.positions[owner],-5);assert.equal(saved.combat!.tacticalScene!.tokens[owner].x,-5);assert.equal(saved.combat!.state.events.filter(e=>e.kind==='movement'&&e.actorId===owner).length,1);
  const check=new Database(file,{readonly:true});assert.equal((check.prepare('SELECT COUNT(*) AS n FROM table_receipts WHERE kind=? AND campaign_id=?').get('REACTION_DECISION',cid) as {n:number}).n,2);check.close();
 }finally{store.close()}
});


test('critical physical damage is rolled twice before Deflect and antimagic does not block this nonmagical reaction',()=>{
 const {c,actors}=fixture();actors.monk.flags.push('antimagic');c.profiles['npc-guard'].weapon.flat=20;let dice=0;
 hit(c,actors,(min,max)=>{if(max===6)dice++;return max===20?20:min});assert.equal(dice,2);assert.equal(c.window?.trigger,'deflect_attacks');const hp=c.state.actors.monk.hp;
 partyCombatStep(c,actors,'monk','deflect-attacks',low);assert.equal(hp-c.state.actors.monk.hp,22-(1+5+5));assert.equal(c.window,undefined);
});
function reachMageWindow(c:PartyCombat,actors:Record<string,Session>,rng:RNG=ten){
 for(let n=0;n<30;n++){
  if(c.window){if(c.window.trigger==='spell_cast')return;const who=c.window.eligible.find(id=>options(c,actors,id).includes('decline'));assert.ok(who);partyCombatStep(c,actors,who,'decline',rng);}
  else {const active=partyCombatView(c,actors,'monk').active;if(active==='monk'&&c.state.turn>1)return;assert.ok(active);partyCombatStep(c,actors,active,'end-turn',rng);}
 }
 assert.fail('Expected real enemy mage turn');
}
test('declining physical Deflect preserves actual Counterspell, whose use spends Reaction and retains the interrupted enemy slot',()=>{
 const {c,actors}=fixture({classId:'monk',classes:[{classId:'monk',level:3},{classId:'wizard',level:5}],abilities:{str:10,dex:16,con:14,int:13,wis:14,cha:8}});
 // Decline Shield before its hit damage exists, then preserve the Monk reaction.
 hit(c,actors);assert.equal(c.window?.trigger,'attack_hit');partyCombatStep(c,actors,'monk','decline',ten);assert.equal(c.window?.trigger,'deflect_attacks');partyCombatStep(c,actors,'monk','decline',noRoll);
 reachMageWindow(c,actors);assert.equal(c.window?.trigger,'spell_cast');assert.ok(options(c,actors).includes('counterspell'));
 const slots=c.profiles.monk.standardSlots[2],enemySlots=c.profiles['npc-mage'].standardSlots[0];partyCombatStep(c,actors,'monk','counterspell',low);
 assert.equal(c.profiles.monk.standardSlots[2],slots-1);assert.equal(c.profiles['npc-mage'].standardSlots[0],enemySlots);assert.ok(c.state.events.some(e=>e.actorId==='monk'&&e.kind==='reaction'));
});
test('spending Deflect prevents Shield and Counterspell until own next start; automatic Magic Missile offers no Deflect even at Monk13',()=>{
 const {c,actors}=fixture({classId:'monk',level:13});hit(c,actors);partyCombatStep(c,actors,'monk','deflect-attacks',low);partyCombatStep(c,actors,'monk','decline',noRoll);
 const enemySlots=c.profiles['npc-mage'].standardSlots[0],events=c.state.events.length;
 reachMageWindow(c,actors);assert.equal(c.profiles['npc-mage'].standardSlots[0],enemySlots-1);assert.equal(c.window,undefined);
 const windows=c.state.events.slice(events).filter(e=>e.kind==='reaction-window').map(e=>(e.detail as {trigger:string}).trigger);assert.ok(!windows.includes('deflect_attacks'));assert.ok(!windows.includes('magic_missile'));
});

test('real Monk/Wizard spending Deflect cannot Shield or Counterspell the following enemy cast before its own next turn',()=>{
 const {c,actors}=fixture({classId:'monk',classes:[{classId:'monk',level:3},{classId:'wizard',level:5}],abilities:{str:10,dex:16,con:14,int:13,wis:14,cha:8}});
 hit(c,actors);partyCombatStep(c,actors,'monk','decline',ten);partyCombatStep(c,actors,'monk','deflect-attacks',low);partyCombatStep(c,actors,'monk','decline',noRoll);
 const own=structuredClone(c.profiles.monk.standardSlots),enemy=c.profiles['npc-mage'].standardSlots[0];reachMageWindow(c,actors);
 assert.equal(c.profiles['npc-mage'].standardSlots[0],enemy-1);assert.deepEqual(c.profiles.monk.standardSlots,own);assert.equal(c.window,undefined);
});
test('real Fireball saving-throw damage never opens Deflect Energy even for an otherwise eligible Monk13',()=>{
 const actors={mage:hero('Mage',{classId:'wizard',level:5}),monk:hero('Monk',{classId:'monk',level:13})};actors.mage.pilot!.sheet.abilities.dex=30;actors.mage.partySpellLoadout={wizard:['fireball']};
 const c=beginPartyCombat(actors,low);c.profiles.monk.saves.dex=-30;const hp=c.state.actors.monk.hp;
 partyCombatStep(c,actors,'mage','cast:fireball:point=0',low);assert.equal(c.window,undefined);assert.equal(c.state.actors.monk.reactionAvailable,true);assert.equal(hp-c.state.actors.monk.hp,4);assert.ok(!c.state.events.some(e=>e.kind==='reaction-window'&&(e.detail as {trigger:string}).trigger==='deflect_attacks'));
});
