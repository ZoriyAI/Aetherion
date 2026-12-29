// Kotlin owns eligibility, duration and stock. The phone validates the personal projection.
export const rageOrders=['RAGE','EXTEND_RAGE'];
const exact=(value,keys)=>value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).sort().join(',')===keys;
const count=value=>Number.isSafeInteger(value) && value>=0;
const pools=(view,key)=>Array.isArray(view.runtime?.resources)?view.runtime.resources.filter(pool=>pool.pool===key):[];
function personal(view) {
  return view?.phase==='PLAY' && view.sheet && view.company?.heroes?.find(hero=>hero.seat===view.seat)?.basis==='BARBARIAN';
}
function validRage(view) {
  const rage=view?.rage,stock=pools(view,'RAGE');
  return personal(view) && exact(rage,'active,damageBonus,'+(Object.hasOwn(rage??{},'lastOrder')?'lastOrder,':'')+'left,maximum,throughNextTurn')
    && count(rage.left) && count(rage.maximum) && rage.maximum>0 && rage.left<=rage.maximum
    && count(rage.damageBonus) && rage.damageBonus>0 && typeof rage.active==='boolean' && typeof rage.throughNextTurn==='boolean'
    && (rage.active || !rage.throughNextTurn) && stock.length===1 && exact(stock[0],'left,maximum,pool')
    && stock[0].left===rage.left && stock[0].maximum===rage.maximum;
}
function ready(view) {
  const battle=view?.battle,bonus=pools(view,'BONUS_ACTION'),runtime=view?.runtime;
  return validRage(view) && runtime.currentHp>0 && !runtime.death.dead && Array.isArray(runtime.conditions)
    && !runtime.conditions.some(key=>['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS'].includes(key))
    && !view.pending && !view.plan && !view.activity && !view.rest && !view.rally && !view.parley && !view.pack?.offer
    && battle && !battle.ended && !battle.reaction && battle.next===view.seat
    && Array.isArray(battle.legal) && battle.legal.includes('END_TURN')
    && !battle.legal.some(order=>['DEATH_SAVE','CONCENTRATION_SAVE'].includes(order))
    && bonus.length===1 && exact(bonus[0],'left,maximum,pool') && bonus[0].left===1 && bonus[0].maximum===1;
}
function quietReady(view) {
  const runtime=view?.runtime;
  return validRage(view) && runtime.currentHp>0 && !runtime.death.dead
    && !runtime.conditions.some(key=>['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS'].includes(key))
    && !view.finale && !view.activity && !view.rest && !view.rally && !view.parley && !view.pack?.offer
    && (!view.battle || view.battle.ended) && (!view.pending && !view.plan || view.pending && view.plan?.ability==='STR' && !view.lastRoll);
}
export function rageDecision(view,verb,input) {
  if(rageOrders.includes(verb))return exact(input,'') && quietReady(view) && (verb==='RAGE'
    ? view.canRage===true && !view.rage.active && view.rage.left>0
    : view.canExtendRage===true && view.rage.active && !view.rage.throughNextTurn);
  if(verb!=='BATTLE' || !rageOrders.includes(input?.order))return true;
  return exact(input,'order') && ready(view) && view.battle.legal.includes(input.order)
    && (input.order==='EXTEND_RAGE'?view.rage.active:!view.rage.active && view.rage.left>0);
}
export function validateRageView(view) {
  const has=Object.hasOwn(view,'rage'),orders=view.battle?.legal?.filter(order=>rageOrders.includes(order))??[];
  if(has && !validRage(view) || orders.length && !has)throw Error('INVALID_RESPONSE');
  for(const [flag,verb] of [['canRage','RAGE'],['canExtendRage','EXTEND_RAGE']])
    if(Object.hasOwn(view,flag) && (view[flag]!==true || !rageDecision(view,verb,{})))throw Error('INVALID_RESPONSE');
  for(const order of orders)if(!rageDecision(view,'BATTLE',{order}))throw Error('INVALID_RESPONSE');
  if(has && Object.hasOwn(view.rage,'lastOrder')) {
    const combat=view.battle && !view.battle.ended;
    if(!rageOrders.includes(view.rage.lastOrder) || !view.rage.active
      || (combat ? !view.rage.throughNextTurn || view.battle.reaction || view.battle.next!==view.seat
        || !pools(view,'BONUS_ACTION').some(pool=>pool.left===0) : !view.rage.throughNextTurn))throw Error('INVALID_RESPONSE');
  }
}
