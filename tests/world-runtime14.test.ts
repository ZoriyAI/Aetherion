import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWorldPhysicsProfile,magicZoneEffects,flightEffects,thinIceEffects,trapSeverityForLevel,triggerTrap,type WorldTrap} from '../src/world-physics.ts';
import {lightingEffects,environmentEffects,fallingIntoWater} from '../src/systems.ts';

test('v14 senses stop at total cover and bypass invisibility only in range',()=>{
 for(const sense of ['blindsight','truesight'] as const){
  assert.equal(lightingEffects({light:'darkness',distanceFeet:30,senses:{[sense]:30},targetInvisible:true}).canSeeTarget,true);
  assert.equal(lightingEffects({light:'bright',distanceFeet:31,senses:{[sense]:30},targetInvisible:true}).canSeeTarget,false);
  assert.equal(lightingEffects({light:'bright',distanceFeet:30,senses:{[sense]:30},targetBehindTotalCover:true}).canSeeTarget,false);
 }
 assert.equal(lightingEffects({light:'dim',distanceFeet:30,senses:{darkvision:30}}).effectiveLight,'Bright');
 assert.equal(lightingEffects({light:'darkness',distanceFeet:30,senses:{darkvision:30}}).perceptionDisadvantage,true);
});
test('v14 weather uses explicit one-based hours while preserving zero-based callers',()=>{
 assert.equal(environmentEffects({environment:'extreme-heat',hourNumber:1}).dc,5);
 assert.equal(environmentEffects({environment:'extreme-heat',hourNumber:3}).dc,7);
 assert.equal(environmentEffects({environment:'extreme-heat',hour:2}).dc,7);
 assert.throws(()=>environmentEffects({environment:'extreme-heat',hour:2,hourNumber:2}));
 assert.equal(environmentEffects({environment:'extreme-cold',immunities:['cold'],saveTotal:-1}).exhaustionAdded,0);
 assert.equal(environmentEffects({environment:'frigid-water',constitutionScore:12,minutes:100,resistances:['cold']}).active,false);
 const rain=environmentEffects({environment:'heavy-precipitation'});assert.equal(rain.perceptionDisadvantage,true);assert.equal(rain.extinguishesOpenFire,true);assert.equal(rain.rangedWeaponDisadvantage,false);
});
test('v14 magic rolls require an actual slot expense and dead magic takes priority',()=>{
 const wild=createWorldPhysicsProfile({zoneModifiers:['wild_magic_surge']});
 assert.throws(()=>magicZoneEffects(wild,{expendedSpellSlot:true}),/requires d20Roll/);
 assert.equal(magicZoneEffects(wild,{expendedSpellSlot:true,d20Roll:20}).wildMagicSurgeTriggered,true);
 assert.equal(magicZoneEffects(wild,{expendedSpellSlot:false,d20Roll:20}).wildMagicSurgeTriggered,false);
 assert.equal(magicZoneEffects(createWorldPhysicsProfile({zoneModifiers:['wild_magic_surge','emp_antimagic']}),{expendedSpellSlot:true,d20Roll:20}).spellSuppressed,true);
 assert.throws(()=>magicZoneEffects(wild,{expendedSpellSlot:true,d20Roll:21}));
});
test('v14 hover/magical flight and thin ice retain boundary behavior',()=>{
 assert.equal(flightEffects({flying:true,prone:true,speedFeet:30}).falls,true);
 assert.equal(flightEffects({flying:true,prone:false,speedFeet:0}).falls,true);
 assert.equal(flightEffects({flying:true,prone:true,speedFeet:0,hover:true}).falls,false);
 assert.equal(flightEffects({flying:true,prone:true,speedFeet:0,magicalFlight:true}).falls,true); // SRD 5.2 p182: magical origin alone does not grant Hover.
 assert.equal(flightEffects({flying:true,prone:false,speedFeet:30,incapacitated:true}).falls,true);
 assert.equal(flightEffects({flying:true,prone:true,speedFeet:30,magicalFlight:true,hover:true}).falls,false);
 assert.equal(thinIceEffects({totalWeightLb:100,toleranceLb:100}).breaks,false);
 assert.equal(thinIceEffects({totalWeightLb:101,toleranceLb:100}).breaks,true);
 assert.throws(()=>flightEffects({flying:true,prone:false,speedFeet:NaN}));
});
test('v14 trap tiers roll all dice without changing legacy trap validation',()=>{
 for(const [level,count] of [[1,2],[5,4],[11,10],[17,18]]){
  const trap:WorldTrap={id:'tier',severity:'deadly',level,damageDice:count,detectDC:10,disarmDC:10,trigger:'step',resets:false,armed:true,detected:false,disarmSkills:['thieves-tools']};
  let draws=0;assert.equal(triggerTrap(trap,'step',()=>{draws++;return 10;}).damage,count*10);assert.equal(draws,count);
 }
 assert.equal(trapSeverityForLevel(20).nuisanceDice,'10d10');assert.throws(()=>trapSeverityForLevel(21));
});
test('v14 water dive uses reaction and keeps world gravity',()=>{
 const profile=createWorldPhysicsProfile({gravityG:1.5});
 assert.equal(fallingIntoWater(profile,{heightFeet:10,reactionAvailable:true,skill:'athletics',checkTotal:15},()=>3).damage,2);
 assert.equal(fallingIntoWater(profile,{heightFeet:10,reactionAvailable:false,skill:'acrobatics',checkTotal:20},()=>3).damage,4);
});
