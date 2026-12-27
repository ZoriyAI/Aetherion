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

test('completed combat preserves names, localizes the paired outcome and protects quoted player text',async()=>{
  const {combatAnswer}=await import('../src/browser/campaign-check-display.mjs');
  for(const [entry,reply,description] of [
    [event('Бой завершён.','Противники — Ян, Petra. Все противники повержены.'),'Combat is over.','Opponents — Ян, Petra. All opponents are down.'],
    [event('Началась схватка.','Противник — Dr. Алёна. Житель прекратил бой.'),'Combat begins.','Opponent — Dr. Алёна. The resident stopped fighting.'],
  ]) {
    const view={answer:{...entry.gm},recent:[entry]},untouched=structuredClone(view);
    assert.deepEqual(combatAnswer(view,t('EN')),{kind:'SCENE',reply,development:description});
    assert.deepEqual(combatEntry(entry,t('EN')),combatAnswer(view,t('EN')));
    assert.deepEqual(combatAnswer(view,t('RU')),untouched.answer);
    assert.deepEqual(view,untouched);
    assert.equal(combatAnswer({...view,recent:[]},t('EN')),view.answer);
    assert.deepEqual(combatAnswer({...view,recent:[{...entry,hero:{kind:'QUESTION'}}]},t('EN')),entry.gm);
  }
});
test('only exact unresolved free-speech target clarifications switch with the interface',async()=>{
  const {combatAnswer}=await import('../src/browser/campaign-check-display.mjs');
  for(const key of ['clarifyTarget','clarifySeller','clarifyAid']){
    const answer={kind:'ASK',reply:t('RU')(key),development:''},pending={kind:'FREE'};
    assert.equal(combatAnswer({answer,pending},t('EN')).reply,t('EN')(key));
    assert.equal(combatAnswer({answer,pending},t('RU')).reply,answer.reply);
    assert.equal(combatAnswer({answer},t('EN')),answer);
    const quote={...answer,reply:'«'+answer.reply+'»'};
    assert.equal(combatAnswer({answer:quote,pending},t('EN')),quote);
  }
});
