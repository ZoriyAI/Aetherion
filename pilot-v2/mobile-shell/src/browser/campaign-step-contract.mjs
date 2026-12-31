// Kotlin owns legal grid moves, movement costs and opportunity eligibility.
export const stepOrders=['STEP_N','STEP_NE','STEP_E','STEP_SE','STEP_S','STEP_SW','STEP_W','STEP_NW'];
const directions={N:[0,-5],NE:[5,-5],E:[5,0],SE:[5,5],S:[0,5],SW:[-5,5],W:[-5,0],NW:[-5,-5]};
/** Canonical two-leg vocabulary only; neither leg may return to the origin. */
export function crossOrder(value) {
  if(typeof value!=='string')return null;
  const match=/^CROSS_(N|NE|E|SE|S|SW|W|NW)_(N|NE|E|SE|S|SW|W|NW)$/.exec(value);
  if(!match)return null;
  const [,first,second]=match,[x,y]=directions[first],[dx,dy]=directions[second];
  return x+dx===0 && y+dy===0 ? null : {first,second};
}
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
/** Check public route identity only. Kotlin owns terrain, costs and reactions. */
export function crossProjectionValid(view) {
  const battle=view?.battle;
  if(!battle)return true;
  const offered=Array.isArray(battle.legal)?battle.legal.filter(order=>typeof order==='string' && order.startsWith('CROSS')):[];
  if(!offered.length)return !Object.hasOwn(battle,'crossOptions');
  if(view.phase!=='PLAY' || view.finale || view.pending || view.plan || view.activity || view.rest || view.rally
    || view.parley || view.parleyMind || view.tacticalMind || view.pack?.offer || battle.ended || battle.reaction || battle.sneak
    || battle.next!==view.seat || battle.acting!==view.seat || battle.canMove!==true || Object.hasOwn(battle,'duelOffset')
    || !battle.legal.includes('END_TURN') || battle.legal.some(order=>['DEATH_SAVE','CONCENTRATION_SAVE'].includes(order))
    || view.runtime && (view.runtime.currentHp<=0 || view.runtime.death?.dead===true)
    || !Array.isArray(battle.members) || battle.members.some(member=>!member || !grid(member.x) || !grid(member.y))
    || new Set(offered).size!==offered.length || !Array.isArray(battle.crossOptions) || battle.crossOptions.length!==offered.length)return false;
  const mover=battle.members.find(member=>member.id===view.seat && member.down===false);
  if(!mover || !/^p[1-4]$/.test(mover.id) || !view.company?.heroes?.some(hero=>hero.seat===mover.id))return false;
  return new Set(battle.crossOptions.map(option=>option?.order)).size===offered.length
    && battle.crossOptions.every(option=>{
      if(!exact(option,'cost,order,reactors,via') || !offered.includes(option.order) || ![10,20].includes(option.cost)
        || battle.movementLeft!==undefined && option.cost>battle.movementLeft
        || !Array.isArray(option.reactors) || new Set(option.reactors).size!==option.reactors.length
        || option.reactors.some(id=>!battle.members.some(member=>member.id===id && !/^p[1-4]$/.test(id) && member.down===false)))return false;
      const route=crossOrder(option.order),ally=battle.members.find(member=>member.id===option.via);
      if(!route || !ally || ally.id===mover.id || !/^p[1-4]$/.test(ally.id)
        || !view.company.heroes.some(hero=>hero.seat===ally.id))return false;
      const [x,y]=directions[route.first],[dx,dy]=directions[route.second];
      const endX=ally.x+dx,endY=ally.y+dy;
      return ally.x===mover.x+x && ally.y===mover.y+y && grid(endX) && grid(endY)
        && (endX!==mover.x || endY!==mover.y) && !battle.members.some(member=>member.x===endX && member.y===endY);
    });
}
export function validateStepView(view) {
  if(!stepProjectionValid(view) || !crossProjectionValid(view))throw Error('INVALID_RESPONSE');
}
export function stepDecision(view,verb,input) {
  if(verb!=='BATTLE')return true;
  const cross=typeof input?.order==='string' && input.order.startsWith('CROSS');
  if(!cross && !stepOrders.includes(input?.order))return true;
  return exact(input,'order') && stepProjectionValid(view) && crossProjectionValid(view)
    && view?.battle?.[cross?'crossOptions':'stepOptions']?.some(option=>option.order===input.order)===true;
}
