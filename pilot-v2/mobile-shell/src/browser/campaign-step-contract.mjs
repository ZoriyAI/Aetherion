// Kotlin owns legal grid moves, movement costs and opportunity eligibility.
export const stepOrders=['STEP_N','STEP_NE','STEP_E','STEP_SE','STEP_S','STEP_SW','STEP_W','STEP_NW'];
const exact=(value,keys)=>value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).sort().join(',')===keys;
const grid=value=>Number.isSafeInteger(value) && value%5===0;
export function stepProjectionValid(view) {
  const battle=view?.battle;
  if(!battle)return true;
  const offered=Array.isArray(battle.legal)?battle.legal.filter(order=>stepOrders.includes(order)):[];
  const hasOptions=Object.hasOwn(battle,'stepOptions'),hasOffset=Object.hasOwn(battle,'duelOffset');
  if(!offered.length)return !hasOptions && !hasOffset;
  if(!hasOptions || view.phase!=='PLAY' || view.finale || view.pending || view.plan || view.activity || view.rest || view.rally
    || battle.ended || battle.reaction || battle.sneak || battle.next!==view.seat || battle.canMove!==true
    || !battle.legal.includes('END_TURN') || battle.legal.some(order=>['DEATH_SAVE','CONCENTRATION_SAVE'].includes(order))
    || view.runtime && (view.runtime.currentHp<=0 || view.runtime.death?.dead===true)
    || new Set(offered).size!==offered.length || !Array.isArray(battle.stepOptions) || battle.stepOptions.length!==offered.length)return false;
  const grouped=Array.isArray(battle.members);
  if(grouped ? hasOffset || battle.acting!==view.seat || !battle.members.some(member=>member.id===view.seat && member.down===false)
    : !hasOffset || !exact(battle.duelOffset,'x,y') || !grid(battle.duelOffset.x) || !grid(battle.duelOffset.y)
      || typeof battle.person!=='string' || !battle.person.trim())return false;
  return new Set(battle.stepOptions.map(option=>option?.order)).size===offered.length
    && battle.stepOptions.every(option=>exact(option,'cost,order,reactors') && offered.includes(option.order) && [5,10].includes(option.cost)
      && (battle.movementLeft===undefined || option.cost<=battle.movementLeft)
      && Array.isArray(option.reactors) && new Set(option.reactors).size===option.reactors.length
      && option.reactors.every(id=>grouped ? battle.members.some(member=>member.id===id && !/^p[1-4]$/.test(id) && member.down===false) : id==='npc'));
}
export function validateStepView(view) {
  if(!stepProjectionValid(view))throw Error('INVALID_RESPONSE');
}
export function stepDecision(view,verb,input) {
  return verb!=='BATTLE' || !stepOrders.includes(input?.order) || exact(input,'order') && stepProjectionValid(view)
    && view?.battle?.stepOptions?.some(option=>option.order===input.order)===true;
}
