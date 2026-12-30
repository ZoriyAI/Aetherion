import test from 'node:test';
import assert from 'node:assert/strict';
import {actionSpeech} from '../src/browser/campaign-appearance.mjs';
import {sharedNarration} from '../../../ops/pilot-2.0/lan/campaign-voice.mjs';
import {words} from '../src/browser/campaign-words.mjs';

for(const locale of ['RU','EN']) for(const saved of [false,true]) {
  test(locale+' voice channel preserves Potent Cantrip '+(saved?'save':'miss')+' actual damage from the shared formatter',()=>{
    const key=saved?'spell:sacred-flame':'spell:ray-of-frost';
    const name=locale==='RU'?'Искра прилива':'Tide ember';
    const text=locale==='RU'?'Рыжая искра шипит в сыром воздухе гавани.':'An ember streak hisses through the damp harbour air.';
    const battle={hit:saved?null:false,potentCantrip:true,damage:3,dice:[19],private:'PRIVATE_DEFENSE',
      ...(saved?{spellSave:{target:'PRIVATE_TARGET',ability:'DEX',dc:91,success:true,automaticFailure:false}}:{})};
    const view={phase:'PLAY',seat:'p1',revision:8,actionTerm:key,battle,
      company:{worldTerms:{locale,names:{[key]:name},appearances:{[key]:text}}}};
    const before=structuredClone(view),speech=sharedNarration(view,locale);
    assert.equal(speech,actionSpeech(view,locale));
    assert.ok(speech.includes(words[locale].potentCantrip));
    assert.ok(speech.endsWith(locale==='RU'?' Итоговый урон — 3.':' Final damage — 3.'));
    assert.ok(speech.includes(locale==='RU'?(saved?'Цель прошла спасбросок.':'Промах.'):(saved?'The target made the save.':'A miss.')));
    assert.doesNotMatch(speech,/PRIVATE|\b(?:19|91)\b|Speed|Opportunity|Скорость|провоцирован/);
    assert.equal(sharedNarration({...view,phase:'HANDOFF'},locale),'');
    assert.deepEqual(view,before);
  });
}
for(const locale of ['RU','EN']) test(locale+' save cantrip help allows features to change successful-save damage',()=>{
  for(const key of ['SACRED_FLAMEHelp','SACRED_FLAMEHelpFifth']) {
    assert.match(words[locale][key],locale==='RU'?/особенность/:/feature/);
  }
});

for(const locale of ['RU','EN']) test(locale+' Potent Cantrip speech explains rounded zero without client calculation',()=>{
  const key='spell:fire-bolt',name=locale==='RU'?'Искра прилива':'Tide ember';
  const text=locale==='RU'?'Рыжая искра шипит в сыром воздухе гавани.':'An ember streak hisses through the damp harbour air.';
  for(const saved of [false,true]) {
    const view={phase:'PLAY',actionTerm:key,battle:{hit:saved?null:false,damage:0,potentCantrip:true,
      ...(saved?{spellSave:{success:true}}:{})},
      company:{worldTerms:{locale,names:{[key]:name},appearances:{[key]:text}}}};
    const speech=actionSpeech(view,locale);
    assert.ok(speech.includes(words[locale].potentCantrip));
    assert.ok(speech.endsWith(locale==='RU'?' Итоговый урон — 0.':' Final damage — 0.'));
  }
});

for(const locale of ['RU','EN'])test(locale+' the resolved effect is audible without a world label or after changing language',()=>{
  const other=locale==='RU'?'EN':'RU';
  const key='spell:ray-of-frost';
  for(const fields of [{},{actionTerm:key,company:{worldTerms:{locale:other,names:{[key]:'PRIVATE_NAME'},
    appearances:{[key]:'A private local description.'}}}}]) {
    const view={phase:'PLAY',battle:{hit:false,damage:3,potentCantrip:true},...fields};
    const voice=sharedNarration(view,locale);
    assert.ok(voice.includes(words[locale].potentCantrip));
    assert.ok(voice.endsWith(locale==='RU'?'Итоговый урон — 3.':'Final damage — 3.'));
    assert.doesNotMatch(voice,/PRIVATE_NAME|private local/);
    for(const phase of ['HANDOFF','DRAFT'])assert.equal(sharedNarration({...view,phase},locale),'');
    for(const battle of [{hit:true},{damage:-1},{rebuke:{}},{spellSave:{success:false}}]) {
      assert.equal(sharedNarration({...view,battle:{...view.battle,...battle}},locale),'');
    }
  }
});
