import test from 'node:test';
import assert from 'node:assert/strict';
import {classGuide} from '../src/browser/campaign-class-guide.mjs';
import {classes,skills} from '../src/browser/campaign-words.mjs';
import {classSkillsFor} from '../src/browser/campaign-sheet.mjs';
import {vocabulary} from '../src/browser/campaign-world-terms.mjs';

// CampaignCastingCatalog.classes + CampaignBattleCure.campaignCureTradition.
// These are executable campaign options, not the full SRD class spell lists.
const spells = {
  BARBARIAN:[], BARD:['healing-word','cure-wounds'],
  CLERIC:['sacred-flame','healing-word','cure-wounds'],
  DRUID:['poison-spray','healing-word','cure-wounds'], FIGHTER:[], MONK:[],
  PALADIN:['cure-wounds'], RANGER:['cure-wounds'], ROGUE:[],
  SORCERER:['fire-bolt','ray-of-frost','shocking-grasp','poison-spray','magic-missile'],
  WARLOCK:['eldritch-blast','poison-spray','hellish-rebuke'], WIZARD:['fire-bolt','ray-of-frost','shocking-grasp','poison-spray','magic-missile'],
};
const features = {BARBARIAN:'RAGE',BARD:'BARDIC_INSPIRATION',FIGHTER:'SECOND_WIND',PALADIN:'LAY_ON_HANDS',ROGUE:'SNEAK_ATTACK'};

for (const locale of ['RU','EN']) for (const basis of classes) {
  test(locale+' '+basis+' has compact localized guidance and only class-admitted vocabulary previews', () => {
    const guide = classGuide(basis,locale), dictionary = vocabulary(locale);
    assert.deepEqual(Object.keys(guide).sort(),['ability','identity','play','terms']);
    for (const field of ['identity','play','ability']) {
      assert.equal(typeof guide[field],'string');
      assert.equal(guide[field],guide[field].trim());
      assert.ok(guide[field].length > 25 && guide[field].length <= 190,field+' must fit a phone paragraph');
      assert.doesNotMatch(guide[field],/[:;\n]|undefined|\[object Object\]/u);
      assert.doesNotMatch(guide[field],/rather than|, а не|это не/iu);
      assert.doesNotMatch(guide[field],locale==='RU' ? /[a-z]|\b(?:ты|тебе|тебя|твой|твоя)\b/iu : /[а-яё]/iu);
      assert.notEqual(guide[field],classGuide(basis,locale==='RU'?'EN':'RU')[field]);
    }
    assert.ok(guide.terms.length >= 3 && guide.terms.length <= Math.max(5,spells[basis].length + 2));
    assert.equal(new Set(guide.terms).size,guide.terms.length);
    for (const key of guide.terms) {
      assert.ok(Object.hasOwn(dictionary,key),'missing vocabulary key: '+key);
      assert.equal(typeof dictionary[key],'string');
      assert.ok(dictionary[key].trim().length > 0,'empty vocabulary translation: '+key);
      if (key.startsWith('spell:')) assert.ok(spells[basis].includes(key.slice(6)),basis+' cannot preview '+key);
      else if (skills.includes(key)) assert.ok(classSkillsFor(basis).includes(key),basis+' cannot choose '+key);
      else assert.equal(key,features[basis],basis+' cannot preview '+key);
    }
    assert.deepEqual(guide.terms.filter(key=>key.startsWith('spell:')).map(key=>key.slice(6)).sort(),[...spells[basis]].sort());
    if (features[basis]) assert.ok(guide.terms.includes(features[basis]));
  });
}

test('all twelve classes have distinct identity, play and ability guidance', () => {
  assert.equal(classes.length,12);
  assert.deepEqual(Object.keys(spells).sort(),[...classes].sort());
  for (const locale of ['RU','EN']) for (const field of ['identity','play','ability']) {
    assert.equal(new Set(classes.map(basis=>classGuide(basis,locale)[field])).size,12);
  }
});

test('arcane identities distinguish patron pact, innate magic and learned spellbook magic', () => {
  for (const [locale,pact,innate,book] of [['RU',/договор.*с.*сущност/iu,/врождённ/iu,/книгу/iu],
    ['EN',/pact.*entity/iu,/innate/iu,/spellbook/iu]]) {
    assert.match(classGuide('WARLOCK',locale).identity,pact);
    assert.match(classGuide('SORCERER',locale).identity,innate);
    assert.match(classGuide('WIZARD',locale).identity,book);
  }
});

test('not-yet-executable class signatures remain explicit and absent from spell previews', () => {
  for (const locale of ['RU','EN']) {
    for (const basis of ['DRUID','RANGER','SORCERER','WARLOCK']) {
      assert.match(classGuide(basis,locale).play,locale==='RU'?/пока/iu:/not.*yet/iu);
    }
    assert.match(classGuide('MONK',locale).play,locale==='RU'?/бонусный безоружный удар/iu:/Bonus Action Unarmed Strike/u);
    assert.match(classGuide('WIZARD',locale).play,locale==='RU'?/короткого отдыха/iu:/Short Rest/u);
  }
});

test('unsupported classes and locales reject explicitly without coercion or inherited-property access', () => {
  for (const basis of [undefined,null,'','wizard','ARTIFICER','toString','constructor','__proto__',{},[],['WIZARD'],new String('WIZARD')]) {
    assert.throws(()=>classGuide(basis,'RU'),/^Error: UNKNOWN_CLASS$/u);
  }
  for (const locale of [undefined,null,'','ru','en','ru-RU','en-US','toString',{},[],['RU'],new String('RU')]) {
    assert.throws(()=>classGuide('WIZARD',locale),/^Error: UNKNOWN_LOCALE$/u);
  }
});

test('mutating one returned card cannot change another hero or language', () => {
  for (const basis of classes) {
    const before = classGuide(basis,'RU'), edited = classGuide(basis,'RU');
    edited.identity='Changed'; edited.play='Changed'; edited.ability='Changed'; edited.terms.push('spell:missing');
    assert.deepEqual(classGuide(basis,'RU'),before);
    assert.deepEqual(classGuide(basis,'EN').terms,before.terms);
    assert.notEqual(classGuide(basis,'EN').terms,classGuide(basis,'RU').terms);
  }
});
