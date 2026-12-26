const weaponIdentity = value => typeof value === 'string' && /^weapon:[a-z]+(?:-[a-z]+)*$/.test(value);
const instanceIdentity = value => typeof value === 'string' && Boolean(value.trim());
const masteryNames = ['SAP','VEX','SLOW','NICK','TOPPLE','PUSH'];
export function gearShape(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !instanceIdentity(input.instanceId)) return false;
  const keys = Object.keys(input).sort().join(',');
  if (['STOW','ACCEPT','DECLINE'].includes(input.action)) return keys === 'action,instanceId';
  if (input.action === 'EQUIP') return keys === 'ability,action,instanceId' && ['STR','DEX'].includes(input.ability);
  return input.action === 'OFFER' && keys === 'action,instanceId,to' && /^p[1-4]$/.test(input.to);
}
export function legalGear(view, input) {
  if (view?.phase !== 'PLAY' || !view.pack || !gearShape(input)) return false;
  if (view.pack.offer) return ['ACCEPT','DECLINE'].includes(input.action) && input.instanceId === view.pack.offer.instanceId;
  if (view.pending || view.activity || view.rest || view.rally || view.battle && !view.battle.ended) return false;
  const item = view.pack.items.find(item => item.instanceId === input.instanceId);
  if (!item) return false;
  if (input.action === 'STOW') return item.held;
  if (input.action === 'EQUIP') return input.ability === 'STR' || item.finesse;
  return input.action === 'OFFER' && view.pack.recipients.some(recipient => recipient.seat === input.to);
}
export function validateGearView(view) {
  const {pack} = view;
  if (pack === undefined) return;
  if (view.phase !== 'PLAY') throw Error('INVALID_RESPONSE');
  if (pack === null) return;
  if (!pack || Object.keys(pack).sort().join(',') !== 'items,offer,recipients' || !Array.isArray(pack.items)
    || pack.items.some(item => !item || Object.keys(item).sort().join(',') !== 'ability,finesse,held,id,instanceId'
      || !weaponIdentity(item.id) || !instanceIdentity(item.instanceId) || typeof item.finesse !== 'boolean'
      || typeof item.held !== 'boolean' || !['STR','DEX'].includes(item.ability) || item.ability === 'DEX' && !item.finesse)
    || new Set(pack.items.map(item => item.instanceId)).size !== pack.items.length
    || pack.items.filter(item => item.held).length > 1 || !Array.isArray(pack.recipients)
    || pack.recipients.some(recipient => !recipient || Object.keys(recipient).sort().join(',') !== 'name,seat'
      || recipient.seat === view.seat || !view.company.heroes.some(hero => hero.seat === recipient.seat && hero.character === recipient.name))
    || new Set(pack.recipients.map(recipient => recipient.seat)).size !== pack.recipients.length) throw Error('INVALID_RESPONSE');
  if (pack.offer !== null && (!pack.offer || Object.keys(pack.offer).sort().join(',') !== 'from,id,instanceId,name'
    || !instanceIdentity(pack.offer.instanceId) || !weaponIdentity(pack.offer.id) || pack.offer.from === view.seat
    || !view.company.heroes.some(hero => hero.seat === pack.offer.from && hero.character === pack.offer.name))) throw Error('INVALID_RESPONSE');
}
export function validateTrainingView(view) {
  const {training} = view;
  if (training === undefined || (view.phase === 'PLAY' && training === null)) return;
  if (view.phase !== 'PLAY' || !training || Object.keys(training).sort().join(',') !== 'limit,options,selected'
    || !Number.isSafeInteger(training.limit) || training.limit < 1 || !Array.isArray(training.options)
    || training.options.some(option => !option || Object.keys(option).sort().join(',') !== 'id,mastery'
      || !weaponIdentity(option.id) || !masteryNames.includes(option.mastery))
    || new Set(training.options.map(option => option.id)).size !== training.options.length
    || !Array.isArray(training.selected) || training.selected.length > training.limit
    || new Set(training.selected).size !== training.selected.length
    || training.selected.some(id => !training.options.some(option => option.id === id))) throw Error('INVALID_RESPONSE');
}
