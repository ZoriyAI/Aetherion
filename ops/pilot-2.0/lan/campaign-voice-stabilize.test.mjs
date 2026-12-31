import assert from 'node:assert/strict';
import test from 'node:test';
import {sharedNarration} from './campaign-voice.mjs';
import {actionSpeech,hasAttackNarration} from '../../../pilot-v2/mobile-shell/src/browser/campaign-appearance.mjs';

function result(success) {
  return {phase:'PLAY',company:{heroes:[{seat:'p2',character:'Лада'}]},sheet:{private:'PRIVATE'},
    battle:{members:[{id:'p2',name:'Лада',down:true,...(success?{stable:true}:{})}],
      stabilization:{dc:10,total:success?10:9,target:'p2',success}}};
}

for(const success of [true,false])test('public Medicine speech follows the committed result '+success,()=>{
  const view=result(success);
  for(const language of ['RU','EN']) {
    assert.equal(hasAttackNarration(view),true);
    const spoken=sharedNarration(view,language);
    assert.equal(spoken,actionSpeech(view,language));
    assert.match(spoken,/Лада/);
    assert.match(spoken,language==='RU'?(success?/без сознания/:/не удалось/):(success?/unconscious/:/failed/));
    assert.doesNotMatch(spoken,/PRIVATE|\d/);
  }
});

test('hidden, malformed and conflicting Medicine results stay silent',()=>{
  const view=result(true);
  for(const extra of [{phase:'HANDOFF'},{phase:'DRAFT'},{lastRoll:{}},{plan:{}},{company:{}},
    {battle:{...view.battle,members:[]}},{battle:{...view.battle,rebuke:{}}},
    {battle:{...view.battle,stabilization:null}},{battle:{...view.battle,stabilization:{...view.battle.stabilization,target:'npc'}}},
    {battle:{...view.battle,members:[{id:'p2',name:'Лада',down:true}]}}]) {
    assert.equal(sharedNarration({...view,...extra},'RU'),'');
  }
});
