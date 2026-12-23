import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,type RNG} from '../src/game.ts';
import {startSession} from '../src/session.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts';
import {matchCombatAction} from '../src/table-combat-intent.ts';
import {setPartyMovementEnvironment,partyMovementPlan,type PartyMovementEnvironment} from '../src/party-movement-environment.ts';
import {partySpellSave} from '../src/party-spell-effects.ts';

const low:RNG=lo=>lo,noRoll:RNG=()=>{throw new Error('No die required for clear ground movement');};
function setup(locale:'ru-RU'|'en-US'='en-US',facts?:PartyMovementEnvironment){
 const hero=startSession(createGame({heroName:'Walker',archetype:'VANGUARD',classId:'fighter',speciesId:'human',setting:'fantasy',tone:'heroic',worldPrompt:'City',lines:'',veils:'',locale,strictDnd2024:true},low));
 hero.pilot!.sheet.abilities.str=20;hero.pilot!.sheet.abilities.dex=30;hero.hero.stats.str=20;hero.hero.stats.dex=30;hero.hero.hp=hero.hero.maxHp=500;
 const actors={hero},c=beginPartyCombat(actors,low,{...(facts?{movementEnvironment:{hero:facts}}:{})});
 c.positions['npc-guard']=40;c.positions['npc-mage']=60;return {actors,c};
}
function choice(f:ReturnType<typeof setup>,statement:string){
 const v=partyCombatView(f.c,f.actors,'hero');
 return matchCombatAction(statement,v.actions,v.participants.map(p=>({id:p.id,name:p.name,side:p.side})),'hero',v.self.equipment);
}

for(const locale of ['ru-RU','en-US'] as const)test(`D13 ${locale} spoken running jump reaches actual route, charges30ft once and preserves Action/BA/Reaction/slots`,()=>{
 const f=setup(locale),slots=structuredClone(f.c.profiles.hero.standardSlots),utterance=locale==='ru-RU'?'Я прыгаю в длину на20 футов назад с разбега10 футов':'I long jump20 feet backward with a10 foot run up';
 const statement=utterance.replace(/(?<=\p{L})(?=\d)|(?<=\d)(?=\p{L})/gu,' '),selected=choice(f,statement);assert.equal(selected?.id,'jump:long:-20:10');
 partyCombatStep(f.c,f.actors,'hero',selected!.id,noRoll);
 assert.equal(f.c.positions.hero,-30);assert.equal(f.c.tacticalScene!.tokens.hero.x,-30);assert.equal(f.c.state.ledger.movementSpent,30);
 assert.equal(f.c.state.ledger.action,null);assert.equal(f.c.state.ledger.bonusAction,null);assert.equal(f.c.state.actors.hero.reactionAvailable,true);assert.deepEqual(f.c.profiles.hero.standardSlots,slots);
 assert.ok(f.c.state.events.some(e=>e.kind==='movement'&&(e.detail as {cost:number}).cost===30));
 assert.ok(!partyCombatView(f.c,f.actors,'hero').actions.some(a=>a.id.startsWith('jump:')));
});

test('D13 unknown direction, questions, negation, excessive distance and incompatible routes do not execute or spend',()=>{
 const f=setup();const snapshot=structuredClone(f);
 for(const text of ['Long jump10 feet','I long jump10 feet forward?','I do not long jump10 feet forward','If I long jump10 feet forward','I long jump50 feet forward','I long jump10 feet forward and attack','Long jump -10 feet backward'])assert.equal(choice(f,text.replace(/(?<=\p{L})(?=\d)/gu,' ')),undefined,text);
 assert.deepEqual(f,snapshot);
 assert.throws(()=>partyCombatStep(f.c,f.actors,'hero','jump:long:50:0',noRoll),/unavailable/);assert.deepEqual(f,snapshot);
 setPartyMovementEnvironment(f.c,'hero',{source:'Confirmed climbing surface',mode:'climb'});assert.ok(!partyCombatView(f.c,f.actors,'hero').actions.some(a=>a.id.startsWith('jump:')));
});

test('D13 vertical standing jump returns to known support; no persistent platform or fall is invented',()=>{
 const f=setup(),z=f.c.tacticalScene!.tokens.hero.z,selected=choice(f,'High jump 4 feet standing');assert.equal(selected?.id,'jump:high:4:0');
 partyCombatStep(f.c,f.actors,'hero',selected!.id,noRoll);assert.equal(f.c.positions.hero,0);assert.equal(f.c.tacticalScene!.tokens.hero.z,z);assert.equal(f.c.state.ledger.movementSpent,4);
});

test('D13 jumping out of reach preserves the actual Opportunity Attack before movement instead of teleporting',()=>{
 const f=setup();f.c.positions['npc-guard']=5;f.c.profiles['npc-guard'].weapon.bonus=-100;
 let d20s=0;partyCombatStep(f.c,f.actors,'hero','jump:long:-10:0',(lo,hi)=>{if(hi===20){d20s++;return 10;}return lo;});
 assert.equal(d20s,1);assert.equal(f.c.state.actors['npc-guard'].reactionAvailable,false);assert.equal(f.c.positions.hero,-10);assert.equal(f.c.state.ledger.movementSpent,10);
 const reaction=f.c.state.events.findIndex(e=>e.kind==='reaction'&&e.actorId==='npc-guard'),movement=f.c.state.events.findIndex(e=>e.kind==='movement'&&e.actorId==='hero');
 assert.ok(reaction>=0&&movement>reaction);
});

test('D13 actual difficult-terrain landing check can cause Prone after jump and JSON resume preserves spent movement',()=>{
 const f=setup('en-US',{source:'Authored rubble covering this route',mode:'walk',difficultTerrain:true});
 f.c.state.actors.hero.dexterity=1;f.actors.hero.pilot!.sheet.abilities.dex=1;f.actors.hero.hero.stats.dex=1;
 const selected=choice(f,'Long jump 5 feet backward standing');assert.equal(selected?.id,'jump:long:-5:0');
 partyCombatStep(f.c,f.actors,'hero',selected!.id,low);
 assert.equal(f.c.positions.hero,-5);assert.equal(f.c.state.ledger.movementSpent,5);assert.ok(f.c.state.actors.hero.conditions.includes('Prone'));assert.equal(f.c.lastRoll?.kind,'ability-check');assert.equal(f.c.lastRoll?.success,false);
 const restored=JSON.parse(JSON.stringify(f)) as typeof f;assert.equal(restored.c.state.ledger.movementSpent,5);assert.ok(restored.c.state.actors.hero.conditions.includes('Prone'));
});

test('D13 failed landing can use the existing optional Bardic Inspiration window after movement, with no duplicated movement on replay',()=>{
 let f=setup('en-US',{source:'Authored rubble',mode:'walk',difficultTerrain:true});
 f.actors.hero.pilot!.sheet.abilities.dex=8;f.c.state.actors.hero.dexterity=8;
 f.c.inspiration={hero:{sourceId:'npc-guard',sides:6,expiresAtMinute:f.c.startedAtMinute!+60}};
 partyCombatStep(f.c,f.actors,'hero','jump:long:-5:0',(lo,hi)=>hi===20?9:lo);
 assert.equal(f.c.window?.trigger,'bardic_inspiration');assert.equal(f.c.positions.hero,-5);assert.equal(f.c.state.ledger.movementSpent,5);
 f=JSON.parse(JSON.stringify(f));partyCombatStep(f.c,f.actors,'hero','bardic-inspiration',(_lo,hi)=>hi);
 assert.equal(f.c.window,undefined);assert.equal(f.c.lastRoll?.success,true);assert.equal(f.c.positions.hero,-5);assert.equal(f.c.state.ledger.movementSpent,5);assert.ok(!f.c.state.actors.hero.conditions.includes('Prone'));assert.equal(f.c.state.actors.hero.reactionAvailable,true);
});

for(const [mode,difficult,crawling,squeezing,expected]of [['climb',false,false,false,10],['swim',true,false,false,15],['walk',true,true,false,15],['walk',false,false,true,10]] as const)test(`D18 actual ${mode} movement terrain=${difficult} crawl=${crawling} squeeze=${squeezing} charges${expected}ft`,()=>{
 const f=setup('en-US',{source:'Explicit route facts',mode,difficultTerrain:difficult,squeezing});if(crawling)f.c.state.actors.hero.conditions.push('Prone');
 const verb=crawling?'Crawl':mode==='climb'?'Climb':mode==='swim'?'Swim':'Move';
 const selected=choice(f,`${verb}5 feet backward`.replace(/(?<=\p{L})(?=5)/gu,' '));assert.equal(selected?.id,'move:-5');
 partyCombatStep(f.c,f.actors,'hero',selected!.id,noRoll);assert.equal(f.c.positions.hero,-5);assert.equal(f.c.state.ledger.movementSpent,expected);
 assert.equal(f.c.state.ledger.action,null);assert.equal(f.c.state.ledger.bonusAction,null);assert.equal(f.c.state.actors.hero.reactionAvailable,true);
});

test('D18 special swim speed uses its actual speed budget; speech never authors a swimming environment',()=>{
 const plain=setup();assert.equal(choice(plain,'Swim 5 feet backward'),undefined);
 const f=setup('en-US',{source:'Authored water and60ft Swim Speed feature',mode:'swim',specialSpeedFeet:60});
 assert.equal(partyMovementPlan(f.c,'hero',5).cost,5);
 for(let n=0;n<8;n++)partyCombatStep(f.c,f.actors,'hero','move:-5',noRoll);
 assert.equal(f.c.positions.hero,-40);assert.equal(f.c.state.ledger.movementSpent,40);assert.equal(f.c.state.actors.hero.speed,30,'walk speed authority preserved');
 assert.equal(partyCombatView(f.c,f.actors,'hero').self.movementLeft,20);
});

test('D18 squeezing applies actual attack disadvantage, target advantage and DEX-save disadvantage without invented conditions',()=>{
 const f=setup('en-US',{source:'Known narrow passage',mode:'walk',squeezing:true});f.c.positions['npc-guard']=5;
 let twenties=0;partyCombatStep(f.c,f.actors,'hero','attack:npc-guard',(lo,hi)=>{if(hi===20){twenties++;return 10;}return lo;});assert.equal(twenties,2);
 assert.ok(!f.c.state.actors.hero.conditions.includes('Restrained'));
 let saves=0;partySpellSave(f.c,'hero','dex',10,(lo,hi)=>{if(hi===20)saves++;return lo;});assert.equal(saves,2);
 const target=setup();target.c.positions['npc-guard']=5;setPartyMovementEnvironment(target.c,'npc-guard',{source:'Guard in a known narrow passage',mode:'walk',squeezing:true});
 let attacks=0;partyCombatStep(target.c,target.actors,'hero','attack:npc-guard',(lo,hi)=>{if(hi===20){attacks++;return 10;}return lo;});assert.equal(attacks,2);
});
