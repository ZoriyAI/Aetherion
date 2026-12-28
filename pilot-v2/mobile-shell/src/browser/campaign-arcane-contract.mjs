// Short-rest recovery is an explicit allocation. The server owns the budget and slots.
const exact = (v,keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join(',') === keys;
const positive = n => Number.isSafeInteger(n) && n > 0;
const circle = key => typeof key === 'string' && /^[1-5]$/.test(key);
export function arcaneFinishInput(input) {
  if (exact(input,'')) return true;
  if (!exact(input,'recover') || !input.recover || typeof input.recover !== 'object' || Array.isArray(input.recover)) return false;
  const entries = Object.entries(input.recover);
  return entries.length > 0 && entries.every(([key,count]) => circle(key) && positive(count) && count <= 9);
}
export function arcaneDecision(view,verb,input) {
  if (verb !== 'REST_FINISH') return true;
  if (!view?.rest || !arcaneFinishInput(input)) return false;
  if (!input.recover) return true;
  const offer = view.rest.arcane;
  if (!offer || !validArcane(view,offer)) return false;
  let cost = 0;
  for (const [key,count] of Object.entries(input.recover)) {
    const slot = offer.slots.find(slot => slot.circle === Number(key));
    if (!slot || count > slot.used) return false;
    cost += Number(key) * count;
  }
  return cost <= offer.budget;
}
function validArcane(view,offer) {
  const wizard = view.phase === 'PLAY' && view.company?.heroes?.find(hero => hero.seat === view.seat)?.basis === 'WIZARD';
  if (!wizard || !view.sheet || !exact(offer,'budget,slots') || !positive(offer.budget) || offer.budget > 9
    || !Array.isArray(offer.slots) || !offer.slots.length || !Array.isArray(view.runtime?.slots)
    || view.runtime.slots.some(slot => !slot || !positive(slot.circle) || !Number.isSafeInteger(slot.used) || slot.used < 0)) return false;
  const used = view.runtime.slots.filter(slot => slot.used > 0 && slot.circle <= Math.min(5,offer.budget));
  return offer.slots.length === used.length && new Set(offer.slots.map(slot => slot?.circle)).size === offer.slots.length
    && offer.slots.every(slot => exact(slot,'circle,used') && positive(slot.circle) && slot.circle <= Math.min(5,offer.budget)
      && positive(slot.used) && slot.used <= 9 && used.some(row => row.circle === slot.circle && row.used === slot.used));
}
export function validateArcaneView(view) {
  if (view.rest && Object.hasOwn(view.rest,'arcane') && !validArcane(view,view.rest.arcane)) throw Error('INVALID_RESPONSE');
}
