import {recklessWords} from './campaign-reckless-words.mjs';
import {recklessAvailable,recklessDecision} from './campaign-reckless-contract.mjs';
function identity(client) {
  const view=client.view,battle=view?.battle,hero=view?.company?.heroes?.find(hero=>hero.seat===view.seat);
  return JSON.stringify([client.gameId,view?.revision,view?.seat,hero,battle?.round,battle?.next,battle?.reaction,battle?.legal]);
}
export function reconcileRecklessChoice({state,client}) {
  if(state.review || client.busy || client.fault || client.pending || !client.loaded || !recklessAvailable(client.view)) {
    state.reckless=null;return;
  }
  const key=identity(client);
  if(state.reckless?.key!==key)state.reckless={key,chosen:false};
}
export function recklessControls(parent,env) {
  const {client,state,add,t}=env,view=client.view;
  if(view.battle?.reckless===true) {
    add(parent,'strong',t('RECKLESS_ATTACK'));
    add(parent,'p',t('recklessActive')).id='reckless-active';
    add(parent,'p',t('recklessHelp')).id='reckless-help';return;
  }
  if(!recklessAvailable(view) || !state.reckless)return;
  const offer={...state.reckless};
  state.reckless=offer;
  const field=add(parent,'fieldset','','reckless-choice');
  add(field,'legend',t('recklessChoice'));
  const label=add(field,'label','','check'),input=add(label,'input');
  input.id='reckless-choice';input.type='checkbox';input.checked=state.reckless.chosen;
  input.setAttribute('aria-describedby','reckless-help reckless-choice-status');
  const title=add(label,'span',t('RECKLESS_ATTACK')),canonical=recklessWords[state.locale].RECKLESS_ATTACK;
  if(title.textContent!==canonical)add(title,'span',' · '+canonical,'reckless-canonical');
  add(field,'p',t('recklessHelp')).id='reckless-help';
  const third=view.growth?.third;
  if(third?.mode==='EARNED' && third.subclass==='BERSERKER') {
    add(field,'p',t(view.rage?.active?'frenzyReady':'frenzySetup')).id='frenzy-help';
    input.setAttribute('aria-describedby','reckless-help frenzy-help reckless-choice-status');
  }
  const status=add(field,'p',t(input.checked?'recklessChosen':'recklessNotChosen'));
  status.id='reckless-choice-status';status.setAttribute('role','status');
  input.onchange=()=>{
    if(client.busy || client.fault || client.pending || !client.loaded)return;
    if(state.reckless!==offer || offer.key!==identity(client) || !recklessAvailable(client.view))return;
    state.reckless.chosen=input.checked===true;
    status.textContent=t(input.checked?'recklessChosen':'recklessNotChosen');
  };
}
export function battleOrderAction(env,order) {
  const expected=identity(env.client),offer=env.state.reckless;
  return ()=>{if(env.state.reckless===offer && identity(env.client)===expected)sendBattleOrder(env,order);};
}
function sendBattleOrder(env,order) {
  if(env.state.review || env.client.busy || env.client.fault || env.client.pending || !env.client.loaded)return;
  reconcileRecklessChoice(env);
  const {client,state,send}=env,candidate='RECKLESS_'+order;
  if(state.reckless?.chosen && recklessDecision(client.view,'BATTLE',{order:candidate}))return send('BATTLE',{order:candidate});
  // A withdrawn selected attack cannot silently become a different order.
  if(client.view?.phase==='PLAY' && !client.view.battle?.ended && !client.view.battle?.reaction
    && client.view.battle?.next===client.view.seat && client.view.battle.legal.includes(order))send('BATTLE',{order});
}
