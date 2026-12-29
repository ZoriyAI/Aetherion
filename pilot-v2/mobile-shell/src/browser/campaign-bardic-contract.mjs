import {fontDecision,validateFont} from './campaign-font.mjs';
// The server supplies eligible recipients and owns the die, expiry and roll.
const exact = (v,keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join(',') === keys;
const seat = v => typeof v === 'string' && /^p[1-4]$/.test(v);
const sides = v => [6,8,10,12].includes(v);
export const bardicGrantInput = input => exact(input,'perceivableAndWithin60Feet,target')
  && seat(input.target) && input.perceivableAndWithin60Feet === true;
export const bardicDecisionInput = input => exact(input,'use') && typeof input.use === 'boolean';
export function bardicDecision(view,verb,input) {
  if (!fontDecision(view,verb,input)) return false;
  if (view?.bardicOffer) return validBardicOffer(view)
    && verb === 'BARDIC_DECISION' && bardicDecisionInput(input);
  if (verb === 'BARDIC_DECISION') return false;
  if (verb !== 'BARDIC_INSPIRATION') return true;
  return grantReady(view) && bardicGrantInput(input) && Array.isArray(view.canBardicTargets)
      && input.target !== view.seat && view.canBardicTargets.some(target => target.id === input.target
        && view.company.heroes.some(hero => hero.seat === target.id && hero.character === target.name));
}
function grantReady(view) {
  const runtime = view?.runtime;
  return view?.phase === 'PLAY' && !!view.sheet && view.company?.heroes?.find(hero => hero.seat === view.seat)?.basis === 'BARD'
    && runtime?.currentHp > 0 && runtime.death?.dead === false && Array.isArray(runtime.conditions)
    && !runtime.conditions.some(key => ['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS'].includes(key))
    && runtime.resources?.some(pool => pool.pool === 'BARDIC_INSPIRATION' && pool.left > 0)
    && !view.pending && !view.plan && !view.activity && !view.rest && !view.rally && !view.parley
    && !view.parleyMind && !view.tacticalMind && !view.pack?.offer && !view.finale
    && (!view.battle || view.battle.ended || !view.battle.reaction && !view.battle.sneak && view.battle.next === view.seat);
}
export function validateBardicView(view) {
  validateFont(view);
  const has = key => Object.hasOwn(view,key);
  const pools = view.runtime?.resources?.filter(pool => pool.pool === 'BARDIC_INSPIRATION') ?? [];
  const bard = view.company?.heroes?.find(hero => hero.seat === view.seat)?.basis === 'BARD';
  if (pools.length > 1 || pools.some(pool => view.phase !== 'PLAY' || !bard || !exact(pool,'left,maximum,pool')
    || !Number.isSafeInteger(pool.left) || !Number.isSafeInteger(pool.maximum) || pool.maximum < 1 || pool.left < 0 || pool.left > pool.maximum)) throw Error('INVALID_RESPONSE');
  if (has('canBardicTargets')) {
    const targets = view.canBardicTargets;
    if (!grantReady(view)
      || !Array.isArray(targets) || !targets.length || targets.some(target => !exact(target,'id,name')
        || !seat(target.id) || target.id === view.seat
        || !view.company.heroes.some(hero => hero.seat === target.id && hero.character === target.name))
      || new Set(targets.map(target => target.id)).size !== targets.length) throw Error('INVALID_RESPONSE');
  }
  const round = view.battle && !view.battle.ended ? view.battle.round : 1;
  const now = view.minute * 60 + (round - 1) * 6;
  const expiry = value => sides(value.sides) && (!view.growth || [6,8].includes(value.sides)) && Number.isSafeInteger(value.expiresAt)
    && Number.isSafeInteger(view.minute) && view.minute >= 0 && Number.isSafeInteger(round) && round >= 1
    && Number.isSafeInteger(now) && value.expiresAt > now && value.expiresAt <= now + 3600;
  if (has('bardicDie') && (view.phase !== 'PLAY' || !view.sheet || !exact(view.bardicDie,'expiresAt,sides')
    || !expiry(view.bardicDie))) throw Error('INVALID_RESPONSE');
  if (has('bardicGrant')) {
    const grant = view.bardicGrant;
    if (view.phase !== 'PLAY' || !view.sheet || !bard || !exact(grant,'expiresAt,sides,target') || !expiry(grant)
      || view.growth && grant.sides !== 6 && !(view.growth.level >= 5 && grant.sides === 8)
      || !seat(grant.target) || grant.target === view.seat
      || !view.company.heroes.some(hero => hero.seat === grant.target)) throw Error('INVALID_RESPONSE');
  }
  if (has('bardicOffer') && !validBardicOffer(view)) throw Error('INVALID_RESPONSE');
  if (has('bardicResult') && (view.phase !== 'PLAY' || !view.sheet || view.bardicOffer || view.bardicDie || !exact(view.bardicResult,'face,success')
    || !Number.isSafeInteger(view.bardicResult.face) || view.bardicResult.face < 1 || view.bardicResult.face > 12
    || typeof view.bardicResult.success !== 'boolean' || !view.lastRoll || view.lastRoll.success !== view.bardicResult.success
    || !Array.isArray(view.lastRoll.dice) || view.lastRoll.dice.at(-1) !== view.bardicResult.face)) throw Error('INVALID_RESPONSE');
}

function validOffer(offer,plan) {
  if (!exact(offer,'dice,roll,sides,total') || !sides(offer.sides) || !Number.isSafeInteger(offer.roll)
    || offer.roll < 1 || offer.roll > 20 || !Number.isSafeInteger(offer.total) || offer.total >= plan?.dc
    || !Array.isArray(offer.dice) || ![1,2,3].includes(offer.dice.length)) return false;
  // The server may include a prior Tactical Mind d10 after the d20 roll(s).
  return offer.dice.every(n => Number.isSafeInteger(n) && n >= 1 && n <= 20)
    && (offer.dice.slice(0,2).includes(offer.roll) || offer.dice.length === 1 && offer.dice[0] === offer.roll)
    && (offer.dice.length < 3 || offer.dice[2] <= 10);
}

function validBardicOffer(view) {
  const offer = view?.bardicOffer;
  if (view?.phase !== 'PLAY' || !view.sheet || !view.bardicDie || view.bardicDie.sides !== offer?.sides
    || view.lastRoll || view.tacticalMind || view.parleyMind) return false;
  if (offer?.kind === 'ATTACK') {
    return !!view.battle && !view.battle.ended && view.battle.next === view.seat
      && exact(offer,'dc,kind,roll,sides,total') && sides(offer.sides)
      && Number.isSafeInteger(offer.roll) && offer.roll >= 1 && offer.roll <= 19
      && Number.isSafeInteger(offer.total) && Number.isSafeInteger(offer.dc) && offer.dc > 0
      && (offer.roll === 1 || offer.total < offer.dc);
  }
  return !!view.pending && view.pending.seat === view.seat && !!view.plan
    && (!view.battle || view.battle.ended) && validOffer(offer,view.plan);
}
