import {rageWords} from './campaign-rage-words.mjs';
import {rageOrders} from './campaign-rage-contract.mjs';
export function rageLabel(view,state,key) {
  const own=!state.bookNames && view?.featureNames?.RAGE;
  return own && (key==='RAGE'?own:key==='EXTEND_RAGE'?rageWords[state.locale].rageExtendPrefix+' '+own:null);
}
export function rageHelp(parent,{add,t}) {
  for(const key of ['rageEffects','rageDamageHelp','rageLimits','rageMaintain','rageQuietTiming','rageRecovery'])add(parent,'p',t(key));
}
export function rageFacts(parent,env) {
  const {client,add,t}=env;
  const rage=client.view.rage;if(!rage)return;
  const section=add(parent,'section');section.id='rage-facts';
  add(section,'strong',t('RAGE'),'rage-title');
  if(rage.lastOrder) {
    const result=add(section,'p',t(rage.lastOrder==='RAGE'?'rageStarted':'rageExtended'));result.id='rage-result';result.setAttribute('role','status');
  }
  const stock=add(section,'p','','rage-stock-row');
  add(stock,'span',t('rageLeft')+' '+rage.left+' / '+rage.maximum).id='rage-stock';
  const bonus=client.view.runtime.resources.find(pool=>pool.pool==='BONUS_ACTION');
  if(client.view.battle && bonus)add(stock,'span',t('BONUS_ACTION')+' '+bonus.left+' / '+bonus.maximum).id='rage-bonus-stock';
  const combat=client.view.battle && !client.view.battle.ended;
  const duration=add(section,'p',t(!rage.active?'rageInactive':!combat?(rage.throughNextTurn?'rageQuietThroughNextAction':'rageQuietActive'):rage.throughNextTurn?'rageThroughNextTurn':'rageThroughCurrentTurn'));
  duration.id='rage-duration';duration.setAttribute('role','status');
  add(section,'p','+'+rage.damageBonus+' '+t('rageDamage'));
  add(section,'p',t('rageEffects')).id='rage-effects';
  const more=add(section,'details');add(more,'summary',t('rageMore'));rageHelp(more,{add,t});
  if(combat)for(const order of rageOrders)if(client.view.battle.legal.includes(order)) {
    add(more,'p',t(order+'Cost')).id=order+'-cost';
    add(more,'p',t(order+'Help')).id=order+'-help';
  }
  quietRage(section,env);
}
export function rageAction(parent,order,{client,add,t,button,actions,send}) {
  if(!rageOrders.includes(order))return;
  const control=button(actions,order,()=>send('BATTLE',{order}));control.className='target-order';
  add(control,'span',t(order+'Cost'),'order-cost');
  control.setAttribute('aria-describedby',order+'-cost '+order+'-help rage-stock rage-bonus-stock');
}
function quietRage(parent,{client,add,t,button,send}) {
  const extend=client.view.canExtendRage===true;
  if(!client.view.canRage && !extend)return;
  const order=extend?'EXTEND_RAGE':'RAGE';
  add(parent,'p',t(extend?'EXTEND_RAGECost':'rageQuietCost')).id='rage-quiet-cost';
  add(parent,'p',t(extend?'rageQuietExtendHelp':'rageQuietHelp')).id='rage-quiet-help';
  const control=button(parent,order,()=>send(order));control.id=extend?'rage-extend-quiet':'rage-quiet';
  control.setAttribute('aria-describedby','rage-stock rage-quiet-cost rage-quiet-help');
}
