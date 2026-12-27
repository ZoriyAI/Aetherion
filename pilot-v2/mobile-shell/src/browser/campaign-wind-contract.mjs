// ADR-0090: server-owned shared resource and deferred ability-check decision.
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const integer = value => Number.isSafeInteger(value);
const face = (value,sides) => integer(value) && value >= 1 && value <= sides;
const empty = value => exact(value,'');
export const mindInput = input => exact(input,'use') && typeof input.use === 'boolean';
export function windDecision(view,verb,input) {
  if (view?.tacticalMind) return view.phase === 'PLAY'
    && (verb === 'CONTINUE' && empty(input) || verb === 'TACTICAL_MIND' && mindInput(input));
  if (verb === 'TACTICAL_MIND') return false;
  if (verb === 'BATTLE' && input?.order === 'SECOND_WIND') return battleReady(view);
  return verb !== 'SECOND_WIND' || view?.canSecondWind === true && quiet(view) && ready(view) && empty(input);
}
function fighter(view) { return view.company?.heroes?.find(hero => hero.seat === view.seat)?.basis === 'FIGHTER'; }
function ready(view) {
  const runtime = view.runtime, pool = runtime?.resources?.find(pool => pool.pool === 'SECOND_WIND');
  return fighter(view) && view.sheet && pool?.maximum === 2 && pool.left > 0 && runtime.currentHp > 0
    && !runtime.death.dead && !runtime.conditions.some(key => ['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS'].includes(key));
}
function quiet(view) {
  return view.phase === 'PLAY' && !view.finale && !view.pending && !view.plan && !view.activity && !view.rest
    && !view.rally && !view.parley && !view.pack?.offer && (!view.battle || view.battle.ended);
}
function battleReady(view) {
  const battle = view?.battle;
  return view?.phase === 'PLAY' && ready(view) && !view.pending && !view.plan && battle && !battle.ended
    && !battle.reaction && battle.next === view.seat && battle.legal.includes('END_TURN')
    && !battle.legal.some(order => ['DEATH_SAVE','CONCENTRATION_SAVE'].includes(order));
}
export function validateWindView(view) {
  const pools = Array.isArray(view.runtime?.resources) ? view.runtime.resources.filter(pool => pool.pool === 'SECOND_WIND') : [];
  if (pools.length > 1 || pools.some(pool => view.phase !== 'PLAY' || !fighter(view) || pool.maximum !== 2)) throw Error('INVALID_RESPONSE');
  if (Object.hasOwn(view,'canSecondWind') && (view.canSecondWind !== true || !quiet(view) || !ready(view))) throw Error('INVALID_RESPONSE');
  if (view.battle?.legal.includes('SECOND_WIND') && !battleReady(view)) throw Error('INVALID_RESPONSE');
  if (Object.hasOwn(view,'tacticalMind')) validateMind(view);
  if (Object.hasOwn(view,'windResult') && (pools.length !== 1 || !quiet(view) || view.mindResult || !fighter(view)
    || !exact(view.windResult,'face,healed') || !face(view.windResult.face,10)
    || !integer(view.windResult.healed) || view.windResult.healed < 0)) throw Error('INVALID_RESPONSE');
  if (Object.hasOwn(view,'mindResult')) validateMindResult(view);
}
function validateMind(view) {
  const mind = view.tacticalMind;
  if (view.phase !== 'PLAY' || !ready(view) || !view.pending || view.pending.seat !== view.seat || !view.plan
    || view.activity || view.rest || view.rally || view.parley || view.pack?.offer || view.battle && !view.battle.ended
    || view.lastRoll || view.windResult || view.mindResult || view.growth?.level === 1
    || !exact(mind,'dice,roll,total') || !face(mind.roll,20) || !Array.isArray(mind.dice)
    || ![1,2].includes(mind.dice.length) || mind.dice.some(value => !face(value,20)) || !mind.dice.includes(mind.roll)
    || !integer(mind.total) || mind.total >= view.plan.dc) throw Error('INVALID_RESPONSE');
}
function validateMindResult(view) {
  const result = view.mindResult, roll = view.lastRoll;
  if (!quiet(view) || !fighter(view) || !exact(result,'face,spent') || !face(result.face,10) || typeof result.spent !== 'boolean'
    || !exact(roll,'dc,dice,outcome,roll,success,total') || !face(roll.roll,20) || !integer(roll.total)
    || !integer(roll.dc) || typeof roll.outcome !== 'string' || typeof roll.success !== 'boolean'
    || result.spent !== roll.success || roll.success !== (roll.total >= roll.dc)
    || !Array.isArray(roll.dice) || ![2,3].includes(roll.dice.length) || roll.dice.at(-1) !== result.face
    || roll.dice.slice(0,-1).some(value => !face(value,20)) || !roll.dice.slice(0,-1).includes(roll.roll)) throw Error('INVALID_RESPONSE');
}
