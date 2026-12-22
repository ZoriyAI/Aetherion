import test from 'node:test';
import assert from 'node:assert/strict';
import { CLASS_CATALOG, BACKGROUNDS, CONDITION_CATALOG, ORIGIN_FEATS, buildCharacter, classToArchetype, chooseSubclass, addClassLevel, chooseAbilityScoreImprovement, spellSlotsFor, spendCharacterSlot, beginCharacterTurn, restCharacter, spendClassResource, activateClassFeature, composeMetaClass, validateMetaClass, classBudget, conditionEffects } from '../src/classes.ts';
import type { ClassId, AbilityScores } from '../src/classes.ts';
const versatile:AbilityScores={str:13,dex:13,con:13,int:13,wis:13,cha:13};

test('all twelve bilingual chassis, ten origin feats and fifteen canonical conditions',()=>{
 assert.equal(CLASS_CATALOG.length,12);assert.equal(new Set(CLASS_CATALOG.map(c=>c.id)).size,12);
 assert.deepEqual(ORIGIN_FEATS.map(f=>f.id).sort(),['alert','crafter','healer','lucky','magic-initiate','musician','savage-attacker','skilled','tavern-brawler','tough']);assert.equal(CONDITION_CATALOG.length,15);
 for(const c of CLASS_CATALOG){assert.ok(c.name.ru&&c.name.en);assert.equal(c.subclassLevel,3);assert.equal(c.subclasses.length,4);assert.ok(c.features.length>2);assert.ok(classToArchetype(c.id));}
});
test('every class has legal standard-array defaults, serializes and derives levels 1 through 20',()=>{
 for(const c of CLASS_CATALOG)for(let level=1;level<=20;level++){
  const state=buildCharacter({classId:c.id,level});
  assert.deepEqual(Object.values(state.baseAbilities).sort((a,b)=>a-b),[8,10,12,13,14,15]);
  assert.equal(state.level,level);assert.equal(state.totalLevel,level);assert.equal(state.proficiencyBonus,2+Math.floor((level-1)/4));
  assert.ok(state.maxHp>=level);assert.deepEqual(JSON.parse(JSON.stringify(state)),state);
  assert.deepEqual(state.pendingSubclass,level>=3?[c.id]:[]);
 }
});
test('subclass is based on class level three, never total character level',()=>{
 for(const c of CLASS_CATALOG){
  const id=c.subclasses[0].id;
  assert.throws(()=>buildCharacter({classId:c.id,level:2,subclassId:id}),/Subclass/);
  const state=chooseSubclass(buildCharacter({classId:c.id,level:3}),c.id,id);
  assert.equal(state.classes[0].subclassId,id);assert.deepEqual(state.pendingSubclass,[]);
  assert.throws(()=>chooseSubclass(state,c.id,id),/already chosen/);
 }
 const multi=buildCharacter({classId:'fighter',abilities:versatile,classes:[{classId:'fighter',level:3,subclassId:'champion'},{classId:'wizard',level:1}]});
 assert.throws(()=>chooseSubclass(multi,'wizard','evoker'),/class level 3/);
 assert.throws(()=>buildCharacter({classId:'wizard',level:3,subclassId:'champion'}),/Subclass/);
});
test('background grants exactly +2/+1 or +1/+1/+1; species does not grant ability scores',()=>{
 const input={classId:'wizard' as const,origin:{backgroundId:'sage',bonuses:{con:1,int:1,wis:1}}};
 const a=buildCharacter({...input,origin:{...input.origin,speciesId:'human'}}),b=buildCharacter({...input,origin:{...input.origin,speciesId:'elf'}});
 assert.deepEqual(a.abilities,b.abilities);assert.equal(a.abilities.int,a.baseAbilities.int+1);assert.equal(a.origin.featId,'magic-initiate');
 assert.throws(()=>buildCharacter({classId:'wizard',origin:{backgroundId:'sage',bonuses:{int:3}}}),/Background boosts/);
 assert.throws(()=>buildCharacter({classId:'wizard',origin:{backgroundId:'sage',bonuses:{int:2,cha:1}}}),/Background boosts/);
 assert.throws(()=>buildCharacter({classId:'wizard',origin:{backgroundId:'unknown'}}),/background/);
 assert.throws(()=>buildCharacter({classId:'wizard',origin:{speciesId:'unknown'}}),/species/);
});
test('origin feats have actual HP, initiative, luck and slotless-spell resources',()=>{
 const tough=buildCharacter({classId:'fighter',level:5}),alert=buildCharacter({classId:'fighter',level:5,origin:{backgroundId:'guard',bonuses:{str:2,wis:1}}});
 assert.equal(tough.maxHp-alert.maxHp,10);assert.equal(alert.mechanics.initiativeBonus,1+alert.proficiencyBonus);
 const lucky=buildCharacter({classId:'rogue',level:9});assert.equal(lucky.resources.luck.max,4);
 const mage=buildCharacter({classId:'wizard'});assert.equal(mage.origin.magicInitiate?.cantrips.length,2);assert.equal(mage.resources['magic-initiate-free'].max,1);
 const free=spendClassResource(mage,'magic-initiate-free');assert.equal(free.slotUsedThisTurn,false);assert.equal(spendCharacterSlot(free,1).slots.standard[0],1);
});
test('2024 combines half-levels before rounding up, preserving single-class L1 spells',()=>{
 assert.deepEqual(spellSlotsFor([{classId:'wizard',level:5}]).standard,[4,3,2,0,0,0,0,0,0]);
 for(const id of ['paladin','ranger'] as const){assert.equal(buildCharacter({classId:id}).slots.standard[0],2);assert.deepEqual(spellSlotsFor([{classId:id,level:5}]).standard,[4,2,0,0,0,0,0,0,0]);}
 const multi=spellSlotsFor([{classId:'ranger',level:3},{classId:'wizard',level:2}]);assert.equal(multi.casterLevel,4);assert.deepEqual(multi.standard,[4,3,0,0,0,0,0,0,0]);
 assert.equal(spellSlotsFor([{classId:'paladin',level:1},{classId:'ranger',level:1}]).casterLevel,1);
});
test('pact magic keeps a separate same-level short-rest pool and does not add caster levels',()=>{
 const state=buildCharacter({classId:'wizard',abilities:versatile,classes:[{classId:'wizard',level:3},{classId:'warlock',level:5}]});
 assert.equal(state.slots.casterLevel,3);assert.deepEqual(state.slots.pact,{level:3,remaining:2,max:2});
 const spent=spendCharacterSlot(state,3,'pact');assert.equal(spent.slots.pact.remaining,1);assert.equal(spent.slots.standard[0],4);
 assert.throws(()=>spendCharacterSlot(spent,1),/Cannot spend/);
 const short=restCharacter(spendCharacterSlot(beginCharacterTurn(spent),1),'short');assert.equal(short.slots.pact.remaining,2);assert.equal(short.slots.standard[0],3);
 assert.equal(restCharacter(short,'long').slots.standard[0],4);
 assert.deepEqual(spellSlotsFor([{classId:'warlock',level:17}]).pact,{level:5,remaining:4,max:4});
});
test('third-caster subclasses unlock only at level three and preserve their own slot progression',()=>{
 assert.equal(spellSlotsFor([{classId:'fighter',level:2}]).standard[0],0);
 assert.deepEqual(spellSlotsFor([{classId:'fighter',level:4,subclassId:'eldritch-knight'}]).standard,[3,0,0,0,0,0,0,0,0]);
 assert.deepEqual(spellSlotsFor([{classId:'rogue',level:7,subclassId:'arcane-trickster'}]).standard,[4,2,0,0,0,0,0,0,0]);
 assert.equal(buildCharacter({classId:'fighter',level:3,subclassId:'eldritch-knight'}).spellcasting[0].ability,'int');
});
test('multiclass checks outgoing and incoming prerequisites, supports fighter STR or DEX',()=>{
 assert.throws(()=>addClassLevel(buildCharacter({classId:'wizard'}),'paladin'),/primary ability 13/);
 const lowWizard={...versatile,int:12};assert.throws(()=>buildCharacter({classId:'wizard',abilities:lowWizard,origin:{backgroundId:'wayfarer'},classes:[{classId:'wizard',level:2},{classId:'fighter',level:1}]}),/primary ability 13/);
 const dexFighter={...versatile,str:8,dex:14};assert.equal(buildCharacter({classId:'fighter',abilities:dexFighter,origin:{backgroundId:'wayfarer'},classes:[{classId:'fighter',level:1},{classId:'rogue',level:1}]}).totalLevel,2);
 for(const id of ['monk','ranger','paladin'] as ClassId[]){const def=CLASS_CATALOG.find(c=>c.id===id)!;const a={...versatile,[def.primaryAbilities[1]]:10};assert.throws(()=>buildCharacter({classId:id,abilities:a,origin:{backgroundId:'sage',bonuses:{int:2,con:1}},classes:[{classId:id,level:1},{classId:'fighter',level:1}]}),/primary ability 13/);}
 const improved=chooseAbilityScoreImprovement(buildCharacter({classId:'wizard',level:4,abilities:{...versatile,str:11},origin:{backgroundId:'wayfarer'}}),'wizard',4,{str:2});
 assert.equal(addClassLevel(improved,'paladin').totalLevel,5);
});
test('class-level features and Extra Attack never stack from total multiclass level',()=>{
 const split=buildCharacter({classId:'fighter',abilities:versatile,classes:[{classId:'fighter',level:3},{classId:'paladin',level:2}]});assert.equal(split.mechanics.attacksPerAction,1);
 const doubled=buildCharacter({classId:'fighter',abilities:versatile,classes:[{classId:'fighter',level:5},{classId:'paladin',level:5}]});assert.equal(doubled.mechanics.attacksPerAction,2);
 assert.equal(buildCharacter({classId:'fighter',level:11}).mechanics.attacksPerAction,3);assert.equal(buildCharacter({classId:'fighter',level:20}).mechanics.attacksPerAction,4);
 assert.equal(buildCharacter({classId:'paladin',level:5}).mechanics.auraProtectionBonus,0);assert.ok(buildCharacter({classId:'paladin',level:6}).mechanics.auraProtectionBonus>=1);
 assert.equal(buildCharacter({classId:'rogue',level:5}).mechanics.sneakAttackDice,3);assert.equal(buildCharacter({classId:'monk',level:5}).resources.focus.max,5);
});
test('multiclass HP uses only one maximum starting hit die and preserves first-class saving throws',()=>{
 const s=buildCharacter({classId:'fighter',abilities:versatile,origin:{backgroundId:'guard',bonuses:{str:2,wis:1}},classes:[{classId:'fighter',level:1},{classId:'wizard',level:1}]});
 assert.equal(s.maxHp,16);assert.deepEqual(s.hitDice,{d10:1,d6:1});assert.deepEqual(s.savingThrows,['str','con']);
});
test('unarmored defenses are alternatives, and multiclassing never gives a second formula',()=>{
 const s=buildCharacter({classId:'barbarian',abilities:versatile,classes:[{classId:'barbarian',level:1},{classId:'monk',level:1}]});
 assert.deepEqual(s.armorClassOptions.map(a=>a.id),['unarmored','barbarian-unarmored-defense']);
 assert.equal(buildCharacter({classId:'monk'}).armorClassOptions[1].allowsShield,false);
});
test('leveling preserves spent resources/slots and does not silently select a subclass or ASI',()=>{
 const spent=spendCharacterSlot(buildCharacter({classId:'wizard',level:2}),1),third=addClassLevel(spent,'wizard');
 assert.equal(third.slots.standard[0],3);assert.deepEqual(third.pendingSubclass,['wizard']);assert.equal(third.slotUsedThisTurn,true);
 const fourth=addClassLevel(chooseSubclass(third,'wizard','evoker'),'wizard');assert.equal(fourth.pendingFeats.length,1);assert.equal(fourth.abilities.int,third.abilities.int);
 const improved=chooseAbilityScoreImprovement(fourth,'wizard',4,{int:2});assert.equal(improved.abilities.int,fourth.abilities.int+2);assert.equal(improved.pendingFeats.length,0);assert.equal(improved.slots.standard[0],3);
 assert.throws(()=>chooseAbilityScoreImprovement(improved,'wizard',4,{int:2}),/duplicate/);
 assert.equal(buildCharacter({classId:'fighter',level:6}).pendingFeats.length,2);assert.equal(buildCharacter({classId:'rogue',level:10}).pendingFeats.length,3);
});
test('short-rest recovery differs by resource and long rest removes one exhaustion level',()=>{
 let s=buildCharacter({classId:'fighter',level:2});s=spendClassResource(spendClassResource(s,'second-wind'),'second-wind');s=spendClassResource(s,'action-surge');s.exhaustion=3;
 const short=restCharacter(s,'short');assert.equal(short.resources['second-wind'].remaining,1);assert.equal(short.resources['action-surge'].remaining,1);assert.equal(short.exhaustion,3);
 const long=restCharacter(short,'long');assert.equal(long.resources['second-wind'].remaining,2);assert.equal(long.exhaustion,2);
});
test('one slot per turn, unavailable slots, rage and incapacitation all fail without mutating input',()=>{
 const mage=buildCharacter({classId:'wizard'}),before=JSON.stringify(mage),first=spendCharacterSlot(mage,1);
 assert.equal(JSON.stringify(mage),before);assert.throws(()=>spendCharacterSlot(first,1),/Cannot spend/);assert.throws(()=>spendCharacterSlot(mage,2),/No spell slot/);assert.throws(()=>spendCharacterSlot(mage,0),/Slot level/);
 mage.conditions=['Paralyzed'];assert.throws(()=>spendCharacterSlot(mage,1),/Cannot spend/);
 const rage=activateClassFeature(buildCharacter({classId:'barbarian',abilities:versatile,classes:[{classId:'barbarian',level:1},{classId:'wizard',level:1}]}),'rage');assert.throws(()=>spendCharacterSlot(rage,1),/Cannot spend/);
});
test('meta-class preserves every reference budget component and survives JSON round-trip',()=>{
 const meta=composeMetaClass('wizard','evoker','cyberware',{ru:'Крио-техномант',en:'Cryo-Technomancer'});assert.equal(validateMetaClass(meta),true);
 const s=buildCharacter({classId:'wizard',level:3,subclassId:'evoker',metaClass:meta});assert.deepEqual(s.metaClass,meta);assert.equal(s.maxHp,buildCharacter({classId:'wizard',level:3}).maxHp);
 for(const key of Object.keys(meta.budget) as (keyof typeof meta.budget)[])assert.throws(()=>validateMetaClass({...meta,budget:{...meta.budget,[key]:meta.budget[key]+1}}),/reference chassis/);
 assert.deepEqual(meta.budget,classBudget('wizard'));assert.throws(()=>buildCharacter({classId:'fighter',metaClass:meta}),/base/);
 assert.throws(()=>buildCharacter({classId:'wizard',level:3,subclassId:'illusionist',metaClass:meta}),/shard/);
});
test('conditions use the existing single deterministic rules authority',()=>{
 assert.equal(conditionEffects(['Unconscious']).canAct,false);assert.equal(conditionEffects(['Restrained']).dexteritySaveDisadvantage,true);
 assert.equal(conditionEffects([],5).speedPenaltyFeet,25);assert.equal(conditionEffects([],6).dead,true);
});
test('malformed levels, duplicates, spell identities and excessive total levels fail closed',()=>{
 assert.throws(()=>buildCharacter({classId:'wizard',level:0}),/Class level/);assert.throws(()=>buildCharacter({classId:'wizard',level:21}),/Class level/);
 assert.throws(()=>spellSlotsFor([{classId:'wizard',level:1},{classId:'wizard',level:1}]),/Duplicate/);
 assert.throws(()=>spellSlotsFor([{classId:'wizard',level:20},{classId:'fighter',level:1}]),/Total level/);
 assert.throws(()=>buildCharacter({classId:'wizard',origin:{magicInitiate:{list:'wizard',ability:'int',cantrips:['light','light'],spell:'shield'}}}),/two distinct/);
 assert.throws(()=>spendClassResource(buildCharacter({classId:'wizard'}),'__proto__'),/unavailable/);
 assert.throws(()=>spendClassResource(buildCharacter({classId:'wizard'}),'toString'),/unavailable/);
 for(const b of BACKGROUNDS)assert.ok(ORIGIN_FEATS.some(f=>f.id===b.featId));
});
