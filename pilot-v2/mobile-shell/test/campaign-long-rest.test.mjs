import test from 'node:test';
import assert from 'node:assert/strict';
import {longRestDecision,longRestStepInput,validateLongRest,longRestControls} from '../src/browser/campaign-long-rest.mjs';
import {commandFor,validateRecovery} from '../src/browser/campaign-client.mjs';

const rest = overrides => ({kind:'LONG',phase:'RESTING',rested:0,asleep:0,light:0,required:480,
  interruptions:0,canFinish:false,cause:null,canSpend:false,...overrides});
const view = overrides => ({phase:'PLAY',seat:'p1',revision:4,rest:rest(overrides)});

test('long rest validates time, sleep, interruption and finish boundaries', () => {
  for (const row of [rest(),rest({rested:480,asleep:360,light:120,canFinish:true}),
    rest({rested:480,asleep:480,interruptions:1,required:540}),
    rest({phase:'INTERRUPTED',cause:'DAMAGE',interruptions:1,required:540,canSpend:true})])
    assert.doesNotThrow(() => validateLongRest({rest:row}));
  for (const row of [rest({light:121,rested:121}),rest({rested:5}),rest({required:479}),
    rest({rested:480,asleep:359,light:121,canFinish:true}),rest({phase:'INTERRUPTED'}),
    rest({cause:'DAMAGE'}),rest({canFinish:true}),rest({interruptions:-1})])
    assert.throws(() => validateLongRest({rest:row}),/INVALID_RESPONSE/);
});

test('commands follow the projected phase and cannot supply elapsed time or cause', () => {
  assert.equal(longRestStepInput({activity:'SLEEP',untilComplete:true}),true);
  for (const input of [{activity:'LIGHT_ACTIVITY',untilComplete:true},{activity:'SLEEP',untilComplete:false},
    {activity:'SLEEP',minutes:480},{activity:'DAMAGE'}]) assert.equal(longRestStepInput(input),false);
  assert.equal(longRestDecision(view(),'REST_FINISH',{}),false);
  assert.equal(longRestDecision(view(),'REST_RESUME',{}),false);
  assert.equal(longRestDecision(view({rested:120,light:120}),'REST_STEP',{activity:'LIGHT_ACTIVITY'}),false);
  const interrupted = view({phase:'INTERRUPTED',cause:'DAMAGE',interruptions:1,required:540,canSpend:true});
  assert.equal(longRestDecision(interrupted,'REST_SPEND',{}),true);
  assert.equal(longRestDecision(interrupted,'REST_STEP',{activity:'SLEEP'}),false);
  assert.equal(longRestDecision(interrupted,'REST_RESUME',{}),true);
  const command = commandFor(view(),'REST_STEP',{activity:'SLEEP',untilComplete:true},'p1','a'.repeat(32));
  assert.deepEqual(validateRecovery(command),command);
  assert.throws(() => validateRecovery({...command,input:{activity:'LIGHT_ACTIVITY',untilComplete:true}}),/INVALID_RECOVERY/);
});

test('controls expose only the actions appropriate to the current rest phase', () => {
  function actionsFor(v) {
    const actions = [];
    longRestControls({}, {client:{view:v},add:()=>{},t:key=>key,actions,
      button:(_target,label,action)=>actions.push({label,action}),send:()=>{}});
    return actions.map(a=>a.label);
  }
  assert.deepEqual(actionsFor(view()),['longRestSleepComplete','longRestSleep','longRestLight','longRestStop']);
  assert.deepEqual(actionsFor(view({rested:480,asleep:480,canFinish:true})),['longRestFinish','longRestStop']);
  assert.deepEqual(actionsFor(view({phase:'INTERRUPTED',cause:'DAMAGE',interruptions:1,required:540,canSpend:true})),
    ['REST_SPEND','longRestResume','longRestStop']);
});
