// A separate movement button per target can push End Turn off a shared phone.
// Keep each exact server key and the relative order of the other choices.
export function battleButtons({legal,members}) {
  if(!members || !legal.includes('END_TURN'))return legal;
  const firstMove=legal.findIndex(key=>/^(APPROACH|RETREAT):/.test(key));
  if(firstMove<0 || firstMove>legal.indexOf('END_TURN'))return legal;
  return [...legal.slice(0,firstMove),'END_TURN',...legal.slice(firstMove).filter(key=>key!=='END_TURN')];
}

export function attackCost(parent,combat,{add,t,client}) {
  if(combat.ended || combat.reaction || combat.next!==client.view.seat)return;
  if(combat.legal.some(order=>/^(STRIKE|WEAPON|WEAPON_2H)(:|$)/.test(order))) {
    add(parent,'p',t(!combat.canAct && client.view.growth?.level >= 5 ? 'battleAttackContinuation' : 'battleAttackCost')).id='battle-attack-cost';
  }
}

export function markTurnAction(control,action) {
  if(action==='END_TURN')control.setAttribute('data-turn-end','true');
  if(action==='APPROACH' || action==='RETREAT')control.setAttribute('data-turn-move','true');
}

export function versatileHelp(parent, combat, {add,t}) {
  if (combat.legal.some(order => order.split(':')[0].endsWith('_2H'))) {
    add(parent,'p',t('versatileAttackHelp')).id = 'versatile-attack-help';
  }
}
