// ADR-0097: exact choices; equipment and weapon eligibility remain server-owned.
const keyPattern=/^(ART_(?:STR_DIE|DEX_(?:FIXED|DIE)|WEAPON_(?:STR|DEX)(?:_DIE)?(?:_2H)?)|(?:BONUS|FLURRY|FOLLOW)_(?:STR|DEX)_(?:FIXED|DIE))$/;
export function martialKey(key) { return typeof key==='string' && keyPattern.test(key); }
export function martialOrder(order) {
  if(typeof order!=='string') return false;
  const split=order.indexOf(':');
  return split<0 ? martialKey(order) : martialKey(order.slice(0,split)) && /^(p[1-4]|resident:(opening|second|third))$/.test(order.slice(split+1));
}
export function martialReaction(key) { return typeof key==='string' && key.startsWith('ACCEPT_ART_') && martialKey(key.slice(7)); }
const exact=(value,keys)=>value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).sort().join(',')===keys;
function stock(view,pool,left) {
  const values=view.runtime?.resources?.filter(item=>item.pool===pool) ?? [];
  return values.length===1 && exact(values[0],'left,maximum,pool') && values[0].maximum===1 && values[0].left===left;
}
function focus(view,spent=false) {
  const values=view.runtime?.resources?.filter(item=>item.pool==='FOCUS') ?? [];
  return view.growth.level>=2 && values.length===1 && exact(values[0],'left,maximum,pool')
    && values[0].maximum===view.growth.level && Number.isSafeInteger(values[0].left)
    && values[0].left>=0 && values[0].left<=values[0].maximum
    && (spent ? values[0].left<values[0].maximum : values[0].left>0);
}
function actor(view) {
  const runtime=view?.runtime,battle=view?.battle;
  return view?.phase==='PLAY' && view.sheet && view.company?.heroes?.find(hero=>hero.seat===view.seat)?.basis==='MONK'
    && Number.isSafeInteger(view.growth?.level) && view.growth.level>=1
    && !view.finale && !view.pending && !view.plan && !view.activity && !view.rest && !view.rally
    && !view.parley && !view.parleyMind && !view.tacticalMind && !view.pack?.offer
    && runtime?.currentHp>0 && runtime.death?.dead===false && Array.isArray(runtime.conditions)
    && !runtime.conditions.some(key=>['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS'].includes(key))
    && battle && !battle.ended && battle.next===view.seat && Array.isArray(battle.legal)
    && !battle.legal.some(key=>['DEATH_SAVE','CONCENTRATION_SAVE'].includes(key))
    && (!battle.members || battle.members.some(member=>member.id===view.seat && member.down===false));
}
function ordinary(view) { return actor(view) && !view.battle.reaction && view.battle.legal.includes('END_TURN')
  && (!view.battle.members || view.battle.acting===view.seat); }
function remaining(view) { return ordinary(view) && view.battle.flurryRemaining===1 && stock(view,'BONUS_ACTION',0) && focus(view,true); }
export function martialFeatureInput(_verb,input) {
  return ['MARTIAL_ARTS','FLURRY_OF_BLOWS'].every(key=>!Object.hasOwn(input?.featureNames??{},key));
}
export function martialDecision(view,verb,input) {
  if(!martialFeatureInput(verb,input)) return false;
  const order=verb==='REACT' ? input?.martial : input?.order;
  if(verb==='REACT' && Object.hasOwn(input ?? {},'martial')) return exact(input,'accept,martial') && input.accept===true
    && martialReaction(order) && actor(view) && view.battle.reaction && stock(view,'REACTION',1) && view.battle.legal.includes(order);
  if(verb!=='BATTLE' || !martialOrder(order)) return true;
  if(!exact(input,'order') || !ordinary(view) || !view.battle.legal.includes(order)) return false;
  const split=order.indexOf(':'),key=split<0?order:order.slice(0,split);
  if(Boolean(view.battle.members)!==(split>=0)) return false;
  if(split>=0 && !view.battle.members.some(member=>member.id===order.slice(split+1) && !member.down && member.id!==view.seat)) return false;
  if(key.startsWith('ART_')) return stock(view,'ACTION',1);
  if(key.startsWith('FOLLOW_')) return remaining(view);
  return stock(view,'BONUS_ACTION',1) && (key.startsWith('BONUS_') || focus(view));
}
export function validateMartialView(view) {
  if(!martialFeatureInput(null,view) || Array.isArray(view.featureOptions) && view.featureOptions.some(key=>['MARTIAL_ARTS','FLURRY_OF_BLOWS'].includes(key)))throw Error('INVALID_RESPONSE');
  const battle=view.battle;
  if(!battle) return;
  if(Object.hasOwn(battle,'flurryRemaining') && !remaining(view)) throw Error('INVALID_RESPONSE');
  for(const order of battle.legal ?? []) {
    if(martialOrder(order) && !martialDecision(view,'BATTLE',{order})
      || martialReaction(order) && !martialDecision(view,'REACT',{accept:true,martial:order})) throw Error('INVALID_RESPONSE');
  }
}
