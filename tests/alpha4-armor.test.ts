import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCharacter,addClassLevel,chooseAbilityScoreImprovement} from '../src/classes.ts';
import {characterArmorClass,characterEquipment,equipCharacter,startingEquipment} from '../src/character-equipment.ts';
import {createGame} from '../src/game.ts';
import {initPilot,advancePilot,pilotView} from '../src/progression.ts';
import type {PilotState} from '../src/progression.ts';
import type {Config} from '../src/contract.ts';
import type {Game} from '../src/game.ts';
const config:Config={locale:'en-US',setting:'fantasy',heroName:'Armor proof',classId:'bard',archetype:'SUPPORT',strictDnd2024:true,tone:'heroic',worldPrompt:'',lines:'',veils:'',scope:'oneshot'};
const sheet=(g:Game)=>(g as Game&{pilot:PilotState}).pilot.sheet;

test('strict bard projects actual leather and survives snapshot reload without archetype AC',()=>{
 const g=initPilot(createGame(config,min=>min));
 assert.equal(g.hero.ac,13);assert.equal(sheet(g).equipment?.armor,'leather');
 assert.equal(pilotView(g).hero.ac,13);
 const saved=JSON.parse(JSON.stringify(g));saved.hero.ac=99;
 const loaded=initPilot(saved);assert.equal(loaded.hero.ac,13);assert.deepEqual(sheet(loaded).equipment,sheet(g).equipment);
});

test('training alone supplies no armor or shield and worn armor is not compared with unarmored AC',()=>{
 const fighter=buildCharacter({classId:'fighter'});
 assert.equal(characterArmorClass(fighter),16);assert.equal(fighter.equipment?.shield,false);
 const bare=equipCharacter(fighter,{armor:null,shield:false,weapon:'greatsword',hands:2});
 assert.equal(characterArmorClass(bare),10+Math.floor((bare.abilities.dex-10)/2));
 const monk=buildCharacter({classId:'monk'});
 const armored=equipCharacter(monk,{armor:'leather',shield:false,weapon:'spear',hands:2});
 assert.equal(characterArmorClass(armored),11+Math.floor((monk.abilities.dex-10)/2));
 assert.ok(characterArmorClass(monk)>characterArmorClass(armored));
});

test('monk shield removes Wisdom defense; barbarian trained shield preserves Constitution defense',()=>{
 const monk=buildCharacter({classId:'monk'}),barb=buildCharacter({classId:'barbarian'});
 const m=equipCharacter(monk,{armor:null,shield:true,weapon:'dagger',hands:1});
 assert.equal(characterArmorClass(m),10+Math.floor((m.abilities.dex-10)/2));
 const b=equipCharacter(barb,{armor:null,shield:true,weapon:'longsword',hands:1});
 assert.equal(characterArmorClass(b),characterArmorClass(barb)+2);
});

test('two-handed weapons and versatile two-hand grips reject a wielded shield',()=>{
 for(const weapon of ['greataxe','greatsword','longbow','quarterstaff'] as const){
  assert.throws(()=>buildCharacter({classId:'fighter',equipment:{armor:'chain-mail',shield:true,weapon,hands:2}}),/hands/);
 }
 assert.throws(()=>buildCharacter({classId:'fighter',equipment:{armor:'chain-mail',shield:true,weapon:'greatsword',hands:1}}),/hands/);
 const paladin=buildCharacter({classId:'paladin'});assert.equal(characterArmorClass(paladin),18);
});

test('medium armor caps positive Dexterity but preserves negative Dexterity; heavy armor ignores Dexterity',()=>{
 const stats={str:15,dex:18,con:13,int:12,wis:10,cha:8};
 const fighter=buildCharacter({classId:'fighter',abilities:stats});
 assert.equal(characterArmorClass(equipCharacter(fighter,{armor:'scale-mail',shield:false,weapon:'greatsword',hands:2})),16);
 assert.equal(characterArmorClass(equipCharacter(fighter,{armor:'plate',shield:false,weapon:'greatsword',hands:2})),18);
 const low=buildCharacter({classId:'fighter',abilities:{...stats,dex:6}});
 assert.equal(characterArmorClass(equipCharacter(low,{armor:'scale-mail',shield:false,weapon:'greatsword',hands:2})),12);
});

test('level, ASI and multiclass rebuild preserve chosen equipment without awarding new class armor',()=>{
 const fighter=buildCharacter({classId:'fighter',level:4,abilities:{str:15,dex:14,con:13,int:12,wis:10,cha:8},equipment:{armor:'leather',shield:false,weapon:'dagger',hands:1}});
 const next=chooseAbilityScoreImprovement(fighter,'fighter',4,{dex:2});
 assert.deepEqual(next.equipment,fighter.equipment);assert.equal(characterArmorClass(next),characterArmorClass(fighter)+1);
 assert.deepEqual(addClassLevel(next,'rogue').equipment,next.equipment);
});

test('legacy missing equipment stays unarmored across reload and rebuild without fabricated items',()=>{
 const g=initPilot(createGame({...config,classId:'fighter',archetype:'STRIKER'},min=>min));
 delete sheet(g).equipment;
 const loaded=initPilot(JSON.parse(JSON.stringify(g)));
 assert.equal(loaded.hero.ac,10+Math.floor((sheet(loaded).abilities.dex-10)/2));
 const leveled=addClassLevel(sheet(loaded),'fighter');
 assert.deepEqual(characterEquipment(leveled),{armor:null,shield:false,weapon:null,hands:1});
});

test('normal strict action resyncs AC from saved loadout and never restores inferred armor',()=>{
 const g=initPilot(createGame(config,min=>min));
 sheet(g).equipment={armor:null,shield:false,weapon:'dagger',hands:1};
 const next=advancePilot(g,'search',undefined,min=>min);
 assert.equal(next.hero.ac,12);assert.equal(sheet(next).equipment?.armor,null);
 assert.equal(startingEquipment('ranger').shield,false);
});

test('starting material focus is a persisted package item, preserved without multiclass or reload gifts',()=>{
 const wizard=buildCharacter({classId:'wizard',abilities:{str:13,dex:14,con:10,int:15,wis:13,cha:8}});
 assert.deepEqual(wizard.equipment?.material,{kind:'arcane-focus',form:'quarterstaff',access:'held',valueGp:5});
 assert.deepEqual(addClassLevel(wizard,'cleric').equipment,wizard.equipment);
 const bare={...wizard,equipment:{armor:null,shield:false,weapon:null,hands:1} as const};
 assert.equal(addClassLevel(bare,'wizard').equipment?.material,undefined);
 const g=initPilot(createGame({...config,classId:'wizard',archetype:'CASTER'},min=>min));
 delete sheet(g).equipment!.material;
 assert.equal(sheet(initPilot(JSON.parse(JSON.stringify(g)))).equipment?.material,undefined);
});

test('held foci occupy a hand, staff foci share the quarterstaff, and purchased pouches remain explicit',()=>{
 const druid=buildCharacter({classId:'druid'});assert.doesNotThrow(()=>characterArmorClass(druid));
 assert.equal(druid.equipment?.material?.kind,'druidic-focus');
 const fighter=buildCharacter({classId:'fighter'});
 assert.throws(()=>equipCharacter(fighter,{...fighter.equipment!,material:{kind:'arcane-focus',form:'crystal',access:'held',valueGp:10}}),/hand/);
 assert.throws(()=>equipCharacter(fighter,{...fighter.equipment!,material:{kind:'holy-symbol',form:'amulet',access:'worn',valueGp:4}}),/material/);
 assert.doesNotThrow(()=>equipCharacter(fighter,{...fighter.equipment!,material:{kind:'component-pouch',form:'pouch',access:'worn',valueGp:25}}));
 assert.equal(startingEquipment('ranger').material?.access,'carried');
 assert.equal(startingEquipment('paladin').material?.access,'worn');
});

test('2024 secondary armor training grants only listed training and never starting equipment',()=>{
 const scores={str:14,dex:14,con:14,int:14,wis:14,cha:14};
 const wizard=buildCharacter({classId:'wizard',abilities:scores});
 for(const [classId,expected] of [
  ['barbarian',['shield']],['bard',['light']],['cleric',['light','medium','shield']],
  ['druid',['light','shield']],['fighter',['light','medium','shield']],['monk',[]],
  ['paladin',['light','medium','shield']],['ranger',['light','medium','shield']],
  ['rogue',['light']],['sorcerer',[]],['warlock',['light']],
 ] as const){
  const next=addClassLevel(wizard,classId);assert.deepEqual(next.armorProficiencies,expected,classId);
  assert.deepEqual(next.equipment,wizard.equipment,classId);
 }
});

test('a pending game reaction exposes no progression actions and rejects direct pilot bypass',()=>{
 const g=initPilot(createGame(config,min=>min));
 Object.assign(g,{deflectWindow:{}});
 assert.ok(!pilotView(g).actions.some(a=>a.id.startsWith('pilot:')));
 assert.throws(()=>advancePilot(g,'pilot:plan:rogue'),/unavailable/);
});
