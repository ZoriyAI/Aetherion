import test from 'node:test';
import assert from 'node:assert/strict';
import {bylinaNames} from './fixtures/campaign-bylina-names.mjs';
import {classes, skills, words} from '../src/browser/campaign-words.mjs';
import {equipment} from '../src/browser/campaign-equipment.mjs';

const features = ['SECOND_WIND', 'LAY_ON_HANDS', 'SNEAK_ATTACK', 'BARDIC_INSPIRATION'];
const backgrounds = ['ACOLYTE', 'SAGE', 'CRIMINAL', 'SOLDIER'];
const spells = ['spell:ray-of-frost','spell:shocking-grasp','spell:fire-bolt', 'spell:poison-spray', 'spell:eldritch-blast',
  'spell:sacred-flame', 'spell:magic-missile', 'spell:healing-word', 'spell:cure-wounds'];
const armor = ['BREASTPLATE', 'CHAIN_MAIL', 'CHAIN_SHIRT', 'HALF_PLATE', 'HIDE', 'LEATHER',
  'PADDED', 'PLATE', 'RING_MAIL', 'SCALE_MAIL', 'SPLINT', 'STUDDED_LEATHER', 'shield'];
const weaponKeys = Object.keys(equipment.RU).filter(key => key.startsWith('weapon:'));
const expected = [...classes.map(basis => 'class' + basis), ...skills, ...features, ...backgrounds,
  ...spells, ...weaponKeys, ...armor].sort();

test('bylina names contain exactly the requested stable keys in both locales', () => {
  assert.equal(armor.length, 13);
  assert.equal(weaponKeys.length, 28);
  assert.deepEqual(Object.keys(equipment.EN).sort(), [...weaponKeys, ...armor].sort());
  assert.deepEqual(Object.keys(equipment.RU).sort(), [...weaponKeys, ...armor].sort());
  assert.equal(new Set(expected).size, expected.length);
  for (const locale of ['RU', 'EN']) {
    const names = bylinaNames(locale);
    assert.deepEqual(Object.keys(names).sort(), expected);
    for (const key of [...classes.map(basis => 'class' + basis), ...skills, ...features, ...backgrounds]) {
      assert.ok(Object.hasOwn(words[locale], key), key);
    }
  }
  assert.deepEqual(Object.keys(bylinaNames('RU')), Object.keys(bylinaNames('EN')));
});

test('every localized name is unique compact plain text in its own language', () => {
  for (const locale of ['RU', 'EN']) {
    const names = bylinaNames(locale), values = Object.values(names);
    assert.equal(new Set(values.map(value => value.toLocaleLowerCase())).size, values.length);
    for (const [key, label] of Object.entries(names)) {
      assert.equal(typeof label, 'string', key);
      assert.ok(label.length >= 1 && label.length <= 32, key + ': ' + label);
      assert.match(label, /^\p{L}+(?:[ '\u2019-]\p{L}+)*$/u, key);
      assert.match(label, locale === 'RU' ? /^[А-Яа-яЁё '\u2019-]+$/u : /^[A-Za-z '\u2019-]+$/u, key);
      const canonical = words[locale][key] ?? equipment[locale][key];
      assert.notEqual(label, canonical, key + ' must have its own folklore wording');
    }
  }
});

test('names preserve recognizable spell and equipment distinctions', () => {
  const ru = bylinaNames('RU'), en = bylinaNames('EN');
  assert.match(ru['spell:poison-spray'], /Змеиный/);
  assert.match(en['spell:poison-spray'], /Venom/);
  assert.match(ru['spell:healing-word'], /слова/);
  assert.match(en['spell:healing-word'], /Word/);
  assert.match(ru['spell:cure-wounds'], /ладоней/);
  assert.match(en['spell:cure-wounds'], /Touch/);
  assert.match(ru['weapon:greatsword'], /Двуручный меч/);
  assert.match(ru['weapon:shortsword'], /Короткий меч/);
  assert.match(ru['weapon:javelin'], /Метательное копьё/);
  assert.match(ru['weapon:lance'], /Конное копьё/);
  assert.match(ru.CHAIN_SHIRT, /сорочка/);
  assert.match(ru.CHAIN_MAIL, /кольчуга/);
  assert.match(ru.RING_MAIL, /Кольчатая/);
});

test('optional names are synchronous independent copies and leave canonical dictionaries intact', () => {
  const beforeWords = JSON.stringify(words), beforeEquipment = JSON.stringify(equipment);
  const expectedRU = bylinaNames('RU'), expectedEN = bylinaNames('EN');
  const changedRU = bylinaNames('RU'), changedEN = bylinaNames('EN');
  changedRU.ARCANA = 'Changed';
  changedEN['spell:fire-bolt'] = 'Changed';
  changedRU.unrequested = 'Extra';
  assert.deepEqual(bylinaNames('RU'), expectedRU);
  assert.deepEqual(bylinaNames('EN'), expectedEN);
  assert.equal(JSON.stringify(words), beforeWords);
  assert.equal(JSON.stringify(equipment), beforeEquipment);
});
