import test from 'node:test';
import assert from 'node:assert/strict';
import { lifestyleExpense2024, travelPace2024, encumbrance2024, exhaustion2024, gainExhaustion2024, consumeSupplies2024, foundBastion2024, bastionTurn2024, type BastionFacility } from '../packages/rules-engine/journey.ts';
import { getTravelPaceRules2024, checkEncumbrance2024 } from '../engine/world_economy_and_allies_v11.ts';

test('lifestyle quotes use exact copper costs and require Aristocratic 10+ GP choice', () => {
 for (const [lifestyle, cp] of [['Wretched',0],['Squalid',10],['Poor',20],['Modest',100],['Comfortable',200],['Wealthy',400]] as const) assert.equal(lifestyleExpense2024(lifestyle, 3).totalCp, cp * 3);
 assert.equal(lifestyleExpense2024('Poor', 0).totalCp, 0);
 assert.equal(lifestyleExpense2024('Aristocratic', 2, 1000).totalGp, 20);
 assert.equal(lifestyleExpense2024('Aristocratic', 2, 1250).totalGp, 25);
 assert.throws(() => lifestyleExpense2024('Aristocratic', 1), /aristocratic/);
 assert.throws(() => lifestyleExpense2024('Aristocratic', 1, 999), /aristocratic/);
 assert.throws(() => lifestyleExpense2024('Poor', 1, 1000), /Custom rate/);
 assert.throws(() => lifestyleExpense2024('Poor', -1), /days/);
 assert.throws(() => lifestyleExpense2024('Wealthy', Number.MAX_SAFE_INTEGER), /total CP/);
});

test('travel preserves the authored mph/day table and stealth/perception exactly', () => {
 for (const pace of ['Fast','Normal','Slow'] as const) assert.deepEqual(travelPace2024(pace), getTravelPaceRules2024(pace));
 assert.deepEqual(['Fast','Normal','Slow'].map(p => travelPace2024(p as 'Fast').milesPerDay), [30,24,18]);
 assert.throws(() => travelPace2024('invalid' as 'Fast'), /Unknown/);
});

test('encumbrance preserves coin weight and exact capacity admission boundary', () => {
 assert.deepEqual(encumbrance2024(10,149,50), { ...checkEncumbrance2024(10,149,50), pickupAllowed:true });
 assert.equal(encumbrance2024(10,149,51).pickupAllowed, false);
 assert.equal(encumbrance2024(10,0,50).coinWeightLb, 1);
 for (const args of [[0,0,0],[31,0,0],[10,-1,0],[10,0,0.5],[10,Infinity,0],[10,0,NaN]]) assert.throws(() => encumbrance2024(args[0],args[1],args[2]), RangeError);
});

test('2024 exhaustion uses -2 tests and -5 feet per level, death at six', () => {
 for (let level=0;level<=6;level++) {
  const result=exhaustion2024(level,30);
  assert.equal(result.d20Modifier, -2*level); assert.equal(result.speedPenaltyFeet,5*level);
  assert.equal(result.speedFeet,Math.max(0,30-5*level)); assert.equal(result.dead,level===6);
 }
 assert.equal(exhaustion2024(5,10).speedFeet,0);
 assert.equal(gainExhaustion2024(5,2,30).dead,true);
 assert.throws(() => exhaustion2024(7,30),RangeError);
 assert.throws(() => gainExhaustion2024(2,-1,30),RangeError);
});

test('supplies debit one pound and gallon per creature/day and report exact shortages', () => {
 const exact=consumeSupplies2024({foodLb:6,waterGallons:6,creatures:2,days:3});
 assert.equal(exact.foodRemainingLb,0); assert.equal(exact.waterRemainingGallons,0); assert.equal(exact.exhaustionAdjudicationRequired,false);
 const short=consumeSupplies2024({foodLb:5.5,waterGallons:2,creatures:2,days:3});
 assert.equal(short.foodShortfallLb,0.5); assert.equal(short.waterShortfallGallons,4); assert.equal(short.exhaustionAdjudicationRequired,true);
 assert.equal(consumeSupplies2024({foodLb:0,waterGallons:0,creatures:1,days:0}).exhaustionAdjudicationRequired,false);
 assert.throws(() => consumeSupplies2024({foodLb:NaN,waterGallons:0,creatures:1,days:1}),RangeError);
 assert.throws(() => consumeSupplies2024({foodLb:0,waterGallons:0,creatures:0,days:1}),RangeError);
});

const facilities: BastionFacility[]=[{id:'study',name:'Arcane Study',allowedOrders:['Research','Maintain']},{id:'garden',name:'Garden',allowedOrders:['Harvest','Maintain']}];
test('Bastion unlocks exactly at level five and turns exactly after seven days', () => {
 assert.throws(() => foundBastion2024('b',4,10,facilities), /level 5/);
 const state=foundBastion2024('b',5,10,facilities);
 const order={facilityId:'study',order:'Research' as const,costCp:100};
 const run=(day:number,availableCp=100)=>bastionTurn2024(state,{currentDay:day,availableCp,orders:[order],eventId:'validated-event'});
 assert.throws(() => run(16),/7 elapsed/);
 const result=run(17); assert.equal(result.remainingCp,0); assert.equal(result.state.lastTurnDay,17); assert.equal(state.lastTurnDay,10);
 assert.throws(() => bastionTurn2024(result.state,{currentDay:23,availableCp:100,orders:[order],eventId:'e'}),/7 elapsed/);
 assert.equal(bastionTurn2024(result.state,{currentDay:24,availableCp:100,orders:[order],eventId:'e'}).state.lastTurnDay,24);
 assert.throws(() => run(17,99),/Insufficient/);
 assert.throws(() => bastionTurn2024(state,{currentDay:17,availableCp:100,orders:[order,order],eventId:'e'}),/one order/);
 assert.throws(() => bastionTurn2024(state,{currentDay:17,availableCp:100,orders:[{...order,order:'Craft'}],eventId:'e'}),/not available/);
 assert.throws(() => bastionTurn2024(state,{currentDay:17,availableCp:100,orders:[order],eventId:''}),/event/);
 assert.throws(() => bastionTurn2024(state,{currentDay:17,availableCp:100,orders:[{...order,costCp:NaN}],eventId:'e'}),/cost/);
 assert.throws(() => foundBastion2024('b',5,0,[facilities[0],facilities[0]]),/Duplicate/);
});
