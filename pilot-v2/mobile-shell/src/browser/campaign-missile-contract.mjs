// Each offered order represents a complete, canonically sorted dart allocation.
export function missileOrder(order) {
  if (typeof order !== 'string') return null;
  const match = /^MAGIC_MISSILE:([1-9]):(.+)$/.exec(order);
  if (!match) return null;
  const circle = Number(match[1]), targets = match[2].split(',');
  if (targets.length !== circle + 2 || targets.some(id => !/^(p[1-4]|resident:(opening|second|third))$/.test(id))
    || targets.some((id,index) => index > 0 && targets[index - 1] > id)) return null;
  return {circle,targets};
}
export function missileSelection(orders,circle,targets) {
  if (!Number.isInteger(circle) || circle < 1 || circle > 9 || targets.length !== circle + 2 || targets.some(id => !id)) return null;
  const order = 'MAGIC_MISSILE:' + circle + ':' + [...targets].sort().join(',');
  return orders.includes(order) && missileOrder(order) ? order : null;
}
