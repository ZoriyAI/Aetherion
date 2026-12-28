import test from 'node:test';
import assert from 'node:assert/strict';
import {abilityKeys,pointBuyCosts,pointBuySpent,initializeAbilities,choosePointBuy,setPointBuyScore,resetAbilityScores,applyAbilityScores,standardArrayInput,backgroundAbilities} from '../src/browser/campaign-ability-standard.mjs';
const classes=['BARBARIAN','BARD','CLERIC','DRUID','FIGHTER','MONK','PALADIN','RANGER','ROGUE','SORCERER','WARLOCK','WIZARD'];
test('SRD p21 exact point costs, shape and score boundaries',()=>{
  assert.deepEqual(pointBuyCosts,{8:0,9:1,10:2,11:3,12:4,13:5,14:7,15:9});
  assert.equal(pointBuySpent([15,15,15,8,8,8]),27);
  assert.equal(pointBuySpent([8,8,8,8,8,8]),0);
  for(const scores of [[],[8,8,8,8,8],null,[8,8,8,8,8,10000],[8,8,8,8,8,7],[8,8,8,8,8,16],[8,8,8,8,8,8.5],[8,8,8,8,8,'8']])assert.throws(()=>pointBuySpent(scores),/INVALID_POINT_BUY/);
});
for(const basis of classes)test(basis+' only explicit point buy emits pointBuy; exact budget and reset retain legal background bonuses',()=>{
  const values={};initializeAbilities(values,basis);
  assert.ok(standardArrayInput(values).standardArray);
  assert.equal(pointBuySpent(values.abilityDraft.base),27);
  choosePointBuy(values);assert.deepEqual(Object.keys(standardArrayInput(values)),['pointBuy']);
  const maximum=values.abilityDraft.base.indexOf(15),minimum=values.abilityDraft.base.indexOf(8);
  assert.equal(setPointBuyScore(values,abilityKeys[minimum],9),false);
  assert.equal(pointBuySpent(values.abilityDraft.base),27);
  assert.equal(setPointBuyScore(values,abilityKeys[maximum],14),true);
  assert.equal(pointBuySpent(values.abilityDraft.base),25);
  assert.throws(()=>standardArrayInput(values),/INVALID_POINT_BUY_BUDGET/);
  assert.equal(setPointBuyScore(values,abilityKeys[minimum],10),true);
  assert.equal(pointBuySpent(values.abilityDraft.base),27);
  assert.equal(standardArrayInput(values).pointBuy[minimum],10);
  for(const [background,allowed]of Object.entries(backgroundAbilities)){
    values.background=background;initializeAbilities(values,basis);
    values.abilityDraft.mode='THREE_ONES';applyAbilityScores(values);
    abilityKeys.forEach((key,index)=>assert.equal(values[key],values.abilityDraft.base[index]+(allowed.includes(key)?1:0)));
    assert.ok(standardArrayInput(values).pointBuy);
  }
  const background=values.background;resetAbilityScores(values,basis);
  assert.equal(values.background,background);assert.ok(standardArrayInput(values).standardArray);
  assert.equal(Object.hasOwn(standardArrayInput(values),'pointBuy'),false);
});
test('point buy rejects illegal mutations and independently checks totals before serialization',()=>{
  const values={};initializeAbilities(values,'WIZARD');choosePointBuy(values);
  for(const score of [10000,16,7,-1,9.5,'12',NaN])assert.throws(()=>setPointBuyScore(values,'strength',score),/INVALID_POINT_BUY/);
  values.abilityDraft.base=[15,15,15,15,15,15];assert.throws(()=>standardArrayInput(values),/INVALID_POINT_BUY/);
});
