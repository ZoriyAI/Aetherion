// ADR-0096/0097: validate projected Monk Focus; Kotlin owns costs and persistence.
const exact=value=>value && typeof value==='object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',')==='left,maximum,pool';
/** Optional stock supports legacy free choices; available/spent require one valid pool. */
export function focusStock(view,usage='optional') {
  const resources=view?.runtime?.resources;
  const pools=Array.isArray(resources)?resources.filter(pool=>pool?.pool==='FOCUS'):[];
  if(pools.length===0) return usage==='optional';
  if(pools.length!==1) return false;
  const pool=pools[0],level=view?.growth?.level;
  return view?.phase==='PLAY' && Boolean(view.sheet)
    && view.company?.heroes?.find(hero=>hero.seat===view.seat)?.basis==='MONK'
    && Number.isSafeInteger(level) && level>=2 && exact(pool) && pool.maximum===level
    && Number.isSafeInteger(pool.left) && pool.left>=0 && pool.left<=pool.maximum
    && (usage==='optional' || usage==='available' && pool.left>0 || usage==='spent' && pool.left<pool.maximum);
}
