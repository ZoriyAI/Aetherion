// ADR-0094: explicit player allocation; Kotlin remains authoritative for effects.
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const integer = value => Number.isSafeInteger(value) && value >= 0;
const targetId = value => typeof value === 'string' && /^(p[1-4]|resident:(opening|second|third))$/.test(value);
export const handsInput = input => exact(input,'cleanse,points,target') && targetId(input.target)
  && integer(input.points) && typeof input.cleanse === 'boolean' && integer(handsCost(input)) && handsCost(input) > 0;
export const handsCost = input => input.points + (input.cleanse ? 5 : 0);
const maximum = (view,value) => [5,10].includes(value) || value === 15 && view.growth?.level === 3 || value === 20 && view.growth?.level === 4 || value === 25 && view.growth?.level === 5;
const paladin = view => view?.company?.heroes?.find(hero => hero.seat === view.seat)?.basis === 'PALADIN';
function available(view) {
  const runtime = view?.runtime, battle = view?.battle;
  return view?.phase === 'PLAY' && paladin(view) && view.sheet && runtime?.currentHp > 0 && !runtime.death.dead
    && !runtime.conditions.some(key => ['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS'].includes(key))
    && !view.finale && !view.pending && !view.plan && !view.activity && !view.rest && !view.rally && !view.parley
    && !view.parleyMind && !view.tacticalMind && !view.pack?.offer
    && (!battle || battle.ended || !battle.reaction && !battle.sneak && battle.next === view.seat
      && battle.legal.includes('END_TURN') && !battle.legal.some(key => ['DEATH_SAVE','CONCENTRATION_SAVE'].includes(key)));
}
export function handsDecision(view,verb,input) {
  if (verb !== 'LAY_ON_HANDS') return true;
  const offer = view?.layOnHands;
  return !!offer && available(view) && validOffer(view,view.runtime.resources.filter(pool => pool.pool === 'LAY_ON_HANDS'))
    && handsInput(input) && handsCost(input) <= offer.left
    && offer.targets.some(target => target.id === input.target);
}
export function validateHandsView(view) {
  const pools = view.runtime?.resources?.filter(pool => pool.pool === 'LAY_ON_HANDS') ?? [];
  if (pools.length > 1 || pools.some(pool => view.phase !== 'PLAY' || !paladin(view)
    || !exact(pool,'left,maximum,pool') || !maximum(view,pool.maximum))) throw Error('INVALID_RESPONSE');
  if (Object.hasOwn(view,'layOnHands') && !validOffer(view,pools)) throw Error('INVALID_RESPONSE');
  if (Object.hasOwn(view,'handsResult')) {
    const result = view.handsResult;
    if (view.phase !== 'PLAY' || !paladin(view) || !view.sheet || !exact(result,'cleansed,healed,spent,target')
      || typeof result.target !== 'string' || !result.target.trim() || !targetNames(view).includes(result.target)
      || !integer(result.healed) || !integer(result.spent) || result.spent < 1 || result.spent > (pools[0]?.maximum ?? 15)
      || typeof result.cleansed !== 'boolean' || result.healed > result.spent - (result.cleansed ? 5 : 0)) throw Error('INVALID_RESPONSE');
  }
}
function targetNames(view) {
  return [...(view.company?.heroes?.map(hero => hero.character) ?? []),...(view.people ?? (view.world ? [view.world] : [])).map(person => person.person)];
}
function validOffer(view,pools) {
  const offer = view.layOnHands;
  const names = new Map(view.company?.heroes?.map(hero => [hero.seat,hero.character]) ?? []);
  (view.people ?? (view.world ? [view.world] : [])).forEach((person,index) => names.set(['resident:opening','resident:second','resident:third'][index],person.person));
  return !(!available(view) || !exact(offer,'inCombat,left,maximum,targets') || !integer(offer.left)
    || !maximum(view,offer.maximum) || offer.left > offer.maximum || typeof offer.inCombat !== 'boolean'
    || offer.inCombat !== Boolean(view.battle && !view.battle.ended) || pools.length !== 1
    || pools[0].left !== offer.left || pools[0].maximum !== offer.maximum
    || !Array.isArray(offer.targets) || offer.targets.length < 1 || offer.targets.some(target => !exact(target,'id,name')
      || !targetId(target.id) || typeof target.name !== 'string' || !target.name.trim() || names.get(target.id) !== target.name)
    || new Set(offer.targets.map(target => target.id)).size !== offer.targets.length);
}
