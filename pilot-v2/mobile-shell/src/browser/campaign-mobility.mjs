import {mobilityOrders} from './campaign-mobility-contract.mjs';
export function mobilityAction(parent,control,order,{add,t}) {
  if(!mobilityOrders.includes(order)) return;
  control.className='target-order';
  add(parent,'h4',t(order)).id=order+'-title';
  add(parent,'p',t(order+'Cost')).id=order+'-cost';
  add(parent,'p',t(order+'Help')).id=order+'-help';
  add(control,'span',t(order+'Cost'),'order-cost');
  control.setAttribute('aria-describedby',order+'-cost '+order+'-help');
}
export function mobilityFacts(parent,combat,{client,add,t}) {
  const focus=client.view.runtime?.resources.find(pool=>pool.pool==='FOCUS');
  if(focus) add(parent,'p',t('FOCUS')+' · '+focus.left+' / '+focus.maximum).id='focus-stock';
  for(const key of ['disengaged','jumpDoubled']) if(combat[key]) {
    const status=add(parent,'p',t(key));status.id='battle-'+key;status.setAttribute('role','status');
  }
}
