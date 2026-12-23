import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId,type ClassLevel} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView,partyCombatExpire,type PartyCombat} from '../src/party-combat.ts';
import {hydratePartyGrid} from '../src/party-grid.ts';
import {partyHeroProfile} from '../src/party-combat-rules.ts';
import type {PartyMagicSession} from '../src/party-spells.ts';
import {CREATURE_TYPES} from '../packages/rules-engine/events.ts';
import {sharedNarration} from '../web/shared-narration.js';
import {tableText} from '../web/shared-locale.js';
const low:RNG=lo=>lo,hit:RNG=(lo,hi)=>hi===20?10:lo;
const json=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
function hero(name:string,cls:ClassId='paladin',level=5,classes?:ClassLevel[]):PartyMagicSession{
 const g=startSession(createGame({heroName:name,classId:cls,archetype:classToArchetype(cls),locale:'en-US',strictDnd2024:true,setting:'fantasy',tone:'heroic',worldPrompt:'City',lines:'',veils:''},low)) as PartyMagicSession;
 g.pilot!.sheet=buildCharacter({classId:cls,level:classes?.reduce((sum,c)=>sum+c.level,0)??level,...(classes?{classes,abilities:{str:15,dex:15,con:13,int:13,wis:13,cha:14}}:{})});g.hero.hp=g.hero.maxHp=500;g.hero.level=g.pilot!.sheet.totalLevel;g.tempHP=0;return g;
}
function place(c:PartyCombat,id:string,x:number,y=0){const scene=hydratePartyGrid(c);Object.assign(scene.tokens[id],{x,y});c.positions[id]=x;hydratePartyGrid(c);}
function fixture({level=5,classes,prepared,weapon}:{level?:number;classes?:ClassLevel[];prepared?:Partial<Record<ClassId,string[]>>;weapon?:'shortsword'|'spear'|'longbow'|null}={}){
 const actors={hero:hero('Paladin','paladin',level,classes),ally:hero('Ally','fighter',level)};actors.hero.pilot!.sheet.abilities.dex=30;
 if(prepared)actors.hero.partySpellLoadout=prepared;
 if(weapon!==undefined)actors.hero.pilot!.sheet.equipment={armor:null,shield:false,weapon,hands:weapon==='longbow'?2:1};
 const c=beginPartyCombat(actors,low);assert.equal(partyCombatView(c,actors,'hero').active,'hero');
 for(const a of Object.values(c.state.actors)){a.hp=a.maxHp=500;a.reactionAvailable=false;}
 c.profiles.hero.weapon.bonus=5;c.profiles.hero.weapon.flat=3;c.profiles.hero.dagger.bonus=5;c.profiles.hero.dagger.flat=3;
 c.profiles['npc-guard'].ac=12;place(c,'hero',0);place(c,'ally',-30,30);place(c,'npc-guard',5);place(c,'npc-mage',60,30);
 return {c,actors};
}
function strike(f:ReturnType<typeof fixture>,rng:RNG=hit){partyCombatStep(f.c,f.actors,'hero','attack:npc-guard',rng);}
function free(f:ReturnType<typeof fixture>,rng:RNG=low){partyCombatStep(f.c,f.actors,'hero','divine-smite:free',rng);}
const damage=(c:PartyCombat)=>500-c.state.actors['npc-guard'].hp;

test('Divine Smite is not an ordinary spell action: a confirmed hit opens an optional BA without spending resources or damage dice',()=>{
 const f=fixture(),slots=[...f.c.profiles.hero.standardSlots];
 assert.ok(!partyCombatView(f.c,f.actors,'hero').actions.some(a=>a.id.startsWith('cast:divine-smite:')));
 let faces=0;strike(f,(_lo,hi)=>{assert.equal(hi,20);faces++;return 10;});
 const w=partyCombatView(f.c,f.actors,'hero').window!;assert.equal(w.trigger,'divine_smite');assert.equal(w.kind,'decision');assert.equal(w.consumesReaction,false);assert.ok(w.options.some(a=>a.id==='divine-smite:free'));assert.ok(w.options.some(a=>a.id==='divine-smite:standard:1'));assert.ok(w.options.some(a=>a.id==='divine-smite:standard:2'));
 assert.equal(faces,1);assert.equal(damage(f.c),0);assert.equal(f.c.state.ledger.bonusAction,null);assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,1);assert.deepEqual(f.c.profiles.hero.standardSlots,slots);
 const restored=json(f),old=w.id;let dice=0;free(restored,(_lo,hi)=>{assert.equal(hi,8);dice++;return 1;});
 assert.equal(dice,3,'1 weapon d8 + 2 radiant d8');assert.equal(damage(restored.c),6);assert.equal(restored.c.lastRoll?.face,10);assert.equal(restored.c.state.ledger.bonusAction,'divine-smite');assert.equal(restored.c.state.ledger.attacksRemaining,1);
 assert.equal(restored.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,0);assert.deepEqual(restored.c.profiles.hero.standardSlots,slots);assert.ok(!restored.c.state.slotSpentBy.includes('hero'));assert.equal(restored.c.state.actors.hero.reactionAvailable,false);assert.equal(restored.c.state.events.filter(e=>e.actorId==='hero'&&e.kind==='reaction').length,0);
 assert.equal(partyCombatExpire(restored.c,restored.actors,old,()=>{throw Error('Stale timer rerolled')}),false);
 strike(restored);assert.equal(restored.c.window,undefined,'Spent BA bars another Smite on Extra Attack');assert.equal(damage(restored.c),10);
});
for(const type of CREATURE_TYPES)test(`Divine Smite uses actual ${type} identity for its extra radiant die`,()=>{
 const f=fixture();f.c.profiles['npc-guard'].creatureType=type;strike(f);let dice=0;free(f,(_lo,hi)=>{assert.equal(hi,8);dice++;return 1;});
 const bonus=type==='Fiend'||type==='Undead'?1:0;assert.equal(dice,3+bonus);assert.equal(damage(f.c),6+bonus);
});
for(const type of ['Humanoid','Undead','Fiend'])test(`critical ${type} doubles weapon and Divine Smite dice without doubling flat damage`,()=>{
 const f=fixture();f.c.profiles['npc-guard'].creatureType=type;strike(f,(_lo,hi)=>hi===20?20:1);let dice=0;free(f,(_lo,hi)=>{assert.equal(hi,8);dice++;return 1;});
 const expected=type==='Humanoid'?6:8;assert.equal(dice,expected);assert.equal(damage(f.c),expected+3);assert.equal(f.c.lastRoll?.face,20);
});
for(const decline of ['decline','timeout'])test(`Divine Smite ${decline} preserves payment and BA, finishes only this hit, and allows the next earned attack`,()=>{
 const f=fixture();strike(f);const slots=[...f.c.profiles.hero.standardSlots];
 if(decline==='decline')partyCombatStep(f.c,f.actors,'hero','decline',low);else partyCombatExpire(f.c,f.actors,f.c.window!.id,low);
 assert.equal(damage(f.c),4);assert.equal(f.c.state.ledger.attacksRemaining,1);assert.equal(f.c.state.ledger.bonusAction,null);assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,1);assert.deepEqual(f.c.profiles.hero.standardSlots,slots);
 strike(f);assert.equal(f.c.window?.trigger,'divine_smite');free(f);assert.equal(damage(f.c),10);
});
test('explicit higher-level standard slot upcasts Smite without consuming the optional free class use',()=>{
 const f=fixture();f.c.profiles['npc-guard'].creatureType='Undead';const slots=[...f.c.profiles.hero.standardSlots];strike(f);
 partyCombatStep(f.c,f.actors,'hero','divine-smite:standard:2',low);
 assert.equal(damage(f.c),8);assert.equal(f.c.profiles.hero.standardSlots[1],slots[1]-1);assert.equal(f.c.profiles.hero.standardSlots[0],slots[0]);assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,1);assert.ok(f.c.state.slotSpentBy.includes('hero'));
});
test('earned Pact Magic can pay an explicitly chosen slot and retains standard slots and free use',()=>{
 const f=fixture({classes:[{classId:'paladin',level:2},{classId:'warlock',level:3}]});const slots=[...f.c.profiles.hero.standardSlots],pact=f.c.profiles.hero.pact.remaining;strike(f);
 assert.ok(partyCombatView(f.c,f.actors,'hero').actions.some(a=>a.id==='divine-smite:pact:2'));partyCombatStep(f.c,f.actors,'hero','divine-smite:pact:2',low);
 assert.equal(damage(f.c),7);assert.equal(f.c.profiles.hero.pact.remaining,pact-1);assert.deepEqual(f.c.profiles.hero.standardSlots,slots);assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,1);
});
test('one spent slot bars slot Smite but not an earned free use; a spent BA bars both',()=>{
 const f=fixture();f.c.state.slotSpentBy.push('hero');strike(f);assert.deepEqual(partyCombatView(f.c,f.actors,'hero').actions.map(a=>a.id).sort(),['decline','divine-smite:free']);free(f);assert.equal(damage(f.c),6);
 const spent=fixture();spent.c.state.ledger.bonusAction='existing-bonus';strike(spent);assert.equal(spent.c.window,undefined);assert.equal(damage(spent.c),4);assert.equal(spent.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,1);
});
test('L1 must explicitly prepare the spell and pays a slot; L2 always prepares it outside the ordinary cap',()=>{
 const unprepared=fixture({level:1,prepared:{paladin:[]}});strike(unprepared);assert.equal(unprepared.c.window,undefined);assert.equal(damage(unprepared.c),4);
 const prepared=fixture({level:1,prepared:{paladin:['divine-smite']}});strike(prepared);assert.deepEqual(partyCombatView(prepared.c,prepared.actors,'hero').actions.map(a=>a.id).sort(),['decline','divine-smite:standard:1']);const slots=prepared.c.profiles.hero.standardSlots[0];partyCombatStep(prepared.c,prepared.actors,'hero','divine-smite:standard:1',low);assert.equal(damage(prepared.c),6);assert.equal(prepared.c.profiles.hero.standardSlots[0],slots-1);assert.equal(prepared.actors.hero.pilot!.sheet.resources['divine-smite-free'],undefined);
 const l2=fixture({level:2,prepared:{paladin:['cure-wounds','bless','shield-of-faith','divine-smite']}});assert.equal(Object.keys(l2.c.profiles.hero.spells).length,4);assert.ok(l2.c.profiles.hero.spells['divine-smite']);strike(l2);assert.equal(l2.c.window?.trigger,'divine_smite');
 const old=fixture({level:2,prepared:{paladin:[]}});delete old.c.profiles.hero.spells['divine-smite'];old.c.state.actors.hero.bonusActions=[];strike(old);free(old);assert.equal(damage(old.c),6,'A saved pre-feature encounter migrates only a real earned grant');
});
for(const flag of ['silence','antimagic','emp_antimagic','rage'])test(`${flag} bars Divine Smite before payment including its free use`,()=>{
 const f=fixture();if(flag==='rage')f.actors.hero.pilot!.sheet.active.rage=true;else f.actors.hero.flags.push(flag);strike(f);assert.equal(f.c.window,undefined);assert.equal(damage(f.c),4);assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,1);
});
test('Smite never applies on a miss or a hit negated by a real Shield',()=>{
 const miss=fixture();strike(miss,low);assert.equal(miss.c.window,undefined);assert.equal(damage(miss.c),0);
 const f=fixture();f.c.profiles['npc-guard'].spells.shield={classId:'wizard',ability:'int',bonus:6,dc:14};f.c.profiles['npc-guard'].standardSlots=[1];f.c.state.actors['npc-guard'].reactionFeatures=['shield'];f.c.state.actors['npc-guard'].reactionAvailable=true;
 strike(f,(_lo,hi)=>{assert.equal(hi,20,'No damage before Shield or Smite');return 10;});assert.equal(f.c.window,undefined);assert.equal(f.c.lastRoll?.success,false);assert.equal(damage(f.c),0);assert.equal(f.c.profiles['npc-guard'].standardSlots[0],0);assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,1);
});
test('2024 Melee weapon category includes a thrown spear, excludes a Bow; Unarmed Strike qualifies',()=>{
 const thrown=fixture({weapon:'spear'});place(thrown.c,'npc-guard',20);partyCombatStep(thrown.c,thrown.actors,'hero','throw:npc-guard',hit);assert.equal(thrown.c.window?.trigger,'divine_smite');free(thrown);assert.equal(damage(thrown.c),6);
 const bow=fixture({weapon:'longbow'});place(bow.c,'npc-guard',20);strike(bow);assert.equal(bow.c.window,undefined);assert.equal(damage(bow.c),4);
 const unarmed=fixture({weapon:null});strike(unarmed);assert.equal(unarmed.c.window?.trigger,'divine_smite');free(unarmed);assert.equal(damage(unarmed.c),5);
});
test('a melee spell attack cannot trigger Smite and no off-turn Opportunity Attack spends a BA',()=>{
 const caster=fixture({classes:[{classId:'paladin',level:2},{classId:'wizard',level:3}],prepared:{paladin:[],wizard:['chill-touch']}});caster.c.weaponsStowed=['hero'];partyCombatStep(caster.c,caster.actors,'hero','cast:chill-touch:npc-guard',hit);assert.equal(caster.c.window,undefined);assert.equal(caster.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,1);
 const f=fixture();f.c.state.actors.hero.reactionAvailable=true;partyCombatStep(f.c,f.actors,'hero','end-turn',low);partyCombatStep(f.c,f.actors,'ally','end-turn',hit);assert.equal(f.c.window?.trigger,'opportunity_attack');partyCombatStep(f.c,f.actors,'hero','opportunity',hit);assert.notEqual(f.c.window?.trigger,'divine_smite');assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,1);assert.ok(f.c.state.events.some(e=>e.actorId==='hero'&&e.kind==='reaction'));assert.ok(!f.c.state.events.some(e=>e.actorId==='hero'&&e.kind==='bonus-action'));
});
test('actual Paladin/Rogue multiclass can choose both Sneak Attack and Smite on the same critical hit',()=>{
 const f=fixture({classes:[{classId:'paladin',level:5},{classId:'rogue',level:5}],weapon:'shortsword'});place(f.c,'ally',5,5);f.c.profiles['npc-guard'].creatureType='Undead';strike(f,(_lo,hi)=>hi===20?20:1);assert.equal(f.c.window?.trigger,'sneak_attack');
 partyCombatStep(f.c,f.actors,'hero','sneak-attack',()=>{throw Error('No damage while choosing the next optional hit benefit')});assert.equal(f.c.window?.trigger,'divine_smite');
 const restored=json(f);let d6=0,d8=0;free(restored,(_lo,hi)=>{if(hi===6){d6++;return 1;}assert.equal(hi,8);d8++;return 1;});assert.equal(d6,8,'2 shortsword + 6 Sneak dice');assert.equal(d8,6,'critical Undead Smite');assert.equal(damage(restored.c),17);assert.equal(restored.c.lastRoll?.face,20);assert.equal(restored.c.state.ledger.attacksRemaining,1);
});
test('mixed weapon and Smite damage uses typed defenses and one final concentration save for the hit',()=>{
 const f=fixture();f.c.profiles['npc-guard'].resistances=['slashing'];f.c.profiles['npc-guard'].vulnerabilities=['radiant'];f.c.profiles['npc-guard'].flatReductions={radiant:1};f.c.profiles['npc-guard'].saves.con=0;f.c.state.actors['npc-guard'].concentrating='test';strike(f);let concentration=0;
 free(f,(_lo,hi)=>{if(hi===20){concentration++;return 1;}assert.equal(hi,8);return 1;});assert.equal(damage(f.c),4,'floor(4 physical/2) + (2 radiant-1)*2');assert.equal(concentration,1);assert.equal(f.c.state.actors['npc-guard'].concentrating,null);assert.equal(f.c.log.filter(s=>s.includes('Gate guard: CON')).length,1);
});
function grantCounter(c:PartyCombat){c.profiles['npc-mage'].spells.counterspell={classId:'wizard',ability:'int',bonus:6,dc:14};c.state.actors['npc-mage'].reactionFeatures=['counterspell'];c.state.actors['npc-mage'].reactionAvailable=true;}
for(const payment of ['free','standard:2'])test(`explicit NPC Counterspell interrupts ${payment} Smite, preserves target slot and resumes weapon hit exactly once`,()=>{
 const f=fixture();grantCounter(f.c);strike(f);const slots=[...f.c.profiles.hero.standardSlots],mageSlots=f.c.profiles['npc-mage'].standardSlots[2];let damageDice=0,saves=0;
 partyCombatStep(f.c,f.actors,'hero','divine-smite:'+payment,(_lo,hi)=>{if(hi===20){saves++;return 1;}damageDice++;return 1;});
 assert.equal(saves,1);assert.equal(damageDice,1,'Only original weapon damage survives Counterspell');assert.equal(damage(f.c),4);assert.deepEqual(f.c.profiles.hero.standardSlots,slots);assert.ok(!f.c.state.slotSpentBy.includes('hero'));assert.equal(f.c.profiles['npc-mage'].standardSlots[2],mageSlots-1);assert.equal(f.c.state.ledger.bonusAction,'divine-smite');assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,payment==='free'?0:1);assert.equal(f.c.lastRoll?.face,10);assert.equal(f.c.window,undefined);
});
for(const locale of ['ru-RU','en-US'])test(`Divine Smite ${locale} decision uses canonical payment labels and no Reaction offer`,()=>{
 const f=fixture();strike(f);const view=partyCombatView(f.c,f.actors,'hero'),w=view.window!;
 const room={phase:'combat',gm:'',turn_floor:'hero',seats:[{seat_index:1,player_id:'hero',hero_name:'Paladin'}],combat:{turn:f.c.state.turn},reactions:[{seat:1,window_id:w.id,trigger:w.trigger,kind:w.kind,options:w.options}]};const speech=sharedNarration(room,{...room,reactions:[]},locale).text;
 assert.ok(speech.includes(tableText(locale,'DivineSmiteDecisionTitle')));assert.ok(speech.includes(tableText(locale,'DivineSmiteHelp')));assert.ok(speech.includes(tableText(locale,'DivineSmiteDecline')));assert.ok(!speech.includes(tableText(locale,'RespondPrompt',{HeroName:'Paladin'})));
 for(const choice of w.options.filter(a=>a.id!=='decline'))assert.ok(tableText(locale,choice.uiKey!,choice.uiArgs).length>0);
});

test('slot Smite reserves payment through Counterspell; successful CON save commits it once with all damage',()=>{
 const f=fixture();grantCounter(f.c);f.c.profiles.hero.conSave=30;strike(f);const slots=[...f.c.profiles.hero.standardSlots],mageSlots=f.c.profiles['npc-mage'].standardSlots[2];let d8=0;
 partyCombatStep(f.c,f.actors,'hero','divine-smite:standard:2',(_lo,hi)=>{if(hi===20)return 1;assert.equal(hi,8);d8++;return 1;});
 assert.equal(d8,4);assert.equal(damage(f.c),7);assert.equal(f.c.profiles.hero.standardSlots[1],slots[1]-1);assert.equal(f.c.profiles['npc-mage'].standardSlots[2],mageSlots-1);assert.ok(f.c.state.slotSpentBy.includes('hero'));assert.ok(f.c.state.slotSpentBy.includes('npc-mage'));assert.equal(f.c.lastRoll?.face,10);
});
test('free Smite survives nested own Counterspell and JSON reconnect; Counterspell spends the one slot, Smite spends only its class use',()=>{
 const f=fixture({classes:[{classId:'paladin',level:2},{classId:'wizard',level:5}],prepared:{paladin:[],wizard:['counterspell']},weapon:'shortsword'});f.c.state.actors.hero.reactionAvailable=true;grantCounter(f.c);strike(f);const decisionId=f.c.window!.id,slots=[...f.c.profiles.hero.standardSlots],enemySlots=f.c.profiles['npc-mage'].standardSlots[2];
 free(f,()=>{throw Error('No roll before the counter-Counterspell decision')});assert.equal(f.c.window?.trigger,'spell_cast');assert.ok(partyCombatView(f.c,f.actors,'hero').actions.some(a=>a.id==='counterspell'));assert.equal(damage(f.c),0);assert.equal(f.c.state.ledger.bonusAction,'divine-smite');assert.deepEqual(f.c.profiles.hero.standardSlots,slots);assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,0);
 const restored=json(f);partyCombatStep(restored.c,restored.actors,'hero','counterspell',low);
 assert.equal(damage(restored.c),6);assert.equal(restored.c.lastRoll?.face,10);assert.equal(restored.c.profiles.hero.standardSlots[2],slots[2]-1);assert.equal(restored.c.profiles['npc-mage'].standardSlots[2],enemySlots,'Countered hostile Counterspell retains its reserved slot');assert.equal(restored.c.state.actors.hero.reactionAvailable,false);assert.equal(restored.c.state.events.filter(e=>e.actorId==='hero'&&e.kind==='reaction').length,1);assert.equal(restored.c.window,undefined);assert.equal(partyCombatExpire(restored.c,restored.actors,decisionId,()=>{throw Error('Stale decision rerolled')}),false);
});
test('forged or stale Smite payment is atomic and a cancelled choice never spends a free use',()=>{
 const f=fixture();strike(f);const before=structuredClone(f);for(const action of ['divine-smite:standard:9','divine-smite:pact:2','divine-smite:standard:0','cast:divine-smite:npc-guard']){assert.throws(()=>partyCombatStep(f.c,f.actors,'hero',action,()=>{throw Error('Invalid payment rolled')}));assert.deepEqual(f,before);}
 f.actors.hero.flags.push('silence');const silent=structuredClone(f);assert.throws(()=>free(f,()=>{throw Error('Silenced spell rolled')}));assert.deepEqual(f,silent);partyCombatStep(f.c,f.actors,'hero','decline',low);assert.equal(damage(f.c),4);assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,1);
});

import Database from 'better-sqlite3';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../src/store.ts';
import {partyFixtureJson} from './fixtures/tactical-state.ts';
import type {Scene} from '../src/table-scene.ts';
import type {Config} from '../src/contract.ts';
test('actual PartyTable repository reopens a pending Smite decision, resolves once, archives window and replays without payment or dice',async()=>{
 mkdirSync('.local/dice-party-smite-store',{recursive:true});const dir=mkdtempSync('.local/dice-party-smite-store/run-'),file=dir+'/party.sqlite';
 let store=openStore(file);const campaign=randomUUID(),player=randomUUID();type Packet=Parameters<typeof store.table.handle>[0];
 const config:Config={locale:'en-US',heroName:'',setting:'fantasy',archetype:'VANGUARD',tone:'heroic',worldPrompt:'An isolated city',lines:'',veils:'',strictDnd2024:true};
 const create={type:'SESSION_CREATE',campaign_id:campaign,player_id:player,turn_id:randomUUID(),state_version:0,table_mode:'shared_device',player_count:1,offline:true,config:{...config,startLevel:5}} as Packet;
 const created=await store.table.create(create);const token=created.seat_token;
 await store.table.handle({...create,type:'SEAT_READY',turn_id:randomUUID(),seat_token:token,seat_index:1,hero:{heroName:'Orin',playerRealName:'QA',classId:'paladin',speciesId:'human',backgroundId:'guard'}});
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene;}finally{db.close();}};
 try{
  const state=read();state.actors[player].pilot!.sheet.abilities.dex=30;state.combat=beginPartyCombat(state.actors,low);state.phase='combat';state.floor=player;state.campaign!.battles=1;
  for(const id of ['npc-guard','npc-mage'])state.combat.state.actors[id].hp=state.combat.state.actors[id].maxHp=500;
  partyCombatStep(state.combat,state.actors,player,'attack:npc-guard',hit);assert.equal(state.combat.window?.trigger,'divine_smite');const id=state.combat.window!.id,slots=[...state.combat.profiles[player].standardSlots];
  const version=store.table.project(campaign,player).state_version,db=new Database(file);
  try{
   db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(partyFixtureJson(campaign,state),campaign);
   db.prepare("INSERT INTO reaction_windows(window_id,campaign_id,state_version,trigger_type,eligible_seats,status) VALUES(?,?,?,?,?,'open')").run(campaign+'/battle-1/'+id,campaign,version,'divine_smite',JSON.stringify([player]));
  }finally{db.close();}
  store.close();store=openStore(file);const resumed=store.table.project(campaign,player);assert.equal(resumed.window!.trigger,'divine_smite');assert.ok(resumed.window!.options.some(a=>a.id==='divine-smite:free'));
  const request={...create,type:'REACTION_DECISION',turn_id:randomUUID(),seat_token:token,seat_index:1,state_version:version,window_id:id,decision:'use',action_id:'divine-smite:free'} as Packet;
  assert.equal((await store.table.handle(request)).result,'ok');const paid=read(),c=paid.combat!;
  assert.equal(paid.actors[player].pilot!.sheet.resources['divine-smite-free'].remaining,0);assert.deepEqual(c.profiles[player].standardSlots,slots);assert.equal(c.state.ledger.bonusAction,'divine-smite');assert.equal(c.state.ledger.attacksRemaining,1);assert.equal(c.lastRoll?.face,10);assert.equal(c.window,undefined);
  const lost=500-c.state.actors['npc-guard'].hp;assert.ok(lost>=3+c.profiles[player].weapon.flat&&lost<=24+c.profiles[player].weapon.flat,'Real secure damage rolls stay within the exact3d8+flat range');
  store.close();store=openStore(file);assert.equal((await store.table.handle(request)).result,'duplicate');assert.deepEqual(read(),paid);
  const check=new Database(file,{readonly:true});try{assert.equal((check.prepare('SELECT status FROM reaction_windows WHERE window_id=?').get(campaign+'/battle-1/'+id) as {status:string}).status,'resolved');}finally{check.close();}
  writeFileSync(dir+'/receipt.json',JSON.stringify({status:'pass',boundary:'Actual repository and SQLite with secure resolution dice from a retained isolated mid-hit fixture; no real owner save, WebSocket transport or physical device acceptance.',reopenBeforeDecision:true,reopenReplayPreservesExactState:true,oneFreeUseSpent:true,slotUnspent:true,oneBonusAction:true,committedAttackFace:10,windowArchived:true},null,2));console.log(JSON.stringify({proof:'party-smite-repository-reopen',receipt:dir+'/receipt.json'}));
 }finally{store.close();}
});

for(const sneak of [false,true])for(const smite of [false,true])test(`combined hit retains independent voluntary Sneak=${sneak} and Smite=${smite} choices`,()=>{
 const f=fixture({classes:[{classId:'paladin',level:5},{classId:'rogue',level:5}],weapon:'shortsword'});place(f.c,'ally',5,5);strike(f);
 assert.equal(f.c.window?.trigger,'sneak_attack');partyCombatStep(f.c,f.actors,'hero',sneak?'sneak-attack':'decline',()=>{throw Error('No damage during hit benefit selection')});assert.equal(f.c.window?.trigger,'divine_smite');
 partyCombatStep(f.c,f.actors,'hero',smite?'divine-smite:free':'decline',low);assert.equal(damage(f.c),4+(sneak?3:0)+(smite?2:0));assert.equal(f.c.state.ledger.bonusAction,smite?'divine-smite':null);assert.equal(f.actors.hero.pilot!.sheet.resources['divine-smite-free'].remaining,smite?0:1);assert.equal(f.c.sneakAttackUsed?.hero,sneak?f.c.state.turn:undefined);
});
