// ADR-0096: validate server-owned Bonus Action movement and optional Focus stock.
import {focusStock} from './campaign-focus-contract.mjs';
export const mobilityOrders=['CUNNING_DASH','CUNNING_DISENGAGE','PATIENT_DEFENSE','PATIENT_DEFENSE_FOCUS','STEP_OF_WIND','STEP_OF_WIND_FOCUS'];
const exact=(value,keys)=>value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).sort().join(',')===keys;
const basis=view=>view.company?.heroes?.find(hero=>hero.seat===view.seat)?.basis;
function eligible(view,kind) {
  return view?.phase==='PLAY' && view.sheet && basis(view)===kind && Number.isSafeInteger(view.growth?.level) && view.growth.level>=2;
}
function bonusStock(view,left) {
  const pools=Array.isArray(view.runtime?.resources)?view.runtime.resources.filter(pool=>pool.pool==='BONUS_ACTION'):[];
  return pools.length===1 && exact(pools[0],'left,maximum,pool') && pools[0].maximum===1 && pools[0].left===left;
}
function ordinaryTurn(view) {
  const battle=view?.battle,runtime=view?.runtime;
  return view?.phase==='PLAY' && !view.finale && !view.pending && !view.plan && !view.activity && !view.rest && !view.rally
    && !view.parley && !view.parleyMind && !view.tacticalMind && !view.pack?.offer
    && runtime?.currentHp>0 && runtime.death?.dead===false && Array.isArray(runtime.conditions)
    && !runtime.conditions.some(key=>['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS'].includes(key))
    && battle && !battle.ended && !battle.reaction && battle.next===view.seat && Array.isArray(battle.legal)
    && battle.legal.includes('END_TURN') && !battle.legal.some(order=>['DEATH_SAVE','CONCENTRATION_SAVE'].includes(order))
    && (battle.members===undefined && battle.acting===undefined || Array.isArray(battle.members) && battle.acting===view.seat
      && battle.members.some(member=>member.id===view.seat && member.down===false));
}
export function mobilityDecision(view,verb,input) {
  if(verb!=='BATTLE' || !mobilityOrders.includes(input?.order)) return true;
  if(!exact(input,'order') || !Array.isArray(view?.runtime?.resources) || !ordinaryTurn(view) || !focusStock(view) || !view.battle.legal.includes(input.order)
    || !eligible(view,input.order.startsWith('CUNNING_')?'ROGUE':'MONK')) return false;
  return bonusStock(view,1)
    && (!input.order.endsWith('_FOCUS') || focusStock(view,'available'));
}
export function validateMobilityView(view) {
  if(!focusStock(view)) throw Error('INVALID_RESPONSE');
  for(const order of view.battle?.legal ?? []) {
    if(mobilityOrders.includes(order) && !mobilityDecision(view,'BATTLE',{order})) throw Error('INVALID_RESPONSE');
  }
  if(view.battle?.jumpDoubled===true && (!eligible(view,'MONK') || view.battle.disengaged!==true
    || !focusStock(view,'spent') || !bonusStock(view,0))) throw Error('INVALID_RESPONSE');
  for(const key of ['jumpDoubled','disengaged']) {
    const battle=view.battle;
    if(battle && Object.hasOwn(battle,key) && (battle[key]!==true || !ordinaryTurn(view)
      || !Number.isFinite(battle.movementLeft) || battle.movementLeft<0)) throw Error('INVALID_RESPONSE');
  }
}
