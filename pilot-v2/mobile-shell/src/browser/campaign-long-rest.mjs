// Rest time and recovery are supplied by the campaign engine.
const causes = ['INITIATIVE','NON_CANTRIP','DAMAGE','HOUR_OF_EXERTION'];
const whole = value => Number.isSafeInteger(value) && value >= 0;
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
export function longRestStepInput(input) {
  return exact(input,'activity') && ['SLEEP','LIGHT_ACTIVITY'].includes(input.activity)
    || exact(input,'activity,untilComplete') && input.activity === 'SLEEP' && input.untilComplete === true;
}
export const isLongRest = view => view?.rest?.kind === 'LONG';

export function validateLongRest(view) {
  const r = view.rest;
  if (!isLongRest(view)) return;
  if (!['RESTING','INTERRUPTED'].includes(r.phase) || ![r.rested,r.asleep,r.light,r.required,r.interruptions].every(whole)
    || r.light > 120 || r.rested !== r.asleep + r.light || r.required !== 480 + 60 * r.interruptions
    || typeof r.canFinish !== 'boolean' || r.canFinish !== (r.phase === 'RESTING' && r.rested >= r.required && r.asleep >= 360)
    || typeof r.canSpend !== 'boolean' || (r.phase === 'INTERRUPTED' ? !causes.includes(r.cause) : r.cause != null))
    throw Error('INVALID_RESPONSE');
}

export function longRestDecision(view,verb,input) {
  const r = view?.rest;
  if (verb === 'REST_STEP') return isLongRest(view) && r.phase === 'RESTING' && !r.canFinish
    && longRestStepInput(input) && (input.activity === 'SLEEP' || r.light < 120);
  if (verb === 'REST_RESUME') return isLongRest(view) && r.phase === 'INTERRUPTED' && exact(input,'');
  if (verb === 'REST_STOP') return isLongRest(view) && exact(input,'');
  if (isLongRest(view)) {
    if (verb === 'REST_FINISH') return r.canFinish && exact(input,'');
    if (verb === 'REST_SPEND') return r.phase === 'INTERRUPTED' && r.canSpend && exact(input,'');
  }
  return true;
}

export function longRestControls(parent,{client,add,button,t,actions,send}) {
  const r = client.view.rest;
  add(parent,'h3',t('longRestTitle'));
  add(parent,'p',t('longRestRested') + ': ' + r.rested + ' / ' + r.required);
  add(parent,'p',t('longRestSleepTime') + ': ' + r.asleep + ' · ' + t('longRestLightTime') + ': ' + r.light);
  add(parent,'p',t(r.phase === 'INTERRUPTED' ? 'longRestInterrupted' : 'longRestResting'));
  if (r.phase === 'INTERRUPTED') {
    add(parent,'p',t('longRestCause' + r.cause));
    if (r.canSpend) button(actions,'REST_SPEND',() => send('REST_SPEND'));
    button(actions,'longRestResume',() => send('REST_RESUME'));
  } else if (r.canFinish) {
    button(actions,'longRestFinish',() => send('REST_FINISH'));
  } else {
    button(actions,'longRestSleepComplete',() => send('REST_STEP',{activity:'SLEEP',untilComplete:true}));
    button(actions,'longRestSleep',() => send('REST_STEP',{activity:'SLEEP'}));
    if (r.light < 120) button(actions,'longRestLight',() => send('REST_STEP',{activity:'LIGHT_ACTIVITY'}));
  }
  button(actions,'longRestStop',() => send('REST_STOP'));
}
