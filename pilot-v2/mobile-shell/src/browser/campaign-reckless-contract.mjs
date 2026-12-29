// Kotlin owns the first-roll window and effect duration; admit only its exact personal offer.
export function recklessOrder(value) {
  if(typeof value!=='string' || !/^RECKLESS_(STRIKE|WEAPON(?:_2H)?|SAP(?:_2H)?|VEX|SLOW|TOPPLE(?:_2H)?|PUSH(?:5|10)(?:_2H)?)(?::(?:p[1-4]|resident:(?:opening|second|third)))?$/.test(value))return null;
  return value.slice('RECKLESS_'.length);
}
function personal(view) {
  return view?.phase==='PLAY' && !!view.sheet && view.company?.heroes?.find(hero=>hero.seat===view.seat)?.basis==='BARBARIAN'
    && Number.isSafeInteger(view.growth?.level) && view.growth.level>=2;
}
export function recklessFeatureInput(_verb,input) {return !Object.hasOwn(input?.featureNames??{},'RECKLESS_ATTACK');}
export function recklessDecision(view,verb,input) {
  if(!recklessFeatureInput(verb,input))return false;
  if(verb!=='BATTLE' || typeof input?.order!=='string' || !input.order.startsWith('RECKLESS_'))return true;
  const battle=view?.battle,base=recklessOrder(input.order),runtime=view?.runtime;
  const separator=base?.indexOf(':')??-1;
  return !!base && Object.keys(input).join(',')==='order' && personal(view) && runtime?.currentHp>0 && !runtime.death.dead
    && !runtime.conditions.some(key=>['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS'].includes(key))
    && !view.pending && !view.plan && !view.activity && !view.rest && !view.rally && !view.parley && !view.pack?.offer
    && !!battle && !battle.ended && !battle.reaction && !battle.reckless && battle.next===view.seat && battle.canAct===true
    && Array.isArray(battle.legal) && battle.legal.includes(input.order) && battle.legal.includes(base)
    && (separator<0 || battle.members?.some(member=>member.id===base.slice(separator+1) && !member.down));
}
export function recklessAvailable(view) {
  return view?.battle?.legal?.some(order=>typeof order==='string' && order.startsWith('RECKLESS_') && recklessDecision(view,'BATTLE',{order}))===true;
}
export function validateRecklessView(view) {
  if(Object.hasOwn(view?.featureNames??{},'RECKLESS_ATTACK') || Array.isArray(view?.featureOptions) && view.featureOptions.includes('RECKLESS_ATTACK'))throw Error('INVALID_RESPONSE');
  const battle=view?.battle;
  if(!battle)return;
  if(Object.hasOwn(battle,'reckless') && (battle.reckless!==true || !personal(view)))throw Error('INVALID_RESPONSE');
  for(const order of battle.legal??[])if(typeof order==='string' && order.startsWith('RECKLESS_') && !recklessDecision(view,'BATTLE',{order}))throw Error('INVALID_RESPONSE');
}
