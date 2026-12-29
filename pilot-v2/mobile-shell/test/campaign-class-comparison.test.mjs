import test from 'node:test';
import assert from 'node:assert/strict';
import {compareClass} from '../src/browser/campaign-class-comparison.mjs';
import {classes} from '../src/browser/campaign-words.mjs';

const attributes = {
  BARBARIAN: ['Сила', 'Strength'], BARD: ['Харизма', 'Charisma'],
  CLERIC: ['Мудрость', 'Wisdom'], DRUID: ['Мудрость', 'Wisdom'],
  FIGHTER: ['Сила или Ловкость', 'Strength or Dexterity'],
  MONK: ['Ловкость и Мудрость', 'Dexterity and Wisdom'],
  PALADIN: ['Сила и Харизма', 'Strength and Charisma'],
  RANGER: ['Ловкость и Мудрость', 'Dexterity and Wisdom'],
  ROGUE: ['Ловкость', 'Dexterity'], SORCERER: ['Харизма', 'Charisma'],
  WARLOCK: ['Харизма', 'Charisma'], WIZARD: ['Интеллект', 'Intelligence'],
};

for (const locale of ['RU', 'EN']) for (const basis of classes) {
  test(locale + ' ' + basis + ' gives a compact localized comparison', () => {
    const card = compareClass(basis, locale);
    assert.deepEqual(Object.keys(card).sort(), ['aliases', 'attribute', 'strong', 'style', 'weak']);
    assert.ok(card.style.split(' ').length >= 2 && card.style.split(' ').length <= 4);
    assert.equal(card.attribute, attributes[basis][locale === 'RU' ? 0 : 1]);
    for (const field of ['style', 'strong', 'weak', 'attribute']) {
      assert.equal(typeof card[field], 'string');
      assert.equal(card[field], card[field].trim());
      assert.ok(card[field].length > 0 && card[field].length <= 98, field + ' must fit a phone');
      assert.doesNotMatch(card[field], /\n|undefined|\[object Object\]/u);
      assert.doesNotMatch(card[field], locale === 'RU' ? /[a-z]/iu : /[а-яё]/iu);
      assert.notEqual(card[field], compareClass(basis, locale === 'RU' ? 'EN' : 'RU')[field]);
    }
    assert.ok(Array.isArray(card.aliases));
    for (const alias of card.aliases) {
      assert.ok(typeof alias === 'string' && alias.trim() === alias && alias.length > 0);
      assert.doesNotMatch(alias, locale === 'RU' ? /[a-z]/iu : /[а-яё]/iu);
    }
  });
}

test('all twelve classes have distinct styles and current live ability previews', () => {
  assert.equal(classes.length, 12);
  assert.deepEqual(Object.keys(attributes).sort(), [...classes].sort());
  for (const locale of ['RU', 'EN']) {
    assert.equal(new Set(classes.map(basis => compareClass(basis, locale).style)).size, 12);
    for (const basis of ['BARBARIAN', 'DRUID', 'RANGER', 'SORCERER', 'WARLOCK']) {
      assert.match(compareClass(basis, locale).weak, locale === 'RU' ? /пока недоступн/u : /not available yet/u);
    }
    assert.match(compareClass('WARLOCK', locale).strong, locale === 'RU' ? /без расхода ячеек/u : /without spending spell slots/u);
    assert.match(compareClass('MONK', locale).weak, locale === 'RU' ? /без доспеха и щита/u : /no armor or Shield/u);
    assert.match(compareClass('BARD', locale).weak, locale === 'RU' ? /нельзя дать себе/u : /Cannot inspire yourself/u);
    assert.match(compareClass('WIZARD', locale).strong, locale === 'RU' ? /короткого отдыха/u : /Short Rest/u);
    assert.match(compareClass('ROGUE', locale).weak, locale === 'RU' ? /оружия.*условий/u : /weapon.*conditions/u);
  }
});

test('Warlock is discoverable by its familiar Russian alias without renaming its canonical ID', () => {
  assert.deepEqual(compareClass('WARLOCK', 'RU').aliases, ['Чернокнижник']);
  assert.deepEqual(compareClass('WARLOCK', 'EN').aliases, []);
  assert.throws(() => compareClass('Чернокнижник', 'RU'), /^Error: UNKNOWN_CLASS$/u);
});

test('unsupported classes and locales reject without coercion or inherited-property access', () => {
  for (const basis of [undefined, null, '', 'wizard', 'ARTIFICER', 'toString', 'constructor', '__proto__', {}, [], ['WIZARD'], new String('WIZARD')]) {
    assert.throws(() => compareClass(basis, 'RU'), /^Error: UNKNOWN_CLASS$/u);
  }
  for (const locale of [undefined, null, '', 'ru', 'en', 'ru-RU', 'en-US', 'toString', {}, [], ['RU'], new String('RU')]) {
    assert.throws(() => compareClass('WIZARD', locale), /^Error: UNKNOWN_LOCALE$/u);
  }
});

test('mutating a returned comparison cannot affect another card or language', () => {
  for (const basis of classes) for (const locale of ['RU', 'EN']) {
    const before = compareClass(basis, locale), changed = compareClass(basis, locale);
    for (const field of ['style', 'strong', 'weak', 'attribute']) changed[field] = 'changed';
    changed.aliases.push('changed');
    assert.deepEqual(compareClass(basis, locale), before);
    assert.notEqual(compareClass(basis, 'RU').aliases, compareClass(basis, 'EN').aliases);
  }
});
