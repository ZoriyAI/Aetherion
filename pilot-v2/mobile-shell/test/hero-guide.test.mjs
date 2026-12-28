import test from 'node:test';
import assert from 'node:assert/strict';
import {heroStyles} from '../src/browser/hero-guide.mjs';
import {classes,words} from '../src/browser/campaign-words.mjs';

test('all suggested classes have localized explanations', () => {
  for (const suggestions of Object.values(heroStyles)) {
    assert.ok(suggestions.length >= 2);
    for (const basis of suggestions) {
      assert.ok(classes.includes(basis));
      assert.ok(words.RU['guideClass' + basis]);
      assert.ok(words.EN['guideClass' + basis]);
    }
  }
  for (const style of Object.keys(heroStyles)) {
    assert.ok(words.RU['guide_' + style]);
    assert.ok(words.EN['guide_' + style]);
  }
});
