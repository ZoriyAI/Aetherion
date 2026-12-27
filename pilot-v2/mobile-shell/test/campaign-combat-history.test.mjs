import test from 'node:test';
import assert from 'node:assert/strict';
import {combatEntry} from '../src/browser/campaign-check-display.mjs';
import {words} from '../src/browser/campaign-words.mjs';

const t=locale=>key=>words[locale][key];
const event=(reply,development)=>({hero:{kind:'FREE',words:'Началась схватка.'},gm:{kind:'SCENE',reply,development}});
test('history translates both complete server announcements and retains names verbatim across switches',()=>{
  for(const [input,reply,development] of [
    [event('Началась схватка.','Противник — Darina.'),'Combat begins.','Opponent — Darina.'],
    [event('Вызов брошен.','Противники — Лев, O’Brian.'),'The challenge is issued.','Opponents — Лев, O’Brian.'],
  ]) {
    const saved=structuredClone(input);
    assert.deepEqual(combatEntry(input,t('EN')),{kind:'SCENE',reply,development});
    assert.deepEqual(combatEntry(input,t('RU')),saved.gm);
    assert.deepEqual(input,saved);
  }
});
test('quotes, unpaired sentences, other kinds and player-authored lines are preserved',()=>{
  const line=event('Началась схватка.','Противник — Mira.');
  for(const candidate of [event('Она сказала «Началась схватка.»','Противник — Mira.'),
    event('Началась схватка.','Противник — Mira. Мы ушли'),event('Началась схватка.','Противники — Mira.'),
    event('Вызов брошен.','Противник — Mira.'),{...line,gm:{...line.gm,kind:'ANSWER'}},
    {...line,hero:{kind:'QUESTION'}},event('Началась схватка.','Противник — .')]) {
    assert.equal(combatEntry(candidate,t('EN')),candidate.gm);
  }
});
