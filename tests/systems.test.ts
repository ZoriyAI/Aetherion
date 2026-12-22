import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWorldPhysicsProfile} from '../src/world-physics.ts';
import {SKILLS,createSkillSheet,skillCheck,groupCheck,OBJECT_MATERIAL_AC,OBJECT_VERBS,createWorldObject,damageWorldObject,interactWorldObject,resolveDamage,concentrationSaveDC,concentrationAfterDamage,resolveUnarmedControl,lightingEffects,environmentEffects,underwaterAttack,fallingIntoWater,armorEffects,CONSUMABLES,useConsumable,alchemistsFireStartOfTurn,MAGIC_ITEM_CATEGORIES,magicItemTemplate,partyScaling,partyAttackDamage} from '../src/systems.ts';
const physics=createWorldPhysicsProfile();
const sheet=createSkillSheet({abilities:{str:16,dex:14,con:12,int:10,wis:18,cha:8},proficiencyBonus:2,proficientSkills:['athletics','investigation'],expertiseSkills:['perception']});
const chest=()=>createWorldObject({id:'chest',name:'Сундук',material:'wood',size:'medium',locked:true,damageThreshold:5,physicsTag:'flammable'});
test('all 18 RU/EN skills map to their ability and proficiency/expertise',()=>{
 assert.equal(SKILLS.length,18);assert.equal(new Set(SKILLS.map(s=>s.id)).size,18);assert.ok(SKILLS.every(s=>s.name.ru&&s.name.en));assert.equal(sheet.athletics.modifier,5);assert.equal(sheet.perception.modifier,8);assert.equal(sheet.perception.passive,18);assert.equal(sheet.deception.modifier,-1);assert.equal(sheet.perception.expertise,true);
});
test('tool synergy/help confer advantage, cancellation, no automatic natural-20 success',()=>{
 assert.equal(skillCheck({skill:sheet.investigation,toolApplicable:true,toolProficient:true,faces:[3,15],dc:17}).success,true);
 assert.equal(skillCheck({skill:sheet.arcana,toolApplicable:true,toolProficient:true,faces:[10],dc:11}).mode,'normal');
 assert.equal(skillCheck({skill:sheet.arcana,helperProficient:true,disadvantage:true,faces:[12],dc:10}).mode,'normal');
 assert.equal(skillCheck({skill:sheet.arcana,faces:[20],dc:25}).success,false);
 assert.throws(()=>skillCheck({skill:sheet.arcana,helperProficient:true,faces:[12],dc:10}),/Expected 2/);
});
test('group checks require half rounded up in groups of two through four',()=>{assert.equal(groupCheck([10,1],10).success,true);assert.equal(groupCheck([10,1,1],10).success,false);assert.equal(groupCheck([10,10,1,1],10).success,true);assert.throws(()=>groupCheck([],10));});
test('material ACs, preserved identity and mandatory object immunities',()=>{
 for(const [material,ac] of Object.entries(OBJECT_MATERIAL_AC)){const obj=createWorldObject({id:material,name:material,material:material as keyof typeof OBJECT_MATERIAL_AC,size:'tiny',immunities:[]});assert.equal(obj.ac,ac);assert.deepEqual(obj.immunities,['poison','psychic']);assert.equal(obj.maxHp,obj.hp);}
 assert.throws(()=>createWorldObject({...chest(),hp:-1}));
});
test('object threshold uses raw damage, ignores low and immune damage, and clamps destruction',()=>{
 const obj=chest();assert.equal(damageWorldObject(obj,4,'slashing').damage,0);assert.equal(damageWorldObject(obj,5,'slashing').damage,5);assert.equal(damageWorldObject(obj,40,'psychic').damage,0);assert.equal(damageWorldObject(obj,80,'slashing').object.hp,0);assert.equal(obj.hp,obj.maxHp);
 const vulnerable={...obj,vulnerabilities:['fire' as const]};assert.equal(damageWorldObject(vulnerable,3,'fire').damage,0);assert.equal(damageWorldObject(vulnerable,5,'fire').damage,10);
});
test('every world object verb has an explicit transition, gated checks and repeat-loot guard',()=>{
 const obj=chest();assert.equal(OBJECT_VERBS.length,9);assert.equal(interactWorldObject(obj,{verb:'break',damage:10,damageType:'slashing'}).object.hp,obj.hp-10);
 assert.equal(interactWorldObject(obj,{verb:'climb',dc:12,checkTotal:12}).success,true);assert.equal(interactWorldObject(obj,{verb:'hack',dc:15,checkTotal:14}).success,false);
 assert.equal(interactWorldObject({...obj,coverProvided:'half'},{verb:'cover'}).cover.armorClassBonus,2);
 assert.equal(interactWorldObject(obj,{verb:'ignite'}).object.burning,true);assert.equal(interactWorldObject({...obj,burning:true},{verb:'freeze'}).object.burning,false);
 const unlocked=interactWorldObject(obj,{verb:'pick_lock',dc:12,checkTotal:12}).object;assert.equal(unlocked.locked,false);assert.equal(interactWorldObject(obj,{verb:'loot'}).success,false);const looted=interactWorldObject(unlocked,{verb:'loot'});assert.equal(looted.success,true);assert.equal(interactWorldObject(looted.object,{verb:'loot'}).success,false);
 assert.equal(interactWorldObject(obj,{verb:'push',distanceFeet:5},createWorldPhysicsProfile({gravityG:0})).distanceFeet,10);
 assert.throws(()=>interactWorldObject(obj,{verb:'pick_lock'}),/requires scene DC/);assert.throws(()=>interactWorldObject(obj,{verb:'push'}),/requires world physics/);
 assert.equal(obj.locked,true);assert.equal(obj.looted,undefined);
});
test('damage order is immunity, flat, resistance, vulnerability rounding without stacking',()=>{
 assert.equal(resolveDamage({amount:15,type:'fire',flatModifier:2,resistances:['fire','fire'],vulnerabilities:['fire']}).damage,16);
 assert.equal(resolveDamage({amount:15,type:'fire',flatModifier:9,immunities:['fire'],vulnerabilities:['fire']}).damage,0);
 assert.equal(resolveDamage({amount:2,type:'fire',flatModifier:-5}).damage,0);
 assert.equal(concentrationSaveDC(19),10);assert.equal(concentrationSaveDC(39),19);assert.equal(concentrationSaveDC(100),30);assert.equal(concentrationAfterDamage(0,-5).maintained,true);assert.equal(concentrationAfterDamage(39,18).maintained,false);
});
test('2024 grapple/shove use target STR or DEX save and ties defend',()=>{
 const input={kind:'grapple' as const,strengthModifier:3,proficiencyBonus:2,targetSaveAbility:'dex' as const,targetSaveTotal:12};const grapple=resolveUnarmedControl(input);assert.equal(grapple.dc,13);assert.equal(grapple.condition,'grappled');assert.equal(grapple.speedFeet,0);assert.equal(grapple.disadvantageExceptGrappler,true);
 assert.equal(resolveUnarmedControl({...input,targetSaveTotal:13}).success,false);assert.equal(resolveUnarmedControl({...input,kind:'shove',shoveMode:'prone'}).condition,'prone');assert.equal(resolveUnarmedControl({...input,kind:'shove'}).pushFeet,5);assert.equal(resolveUnarmedControl({...input,eligible:false}).success,false);
});
test('light and ranged senses respect range, darkvision dimness and tremorsense ground limits',()=>{
 assert.equal(lightingEffects({light:'bright',distanceFeet:10}).blinded,false);assert.equal(lightingEffects({light:'dim',distanceFeet:10}).perceptionDisadvantage,true);
 assert.equal(lightingEffects({light:'darkness',distanceFeet:61,senses:{darkvision:60}}).blinded,true);
 assert.equal(lightingEffects({light:'darkness',distanceFeet:60,senses:{darkvision:60}}).perceptionDisadvantage,true);
 assert.equal(lightingEffects({light:'darkness',distanceFeet:5,senses:{blindsight:10}}).blinded,false);
 const tremor=lightingEffects({light:'darkness',distanceFeet:5,senses:{tremorsense:30},sharedGround:true,targetGrounded:true});assert.equal(tremor.locatedByTremor,true);assert.equal(tremor.blinded,true);
});
test('extreme cold and heat require hourly saves only at thresholds and resistance auto succeeds',()=>{
 assert.equal(environmentEffects({environment:'extreme-cold',temperatureC:-18,saveTotal:9}).exhaustionAdded,1);assert.equal(environmentEffects({environment:'extreme-cold',temperatureC:-17,saveTotal:0}).exhaustionAdded,0);
 assert.equal(environmentEffects({environment:'extreme-cold',resistances:['cold'],saveTotal:0}).exhaustionAdded,0);
 assert.equal(environmentEffects({environment:'extreme-heat',hour:2,armor:'medium'}).dc,7);assert.equal(environmentEffects({environment:'extreme-heat',armor:'heavy'}).saveDisadvantage,true);
 assert.equal(environmentEffects({environment:'extreme-heat',hasWater:true,saveTotal:0}).active,false);assert.equal(environmentEffects({environment:'extreme-heat',resistances:['fire'],saveTotal:0}).autoSuccess,true);
});
test('frigid-water grace, slippery ice, wind and underwater environmental effects',()=>{
 assert.equal(environmentEffects({environment:'frigid-water',constitutionScore:12,minutes:12,saveTotal:0}).exhaustionAdded,0);assert.equal(environmentEffects({environment:'frigid-water',constitutionScore:12,minutes:13,saveTotal:9}).exhaustionAdded,1);
 assert.equal(environmentEffects({environment:'slippery-ice',saveTotal:9}).prone,true);assert.equal(environmentEffects({environment:'slippery-ice'}).difficultTerrain,true);
 const wind=environmentEffects({environment:'strong-wind'});assert.ok(wind.dispersesFog&&wind.extinguishesOpenFire&&wind.rangedWeaponDisadvantage&&wind.fliersFallAtTurnEnd);assert.equal(environmentEffects({environment:'underwater'}).fireResistance,true);
});
test('underwater melee restrictions, hard range boundary, falling reaction costs',()=>{
 assert.equal(underwaterAttack({kind:'melee',damageType:'slashing'}).disadvantage,true);assert.equal(underwaterAttack({kind:'melee',damageType:'piercing'}).disadvantage,false);assert.equal(underwaterAttack({kind:'melee',damageType:'slashing',swimSpeed:true}).disadvantage,false);
 assert.equal(underwaterAttack({kind:'ranged',damageType:'piercing',distanceFeet:31,normalRangeFeet:30}).automaticMiss,true);assert.throws(()=>underwaterAttack({kind:'ranged',damageType:'piercing'}));
 assert.equal(fallingIntoWater(physics,{heightFeet:40,reactionAvailable:true,skill:'athletics',checkTotal:15},()=>6).damage,12);assert.equal(fallingIntoWater(physics,{heightFeet:40,reactionAvailable:false,skill:'acrobatics',checkTotal:30},()=>6).damage,24);
});
test('armor applies dex cap including negatives, shield, strength and untrained casting restrictions',()=>{
 const armor={kind:'medium' as const,baseAC:15,dexterityModifier:4,strengthScore:10,proficient:true,shield:true};assert.equal(armorEffects(armor).ac,19);assert.equal(armorEffects({...armor,dexterityModifier:-2}).ac,15);assert.equal(armorEffects({...armor,proficient:false}).canCast,false);
 assert.equal(armorEffects({...armor,kind:'heavy',baseAC:18,requiredStrength:15}).speedPenaltyFeet,10);assert.equal(armorEffects({...armor,shieldProficient:false}).strDexCheckDisadvantage,true);
});
test('all eight consumables execute with charges and explicit net save DC',()=>{
 assert.equal(CONSUMABLES.length,8);assert.equal(useConsumable({item:'acid',charges:1},()=>6).damage,12);
 assert.equal(useConsumable({item:'caltrops',charges:1,saveTotal:14},()=>1).condition,'speed-0');assert.equal(useConsumable({item:'ball-bearings',charges:1,saveTotal:9},()=>1).condition,'prone');
 assert.equal(useConsumable({item:'net',charges:1,saveTotal:11,saveDC:12},()=>1).condition,'restrained');assert.throws(()=>useConsumable({item:'net',charges:1,saveTotal:1},()=>1),/requires scene/);
 assert.equal(useConsumable({item:'healers-kit',charges:10},()=>1).charges,9);assert.equal(useConsumable({item:'healers-kit',charges:1},()=>1).stabilized,true);assert.throws(()=>useConsumable({item:'healers-kit',charges:0},()=>1),/No charges/);
 assert.equal(useConsumable({item:'holy-water',charges:1,creatureType:'undead'},()=>6).damage,12);assert.equal(useConsumable({item:'holy-water',charges:1,creatureType:'humanoid'},()=>6).damage,0);
 assert.equal(useConsumable({item:'oil',charges:1},()=>1).oilFireBonus,5);assert.equal(useConsumable({item:'alchemists-fire',charges:1},()=>1).condition,'burning-1d4-per-turn');assert.equal(alchemistsFireStartOfTurn(true,()=>4),4);
});
test('nine magic templates bind category, actual world physics and story front without mutating',()=>{assert.equal(MAGIC_ITEM_CATEGORIES.length,9);for(const category of MAGIC_ITEM_CATEGORIES){const item=magicItemTemplate({category,frontId:'front-1',name:{ru:'Реликвия',en:'Relic'}},physics);assert.equal(item.category,category);assert.equal(item.worldMode,physics.magicTechMode);assert.equal(item.frontId,'front-1');item.damageAliases.fire='new';assert.equal(physics.damageTypeAliases.fire,'fire');}});
test('v7 solo/duo/party-4 scaling and elite/boss two-target AoE',()=>{
 assert.deepEqual(partyScaling(1),{dprScale:1,hpSynergy:1,aoe:false,primaryFraction:1,secondaryFraction:0});assert.equal(partyScaling(2).dprScale,1.6800000000000002);assert.equal(partyScaling(4,'boss').dprScale,3.04);assert.equal(partyScaling(4).hpSynergy,1.15);assert.equal(partyScaling(2,'boss').aoe,false);assert.equal(partyScaling(3,'elite').secondaryFraction,0.48);assert.equal(partyScaling(4,'standard').aoe,false);assert.deepEqual(partyAttackDamage(100,4,'boss'),{primary:188,secondary:145});assert.throws(()=>partyScaling(0));
});
