import test from 'node:test';
import assert from 'node:assert/strict';
import {abilityKeys,standardScoresFor,backgroundAbilities,abilityBonuses,initializeAbilities,applyAbilityScores,swapAbilityScore,resetAbilityScores,standardArrayInput} from '../src/browser/campaign-ability-standard.mjs';
import {readySheetChoices} from '../src/browser/campaign-ability-defaults.mjs';
import {classSkillsFor,classSkillCount,sheetInput} from '../src/browser/campaign-sheet.mjs';
import {abilityWords} from '../src/browser/campaign-ability-fields.mjs';
const expected = {BARBARIAN:[15,13,14,10,12,8],BARD:[8,14,12,13,10,15],CLERIC:[14,8,13,10,15,12],DRUID:[8,12,14,13,15,10],FIGHTER:[15,14,13,8,10,12],MONK:[12,15,13,10,14,8],PALADIN:[15,10,13,8,12,14],RANGER:[12,15,13,8,14,10],ROGUE:[12,15,13,14,10,8],SORCERER:[10,13,14,8,12,15],WARLOCK:[8,14,13,12,10,15],WIZARD:[8,12,13,15,14,10]};
for (const [basis,row] of Object.entries(expected)) test(basis+' reproduces SRD p21 and every legal background allocation',() => {
  assert.deepEqual(standardScoresFor(basis),row);
  for (const [background,allowed] of Object.entries(backgroundAbilities)) {
    const values = {background};initializeAbilities(values,basis);
    for (const primary of allowed) for (const secondary of allowed.filter(key=>key!==primary)) {
      Object.assign(values.abilityDraft,{mode:'TWO_ONE',primary,secondary});
      const bonuses=applyAbilityScores(values);
      assert.equal(bonuses[primary],2);assert.equal(bonuses[secondary],1);
      assert.equal(Object.values(bonuses).reduce((a,b)=>a+b),3);
      abilityKeys.forEach((key,index)=>assert.equal(values[key],row[index]+bonuses[key]));
      assert.deepEqual(standardArrayInput(values),{standardArray:row});
    }
    values.abilityDraft.mode='THREE_ONES';const bonuses=applyAbilityScores(values);
    for (const key of abilityKeys) assert.equal(bonuses[key],allowed.includes(key)?1:0);
  }
});
test('swap preserves the complete array, background rebases bonuses and reset preserves other player choices',()=>{
  const values={};initializeAbilities(values,'WIZARD');
  swapAbilityScore(values,'strength',15);assert.deepEqual(values.abilityDraft.base,[15,12,13,8,14,10]);
  values.background='CRIMINAL';initializeAbilities(values,'WIZARD');
  assert.ok(backgroundAbilities.CRIMINAL.includes(values.abilityDraft.primary));
  const background=values.background;values.weapon='weapon:dagger';resetAbilityScores(values,'WIZARD');
  assert.deepEqual(values.abilityDraft.base,expected.WIZARD);assert.equal(values.background,background);assert.equal(values.weapon,'weapon:dagger');
  for(const score of [10000,-1,1.5,NaN,0])assert.throws(()=>swapAbilityScore(values,'strength',score),/INVALID_STANDARD_ARRAY/);
  values.strength=10000;assert.throws(()=>standardArrayInput(values),/INVALID_ABILITY_SCORES/);
  initializeAbilities(values,'WIZARD');values.abilityDraft.secondary=values.abilityDraft.primary;
  assert.throws(()=>abilityBonuses(values.abilityDraft,values.background),/INVALID_BACKGROUND_BONUSES/);
});
for(const basis of Object.keys(expected))test(basis+' ready sheet satisfies the mandatory Kotlin choice contract',()=>{
  const values={}, view={weaponOptions:[{id:'weapon:dagger',finesse:true}],spellOptions:['spell:fire-bolt'],training:{limit:2,options:[{id:'weapon:dagger'}],selected:[]}};
  readySheetChoices(values,basis,view,classSkillsFor(basis),classSkillCount(basis));
  const input=sheetInput(values,view.spellOptions);
  assert.equal(input.classSkills.length,classSkillCount(basis));
  assert.ok(input.classSkills.every(skill=>classSkillsFor(basis).includes(skill)));
  assert.equal(input.expertise.length,basis==='ROGUE'?2:0);
  assert.equal(input.defense,basis==='MONK'?'MONK':'STANDARD');
  assert.equal(input.order,basis==='CLERIC'?'PROTECTOR':basis==='DRUID'?'WARDEN':'NONE');
  assert.equal(input.shield,false);assert.ok(input.standardArray);
  assert.equal(Object.hasOwn(input,'abilityDraft'),false);
});
test('legacy explicit sheet serializer adds no standard-array provenance and RU/EN word keys match',()=>{
  assert.deepEqual(standardArrayInput({strength:15}),{});
  assert.deepEqual(Object.keys(abilityWords.RU).sort(),Object.keys(abilityWords.EN).sort());
  assert.throws(()=>standardScoresFor('NECROMANCER'),/UNKNOWN_CLASS/);
});
