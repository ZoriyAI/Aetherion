// Kotlin owns natural recovery, elapsed time and the set of recovered heroes.
export function canWaitForRecovery(view) {
  return Boolean(view?.phase === 'PLAY' && view.canWaitForRecovery === true
    && (!view.battle || view.battle.ended === true)
    && !['finale','pending','plan','activity','rest','rally','parley','tacticalMind','parleyMind','bardicOffer'].some(key=>view[key])
    && !view.pack?.offer);
}
export function validateRecoveryWait(view) {
  if (Object.hasOwn(view,'canWaitForRecovery') && !canWaitForRecovery(view)) throw Error('INVALID_RESPONSE');
  if (!Object.hasOwn(view,'recoveryWait')) return;
  const result=view.recoveryWait;
  if (view.phase !== 'PLAY' || view.finale || !result || typeof result !== 'object' || Array.isArray(result)
    || Object.keys(result).sort().join(',') !== 'count,minutes'
    || ![result.minutes,result.count].every(value=>Number.isSafeInteger(value) && value>0)
    || result.minutes>240 || result.count>4) throw Error('INVALID_RESPONSE');
}
export function recoveryWaitDecision(view,verb,input) {
  return verb !== 'WAIT_FOR_RECOVERY' || canWaitForRecovery(view)
    && input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).length === 0;
}
const identity=client=>JSON.stringify([client.gameId,client.view?.seat,client.view?.revision]);
export function reconcileRecoveryWaitChoice({client,state}) {
  if (!canWaitForRecovery(client.view) || state.review || !client.loaded || client.busy || client.fault || client.pending
    || state.recoveryWait?.key !== identity(client)) state.recoveryWait=null;
}
function current(env,view,key) {
  const {client,state}=env;
  return client.view===view && identity(client)===key && canWaitForRecovery(view)
    && !state.review && client.loaded && !client.busy && !client.fault && !client.pending;
}
/** Memory-only consent is bound to this game, seat and revision; redraw never sends. */
export function recoveryWaitConfirmation(parent,env) {
  const {client,state,add,t,button,actions,send}=env,offer=state.recoveryWait;
  if (!offer) return false;
  const view=client.view;
  add(parent,'h3',t('recoveryWaitTitle'));
  add(parent,'p',t('recoveryWaitHelp')).id='recovery-wait-help';
  const confirm=button(actions,'recoveryWaitConfirm',()=>{
    if (state.recoveryWait!==offer || confirm.disabled || !current(env,view,offer.key)) return;
    confirm.disabled=true;state.recoveryWait=null;send('WAIT_FOR_RECOVERY',{});
  });confirm.setAttribute('aria-describedby','recovery-wait-help');
  button(actions,'recoveryWaitCancel',()=>{
    if(state.recoveryWait===offer && current(env,view,offer.key)){state.recoveryWait=null;env.draw();}
  });
  return true;
}
export function recoveryWaitOffer(parent,env) {
  const {client,state,button}=env,view=client.view,key=identity(client);
  if (!canWaitForRecovery(view) || state.review) return;
  const open=button(parent,'recoveryWaitTitle',()=>{
    if(open.disabled || !current(env,view,key))return;
    open.disabled=true;state.recoveryWait={key};env.draw();
  });
}
export function recoveryWaitResult(parent,{client,add,t}) {
  const result=client.view.recoveryWait;
  if (!result) return;
  const status=add(parent,'p',t('recoveryWaitResult').replace('{0}',String(result.minutes)).replace('{1}',String(result.count)));
  status.id='recovery-wait-result';status.setAttribute('role','status');
}
