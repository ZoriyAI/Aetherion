import test from 'node:test';
import assert from 'node:assert/strict';
import {bylinaRoles} from '../src/browser/campaign-bylina.mjs';
import {classes} from '../src/browser/campaign-words.mjs';

test('bylina choices cover all existing classes in contiguous stable RU/EN order', () => {
  const ru = bylinaRoles('RU'), en = bylinaRoles('EN');
  assert.ok(ru.length >= 16 && ru.length <= 22);
  assert.equal(en.length, ru.length);
  assert.deepEqual(ru.map(role => role.basis), en.map(role => role.basis));
  assert.deepEqual([...new Set(ru.map(role => role.basis))], classes);
  for (let i = 1; i < ru.length; i++) {
    assert.ok(classes.indexOf(ru[i].basis) >= classes.indexOf(ru[i - 1].basis));
  }
});

test('both locales provide complete compact distinct folklore concepts', () => {
  for (const locale of ['RU', 'EN']) {
    const roles = bylinaRoles(locale);
    const choices = roles.map(role => role.title + ' · ' + role.path);
    assert.equal(new Set(choices).size, roles.length);
    for (const role of roles) {
      assert.deepEqual(Object.keys(role).sort(), ['basis', 'hook', 'path', 'title']);
      assert.ok(classes.includes(role.basis));
      for (const key of ['title', 'path', 'hook']) {
        assert.equal(typeof role[key], 'string');
        assert.equal(role[key].trim(), role[key]);
        assert.ok(role[key].length > 0);
      }
      assert.ok((role.title + ' · ' + role.path).length <= 75);
      assert.ok(role.hook.length <= 150);
      assert.doesNotMatch(role.hook, /\b(?:immortal|immortality|invulnerable|army of undead)\b|бессмерт|неуязвим|арми[яю] нежити/iu);
      for (const key of ['title', 'path', 'hook']) {
        if (locale === 'RU') assert.doesNotMatch(role[key], /[a-z]/iu);
        else assert.doesNotMatch(role[key], /[а-яё]/iu);
      }
    }
  }
});

test('Koschei leads wizard choices with alternatives for a stargazer and a distinct necromancer', () => {
  const ru = bylinaRoles('RU'), en = bylinaRoles('EN');
  const wizards = ru.filter(role => role.basis === 'WIZARD');
  assert.equal(wizards[0].title, 'Кощей Бессмертный');
  assert.equal(wizards[0].path, 'Некромант');
  assert.ok(wizards.some(role => role.title === 'Звездочёт'));
  const necromancer = ru.find(role => role.title === 'Некромант');
  assert.ok(necromancer);
  assert.equal(necromancer.basis, 'WIZARD');
  assert.notEqual(necromancer.path, wizards[0].path);
  for (const [ruTitle, enTitle] of [
    ['Кощей Бессмертный', 'Koschei the Deathless'], ['Звездочёт', 'Stargazer'], ['Некромант', 'Necromancer'],
    ['Богатырь', 'Bogatyr'], ['Гусляр', 'Gusli Player'], ['Волхв', 'Volkhv'], ['Ведьма', 'Witch'],
  ]) {
    const index = ru.findIndex(role => role.title === ruTitle);
    assert.ok(index >= 0);
    assert.equal(en[index].title, enTitle);
  }
});

test('offline choices are synchronous and fresh so one player cannot mutate another choice', () => {
  const first = bylinaRoles('RU'), expected = bylinaRoles('RU');
  first[0].title = 'Changed';
  first.pop();
  assert.deepEqual(bylinaRoles('RU'), expected);
  assert.deepEqual(bylinaRoles('EN'), bylinaRoles('EN'));
});
