import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCharacter, classToArchetype } from '../src/classes.ts';
import type { ClassId } from '../src/classes.ts';
import { createGame,act as gameAct } from '../src/game.ts';
import { initPilot, type PilotState } from '../src/progression.ts';
import { buildWorldRoster } from '../src/world-roster.ts';
import { classCombatActions, queueClassCombatAction, resolveClassCombatPending, ensureClassCombat, classMainActionAvailable, finishClassMainAction, classWeaponHitBonus, classHuntersMarkHitDamage, openClassSmiteWindow, classKnowsSpell, classSneakAttackDamage, classDeflectAttack, type ClassGame, type ClassActionHost } from '../src/class-actions.ts';
import type { Config } from '../src/contract.ts';
const low=(min:number)=>min,high=(_min:number,max:number)=>max;
function game(id:ClassId,level=1):ClassGame{
 const config:Config={locale:'en-US',setting:'fantasy',heroName:'Class',archetype:classToArchetype(id),classId:id,speciesId:'dwarf',backgroundId:'sage',tone:'heroic',worldPrompt:'A city of crystal',lines:'',veils:'',scope:'oneshot'};
 const g=initPilot(createGame({...config,worldRoster:buildWorldRoster(config,'class-action-world')},low)) as ClassGame;
 g.pilot!.sheet=buildCharacter({classId:id,level,origin:{speciesId:'dwarf',backgroundId:'sage'}});g.hero.level=level;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;
 g.enemy={name:{ru:'Цель',en:'Target'},hp:1000,maxHp:1000,ac:15,bonus:0,damage:1,phase:1,round:1,zone:0,intent:'strike',stunned:0,mark:0,resistance:0,legendary:0,partialControl:0,difficulty:'low',saveDC:10,cr:0,arena:false,controlPenalty:0,totalDPR:1,legendaryDamage:0};g.phase='combat';g.pilot!.combatSerial=1;
 return ['cleric','warlock','wizard','sorcerer'].includes(id)?gameAct(g,'class:equipment:stow-weapon',undefined,low) as ClassGame:g;
}
const host:ClassActionHost={damageEnemy:(g,n)=>{g.enemy!.hp-=n;return n;},heal:(g,n)=>{g.hero.hp=Math.min(g.hero.maxHp,g.hero.hp+n);},endTurn:g=>{g.enemy!.round++;g.bonusUsed=false;},battleWon:g=>g.enemy!.hp<=0,victory:g=>{g.phase='epilogue';},narrate:()=>{},targetSaveBonus:()=>7};
const ids=(g:ClassGame)=>classCombatActions(g).map(a=>a.id);
function resolve(g:ClassGame,rng=low){const p=g.pending!;g.pending=undefined;resolveClassCombatPending(g,p,rng,host);return p;}
test('each class receives only its selected spells and own class features, independent of role',()=>{
 for(const id of ['barbarian','bard','cleric','druid','fighter','monk','paladin','ranger','rogue','sorcerer','warlock','wizard'] as const){const g=game(id,3),available=ids(g);g.config.archetype='SUPPORT';assert.deepEqual(ids(g),available);assert.ok(available.every(a=>!a.includes('fighter:second-wind')||id==='fighter'));assert.ok(available.every(a=>!a.includes('barbarian:rage')||id==='barbarian'));assert.ok(available.every(a=>!a.includes('guiding-bolt')||id==='cleric'));}
 assert.ok(ids(game('bard')).includes('class:spell:bard:vicious-mockery'));assert.ok(!ids(game('bard')).some(a=>a.includes('sacred-flame')));
});
test('action generation is immutable and a forged class feature is rejected before mutation',()=>{
 const g=game('paladin');const original=structuredClone(g);classCombatActions(g);assert.deepEqual(g,original);assert.throws(()=>queueClassCombatAction(g,'class:barbarian:rage',low,host),/unavailable/);assert.deepEqual(g,original);
});
test('Second Wind uses Fighter level and its actual resource without costing the main action',()=>{
 const g=game('fighter',3);g.hero.hp=1;const resource=g.pilot!.sheet.resources['second-wind'].remaining;queueClassCombatAction(g,'class:fighter:second-wind',low,host);assert.equal(g.hero.hp,5);assert.equal(g.pilot!.sheet.resources['second-wind'].remaining,resource-1);assert.ok(g.bonusUsed);assert.ok(classMainActionAvailable(g));assert.equal(g.enemy!.round,1);
});
test('Vicious Mockery rolls target WIS saving throw using CHA DC and 2024 d6 scaling',()=>{
 const g=game('bard',5);const dc=g.pilot!.sheet.spellcasting[0].saveDC;queueClassCombatAction(g,'class:spell:bard:vicious-mockery',low,host);assert.equal(g.pending!.bonus,7);assert.equal(g.pending!.dc,dc);assert.equal(g.pending!.damage,2);resolve(g);assert.equal(g.enemy!.hp,998);assert.ok(g.enemy!.sapped);assert.equal(g.enemy!.round,2);
});
test('Healing Word uses caster CHA, 2d4 at base slot, Bonus Action and one slot per turn',()=>{
 const g=game('bard',1);g.hero.hp=1;const mod=Math.floor((g.pilot!.sheet.abilities.cha-10)/2);queueClassCombatAction(g,'class:spell:bard:healing-word',low,host);assert.equal(g.hero.hp,1+2+mod);assert.equal(g.pilot!.sheet.slots.standard[0],1);assert.ok(g.pilot!.sheet.slotUsedThisTurn);assert.ok(classMainActionAvailable(g));assert.ok(ids(g).includes('class:spell:bard:vicious-mockery'));assert.ok(!ids(g).includes('class:spell:bard:healing-word'));
});
test('Action Surge preserves an extra non-Magic action and can be used only once in the turn',()=>{
 const g=game('fighter',3);queueClassCombatAction(g,'class:fighter:action-surge',low,host);finishClassMainAction(g,low,host);assert.equal(g.enemy!.round,1);assert.ok(classMainActionAvailable(g));finishClassMainAction(g,low,host);assert.equal(g.enemy!.round,2);assert.ok(!ids(g).includes('class:fighter:action-surge'));
});
test('Hunters Mark contributes separately on a confirmed attack-roll hit, expends free class use, and never grants Rogue a summon',()=>{
 const g=game('ranger');queueClassCombatAction(g,'class:ranger:hunters-mark',low,host);assert.equal(g.pilot!.sheet.resources['hunters-mark-free'].remaining,1);assert.equal(g.enemy!.hp,1000);assert.equal(classHuntersMarkHitDamage(g,low,false),1);assert.equal(classHuntersMarkHitDamage(g,low,true),2);assert.equal(game('rogue').buffs.summon,0);
});
test('Divine Smite is available only in a committed hit window and doubles dice on a critical',()=>{
 const g=game('paladin',2);assert.ok(!ids(g).includes('class:paladin:divine-smite'));openClassSmiteWindow(g,true);assert.ok(ids(g).includes('class:paladin:divine-smite'));queueClassCombatAction(g,'class:paladin:divine-smite',low,host);assert.equal(g.enemy!.hp,996);assert.equal(g.pilot!.sheet.resources['divine-smite-free'].remaining,0);assert.ok(g.bonusUsed);
});
test('Eldritch Blast commits two independent L5 beams, no unselected Agonizing Blast grant',()=>{
 const g=game('warlock',5);queueClassCombatAction(g,'class:spell:warlock:eldritch-blast',high,host);assert.ok(g.pending!.secondAttack);resolve(g);assert.equal(g.enemy!.hp,960);assert.equal(g.pilot!.sheet.slots.pact.remaining,g.pilot!.sheet.slots.pact.max);
});
test('Produce Flame requires its Bonus Action conjuration and Fireball requires explicit sphere targets',()=>{
 const g=game('druid');assert.ok(!ids(g).includes('class:spell:druid:produce-flame'));queueClassCombatAction(g,'class:equipment:stow-weapon',low,host);queueClassCombatAction(g,'class:druid:produce-flame',low,host);assert.ok(ids(g).includes('class:spell:druid:produce-flame'));assert.ok(g.bonusUsed);
 const wizard=game('wizard',5),slots=structuredClone(wizard.pilot!.sheet.slots);
 assert.ok(!ids(wizard).some(id=>id.startsWith('class:aim:fireball:')));
 queueClassCombatAction(wizard,'class:spell:wizard:fireball',()=>{throw new Error('Aiming cannot roll')},host);
 assert.ok(ids(wizard).some(id=>id.startsWith('class:aim:fireball:')));
 assert.equal(wizard.pending,undefined);assert.deepEqual(wizard.pilot!.sheet.slots,slots);
});

test('Sneak Attack needs a qualifying confirmed hit, obeys advantage cancellation and is once per turn',()=>{
 const g=game('rogue',5),base={critical:false,finesseOrRanged:true,advantage:true,disadvantage:false,allyWithin5Ft:false};
 assert.equal(classSneakAttackDamage(g,low,{...base,disadvantage:true}),0);assert.equal(classSneakAttackDamage(g,low,base),3);assert.equal(classSneakAttackDamage(g,low,base),0);g.enemy!.round++;assert.equal(classSneakAttackDamage(g,low,{...base,critical:true}),6);
});
test('Deflect Attacks consumes only a Monk reaction and cannot deflect unsupported damage at L3',()=>{
 const g=game('monk',3);assert.deepEqual(classDeflectAttack(g,10,'fire',low),{damage:10,reduced:0});assert.equal(g.reactionUsed,false);const blocked=classDeflectAttack(g,10,'piercing',low);assert.equal(blocked.reduced,1+Math.floor((g.pilot!.sheet.abilities.dex-10)/2)+3);assert.ok(g.reactionUsed);assert.deepEqual(classDeflectAttack(g,10,'piercing',high),{damage:10,reduced:0});
});
test('Minor Illusion knowledge is class-source and actual spell-level checked',()=>{
 assert.equal(classKnowsSpell(game('wizard'),'wizard','minor-illusion'),true);assert.equal(classKnowsSpell(game('fighter'),'wizard','minor-illusion'),false);assert.equal(classKnowsSpell(game('wizard'),'wizard','fireball'),false);
 const g=game('wizard');ensureClassCombat(g).loadout.wizard=[];assert.equal(classKnowsSpell(g,'wizard','minor-illusion'),false);
});
test('Divine Spark spends Channel Divinity, uses actual CON save and no spell slot',()=>{
 const g=game('cleric',2),slots=[...g.pilot!.sheet.slots.standard];queueClassCombatAction(g,'class:cleric:divine-spark:radiant',low,host);assert.equal(g.pending!.bonus,7);assert.equal(g.pending!.damage,1+Math.floor((g.pilot!.sheet.abilities.wis-10)/2));assert.equal(g.pilot!.sheet.resources['cleric-channel-divinity'].remaining,1);assert.deepEqual(g.pilot!.sheet.slots.standard,slots);resolve(g);
});
test('distraction benefits only the first admitted attack roll and survives a saving throw spell',()=>{
 const g=game('warlock',5),actor={distracted:true};Object.assign(g.enemy!,{actor});let d20=0;
 const rolls=(min:number,max:number)=>max===20?[4,17,8][d20++]??min:min;
 queueClassCombatAction(g,'class:spell:warlock:eldritch-blast',rolls,host);assert.deepEqual(g.pending!.rawFaces,[4,17]);assert.equal(g.pending!.face,17);assert.equal(g.pending!.secondAttack!.face,8);assert.equal(actor.distracted,false);
 const bard=game('bard'),saveActor={distracted:true};Object.assign(bard.enemy!,{actor:saveActor});queueClassCombatAction(bard,'class:spell:bard:vicious-mockery',low,host);assert.deepEqual(bard.pending!.rawFaces,[1]);assert.equal(saveActor.distracted,true);
});
test('a missed class spell or unarmed strike has no on-hit effect and Smite window excludes unrelated actions',()=>{
 const g=game('warlock',5);queueClassCombatAction(g,'class:spell:warlock:eldritch-blast',low,host);resolve(g);assert.equal(g.enemy!.hp,1000);
 const monk=game('monk',2);queueClassCombatAction(monk,'class:monk:flurry-of-blows',low,host);resolve(monk);assert.equal(monk.enemy!.hp,1000);assert.equal(monk.pilot!.sheet.resources.focus.remaining,1);assert.equal(monk.enemy!.round,1);
 const paladin=game('paladin',2);openClassSmiteWindow(paladin,false);assert.deepEqual(ids(paladin).sort(),['class:end-turn','class:paladin:divine-smite'].sort());assert.throws(()=>queueClassCombatAction(paladin,'class:spell:paladin:cure-wounds',low,host),/unavailable/);
});
