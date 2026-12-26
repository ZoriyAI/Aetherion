// HTTP and operation recovery only. Kotlin owns every campaign transition.
export const campaignVerbs = ['CREATE','EDIT','UNDO','REJECT','ACCEPT','SPEAK','PASS','REVEAL','CANCEL','SHEET','ROLL','CONFIRM','REST_SPEND','REST_FINISH','BATTLE','NPC_STEP','REACT','CONTINUE'];
export function operationId(random = globalThis.crypto) {
  return Array.from(random.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2,'0')).join('');
}
const emptyInput = value => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0;
const rallyInput = value => value && typeof value === 'object' && !Array.isArray(value)
  && (value.join === false && Object.keys(value).sort().join(',') === 'join'
    || value.join === true && [30,35].includes(value.speed) && Object.keys(value).sort().join(',') === 'join,speed');
const validGameId = value => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
export function commandFor(view, verb, input, starter, operation = operationId(), gameId = null) {
  if (!campaignVerbs.includes(verb)) throw Error('INVALID_COMMAND');
  if (verb === 'CONTINUE' && (view?.phase !== 'PLAY' || !emptyInput(input))) throw Error('INVALID_COMMAND');
  if (verb === 'CONFIRM' && Object.hasOwn(input,'opponents')) {
    const group = view?.activity?.group;
    if (!group || ![30,35].includes(input.speed) || Object.keys(input).sort().join(',') !== 'opponents,speed'
      || !Array.isArray(input.opponents) || input.opponents[0] !== group.primary
      || input.opponents.some(id => id !== group.primary && !group.options.some(option => option.id === id))
      || new Set(input.opponents).size !== input.opponents.length
      || !group.invitees.length && input.opponents.length < 2) throw Error('INVALID_COMMAND');
  }
  if (gameId !== null && !validGameId(gameId)) throw Error('INVALID_COMMAND');
  return {operation, expected:view?.revision ?? 0, seat:view?.seat ?? starter, verb, input, ...(gameId === null ? {} : {gameId})};
}
export function validateRecovery(value) {
  if (value === null) return null;
  const keys = ['operation','expected','seat','verb','input',...(Object.hasOwn(value ?? {},'gameId') ? ['gameId'] : [])];
  if (!value || Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value,key))
    || !/^[0-9a-f]{32}$/.test(value.operation) || !Number.isSafeInteger(value.expected) || value.expected < 0
    || !/^p[1-4]$/.test(value.seat) || !campaignVerbs.includes(value.verb)
    || Object.hasOwn(value,'gameId') && !validGameId(value.gameId)
    || !value.input || typeof value.input !== 'object' || Array.isArray(value.input)
    || value.verb === 'CONTINUE' && !emptyInput(value.input)) throw Error('INVALID_RECOVERY');
  return value;
}
export function validateCampaignView(view) {
  if (view === null) return null;
  if (!view || !Number.isSafeInteger(view.revision) || view.revision < 1 || !/^p[1-4]$/.test(view.seat)
    || !['DRAFT','REJECTED','PLAY','HANDOFF'].includes(view.phase)) throw Error('INVALID_RESPONSE');
  if (view.phase === 'HANDOFF') {
    if (Object.keys(view).sort().join(',') !== 'phase,revision,seat') throw Error('INVALID_RESPONSE');
  } else if (!view.company || !Array.isArray(view.company.heroes) || !view.company.heroes.some(hero => hero.seat === view.seat)) {
    throw Error('INVALID_RESPONSE');
  }
  if (['DRAFT','PLAY'].includes(view.phase) && !view.world) throw Error('INVALID_RESPONSE');
  validateContent(view);
  validateSceneAdditions(view);
  validateGroupView(view);
  return view;
}
function validateContent(view) {
  if (view.phase === 'HANDOFF') return;
  const {company,world} = view;
  if (company.heroes.length < 1 || company.heroes.length > 4 || typeof company.premise !== 'string'
    || !company.heroes.some(hero => hero.seat === company.starter)
    || company.heroes.some((hero,i) => hero.seat !== 'p' + (i + 1) || typeof hero.character !== 'string')) throw Error('INVALID_RESPONSE');
  if (view.phase === 'REJECTED') return;
  if (['place','person','need','opening','central','side'].some(key => typeof world[key] !== 'string')) throw Error('INVALID_RESPONSE');
  if (view.phase === 'DRAFT') return;
  if (!Array.isArray(view.recent) || !view.decisions || typeof view.decisions !== 'object') throw Error('INVALID_RESPONSE');
  validateRuntimeView(view);
  validateWeaponView(view);
  if (view.answer) validateNarration(view.answer);
  for (const event of view.recent) { validateNarration(event.gm); validateLine(event.hero); }
  if (view.pending) validateLine(view.pending);
  if (view.plan && (typeof view.plan.skill !== 'string' || typeof view.plan.ability !== 'string'
    || !Number.isSafeInteger(view.plan.dc) || typeof view.plan.onSuccess !== 'string'
    || typeof view.plan.onFailure !== 'string')) throw Error('INVALID_RESPONSE');
}
function validateSceneAdditions(view) {
  const {people,activity,battle,canPrepareCure,preparedCureWounds} = view;
  if (people !== undefined && (!['DRAFT','PLAY'].includes(view.phase) || !Array.isArray(people)
    || people.length < 1 || people.length > 3 || people.some(person => !person
      || Object.keys(person).sort().join(',') !== 'down,need,person,wounded'
      || typeof person.person !== 'string' || !person.person.trim() || typeof person.need !== 'string'
      || typeof person.down !== 'boolean' || typeof person.wounded !== 'boolean')
    || people[0].person !== view.world.person || people[0].need !== view.world.need)) throw Error('INVALID_RESPONSE');
  const named = value => typeof value === 'string' && value.trim() && (!people || people.some(person => person.person === value));
  for (const target of [activity?.kind === 'DUEL' ? activity : null,battle]) {
    if (target && (target.person !== undefined && !named(target.person)
      || (people?.length > 1 && target.person === undefined))) throw Error('INVALID_RESPONSE');
  }
  if (activity && activity.kind !== 'DUEL' && activity.person != null) throw Error('INVALID_RESPONSE');
  for (const value of [canPrepareCure,preparedCureWounds]) {
    if (value !== undefined && (view.phase !== 'PLAY' || typeof value !== 'boolean')) throw Error('INVALID_RESPONSE');
  }
  if (canPrepareCure === true && view.sheet) throw Error('INVALID_RESPONSE');
  if (battle?.healed != null && (!Number.isSafeInteger(battle.healed) || battle.healed < 0)) throw Error('INVALID_RESPONSE');
}
function validateRuntimeView(view) {
  const {runtime,activity,rest,battle} = view;
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const count = value => value && integer(value.left) && integer(value.maximum) && value.left <= value.maximum;
  if (runtime && (!integer(runtime.currentHp) || !integer(runtime.maxHp) || runtime.currentHp > runtime.maxHp
    || !integer(runtime.tempHp) || !runtime.death || !integer(runtime.death.successes) || !integer(runtime.death.failures)
    || typeof runtime.death.stable !== 'boolean' || typeof runtime.death.dead !== 'boolean'
    || !Array.isArray(runtime.conditions) || runtime.conditions.some(key => !conditionNames.includes(key))
    || !integer(runtime.exhaustion) || !Array.isArray(runtime.slots) || runtime.slots.some(slot => !integer(slot.circle)
      || !integer(slot.used) || !integer(slot.maximum) || slot.used > slot.maximum || !integer(slot.shortRestRecovery))
    || !(runtime.concentration === null || typeof runtime.concentration === 'string')
    || !Array.isArray(runtime.resources) || runtime.resources.some(pool => !count(pool) || !poolNames.includes(pool.pool))
    || !Number.isFinite(runtime.movementLeft) || runtime.movementLeft < 0 || !Array.isArray(runtime.availableHitDice)
    || runtime.availableHitDice.some(sides => ![4,6,8,10,12,20,100].includes(sides))
    || !(runtime.lastLongRest === null || integer(runtime.lastLongRest)))) throw Error('INVALID_RESPONSE');
  if (activity && !['SHORT','LONG','DUEL'].includes(activity.kind)) throw Error('INVALID_RESPONSE');
  if (rest && (typeof rest.canSpend !== 'boolean' || !integer(rest.healed)
    || !(rest.face == null || integer(rest.face)))) throw Error('INVALID_RESPONSE');
  if (battle && (!/^p[1-4]$|^npc$/.test(battle.next) || typeof battle.reaction !== 'boolean'
    || typeof battle.ended !== 'boolean' || !integer(battle.round) || !Number.isFinite(battle.distance) || battle.distance < 0
    || typeof battle.canAct !== 'boolean' || typeof battle.canMove !== 'boolean'
    || !(battle.hit == null || typeof battle.hit === 'boolean') || !(battle.damage == null || integer(battle.damage))
    || !Array.isArray(battle.dice) || battle.dice.some(face => !integer(face)) || !Array.isArray(battle.legal)
    || battle.legal.some(order => !battleOrders.includes(order) && !targetOrder(order))
    || battle.ended && !battleOutcomes.includes(battle.outcome))) throw Error('INVALID_RESPONSE');
}
const residentIds = ['resident:opening','resident:second','resident:third'];
function targetOrder(value) {
  return typeof value === 'string' && /^(STRIKE|WEAPON|APPROACH|RETREAT|CURE):(p[1-4]|resident:(opening|second|third))$/.test(value);
}
function validateGroupView(view) {
  const {activity,battle,rally,company,people} = view;
  const names = new Map(company?.heroes.map(hero => [hero.seat,hero.character]) ?? []);
  for (const [index,person] of (people ?? (view.world ? [view.world] : [])).entries()) names.set(residentIds[index],person.person);
  const group = activity?.group;
  if (group !== undefined) {
    if (view.phase !== 'PLAY' || activity.kind !== 'DUEL' || !group
      || Object.keys(group).sort().join(',') !== 'invitees,options,primary'
      || !residentIds.includes(group.primary) || !names.has(group.primary)
      || names.get(group.primary) !== (activity.person ?? view.world.person)
      || !Array.isArray(group.options) || group.options.some(option => !option
        || Object.keys(option).sort().join(',') !== 'id,name'
        || !residentIds.includes(option.id) || option.id === group.primary || names.get(option.id) !== option.name)
      || new Set(group.options.map(option => option.id)).size !== group.options.length
      || !Array.isArray(group.invitees) || group.invitees.some(seat => seat === view.seat || !company.heroes.some(hero => hero.seat === seat))
      || new Set(group.invitees).size !== group.invitees.length) throw Error('INVALID_RESPONSE');
  }
  if (rally !== undefined && (view.phase !== 'PLAY' || !rally
    || Object.keys(rally).sort().join(',') !== 'opponents,starter'
    || rally.starter === view.seat || !company.heroes.some(hero => hero.seat === rally.starter)
    || !Array.isArray(rally.opponents) || !rally.opponents.length
    || rally.opponents.some(name => typeof name !== 'string' || !name.trim() || !residentIds.some(id => names.get(id) === name))
    || new Set(rally.opponents).size !== rally.opponents.length
    || activity || battle || view.rest || view.plan)) throw Error('INVALID_RESPONSE');
  if (!battle) return;
  const grouped = battle.members !== undefined || battle.acting !== undefined;
  if (grouped && (view.phase !== 'PLAY' || !Array.isArray(battle.members) || !battle.members.length
    || battle.members.some(member => !member || Object.keys(member).sort().join(',') !== 'down,id,name,x,y'
      || !names.has(member.id) || names.get(member.id) !== member.name
      || !Number.isSafeInteger(member.x) || !Number.isSafeInteger(member.y) || typeof member.down !== 'boolean')
    || new Set(battle.members.map(member => member.id)).size !== battle.members.length
    || !battle.members.some(member => member.id === battle.acting)
    || (battle.next === 'npc' ? !residentIds.includes(battle.acting) : battle.acting !== battle.next)
    || battle.next !== 'npc' && !battle.members.some(member => member.id === battle.next))) throw Error('INVALID_RESPONSE');
  for (const order of battle.legal) {
    if (targetOrder(order) && (!grouped || !battle.members.some(member => member.id === order.slice(order.indexOf(':') + 1)))) throw Error('INVALID_RESPONSE');
  }
}
function validateWeaponView({weaponOptions, equippedWeapon}) {
  const identity = value => typeof value === 'string' && /^weapon:[a-z]+(?:-[a-z]+)*$/.test(value);
  if (weaponOptions !== undefined && (!Array.isArray(weaponOptions)
    || weaponOptions.some(option => !option || !identity(option.id) || typeof option.finesse !== 'boolean')
    || new Set(weaponOptions.map(option => option.id)).size !== weaponOptions.length)) throw Error('INVALID_RESPONSE');
  if (equippedWeapon == null) return;
  const option = weaponOptions?.find(option => option.id === equippedWeapon.id);
  if (!option || !['STR','DEX'].includes(equippedWeapon.ability) || equippedWeapon.ability === 'DEX' && !option.finesse
    || typeof equippedWeapon.instanceId !== 'string' || !equippedWeapon.instanceId) throw Error('INVALID_RESPONSE');
}
const conditionNames = ['BLINDED','CHARMED','DEAFENED','EXHAUSTION','FRIGHTENED','GRAPPLED','INCAPACITATED','INVISIBLE','PARALYZED','PETRIFIED','POISONED','PRONE','RESTRAINED','STUNNED','UNCONSCIOUS'];
const poolNames = ['ACTION','BONUS_ACTION','REACTION','SPELL_SLOT','FOCUS','RAGE','CHANNEL_DIVINITY'];
const battleOrders = ['STRIKE','WEAPON','ACCEPT_WEAPON','APPROACH','RETREAT','DISENGAGE','END_TURN','ACCEPT','DECLINE','DEATH_SAVE','TRUCE','STAND','CONCENTRATION_SAVE','CURE_SELF'];
const battleOutcomes = ['NPC_DOWN','TRUCE','HERO_DEAD','HERO_STABLE'];
function validateNarration(value) {
  if (!value || !['ASK','RULE','ANSWER','SCENE'].includes(value.kind) || typeof value.reply !== 'string'
    || typeof value.development !== 'string') throw Error('INVALID_RESPONSE');
}
function validateLine(value) {
  if (!value || !/^p[1-4]$/.test(value.seat) || typeof value.words !== 'string'
    || !['FREE','QUESTION','FOLLOW','DECLINE'].includes(value.kind)) throw Error('INVALID_RESPONSE');
}
export async function campaignRequest(input = {}, fetcher = globalThis.fetch, signal) {
  return (await campaignResponse(input,fetcher,signal)).view;
}
async function campaignResponse(input, fetcher, signal) {
  const response = await fetcher('/api/campaign', {method:'POST', credentials:'same-origin', cache:'no-store',
    headers:{'Content-Type':'application/json','X-Preview':'1'}, body:JSON.stringify(input), signal});
  if (!response.ok) throw Error(String(response.status));
  const result = await response.json();
  if (!result || result.status !== response.status || !Object.hasOwn(result,'view') || input.operation && result.view === null) throw Error('INVALID_RESPONSE');
  if (Object.hasOwn(result,'gameId') && (!validGameId(result.gameId) || result.view === null)
    || Object.hasOwn(input,'gameId') && result.gameId !== input.gameId) throw Error('INVALID_RESPONSE');
  return {...result,view:validateCampaignView(result.view)};
}

export class CampaignClient {
  constructor({fetcher = globalThis.fetch, storage, changed = () => {}, random = globalThis.crypto, timeoutMs = 520000} = {}) {
    this.fetcher = fetcher;
    this.storage = storage;
    this.changed = changed;
    this.random = random;
    this.timeoutMs = timeoutMs;
    this.view = null;
    this.loaded = false;
    this.busy = false;
    this.fault = null;
    this.pending = null;
    this.gameId = null;
    this.storageFault = false;
    try { this.pending = validateRecovery(JSON.parse(storage?.getItem('p2campaignOperation') ?? 'null')); }
    catch { this.storageFault = true; }
    this.gameId = this.pending?.gameId ?? null;
  }
  persist() {
    try { this.storage?.setItem('p2campaignOperation', JSON.stringify(this.pending)); }
    catch { this.storageFault = true; }
  }
  async resume() {
    if (this.busy) return false;
    return this.perform({});
  }
  async command(verb, input = {}, starter) {
    if (this.busy || this.pending || !this.loaded || this.fault) return false;
    if (this.view?.phase === 'HANDOFF' && (verb !== 'REVEAL' || !emptyInput(input))) return false;
    if (this.view?.rally && verb !== 'CONTINUE' && (verb !== 'CONFIRM' || !rallyInput(input))) return false;
    const pending = commandFor(this.view, verb, input, starter, operationId(this.random), this.gameId);
    this.pending = pending;
    this.persist();
    return this.perform(this.pending);
  }
  async retry() {
    if (this.busy) return false;
    if (this.pending && (!this.loaded || !this.pending.gameId)) {
      const pending = this.pending;
      if (!await this.resume()) return false;
      if (this.pending !== pending) return true;
    }
    return this.perform(this.pending ?? {});
  }
  async perform(body) {
    this.busy = true;
    this.fault = null;
    this.changed(this);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const result = await campaignResponse(body, this.fetcher, controller.signal);
      this.adopt(result.view,result.gameId ?? null);
      this.loaded = true;
      if (body.operation) { this.pending = null; this.persist(); }
      return true;
    } catch (error) {
      this.fault = error.message;
      if (error.message === 'INVALID_RESPONSE') this.loaded = false;
      if (['400','403','409'].includes(error.message) && body.operation) {
        this.pending = null;
        this.persist();
      }
      if (error.message === '409') await this.refreshAfterConflict(controller.signal);
      return false;
    } finally {
      clearTimeout(timeout);
      this.busy = false;
      this.changed(this);
    }
  }
  adopt(view, gameId = null) {
    if (this.gameId !== null && gameId !== this.gameId) throw Error('INVALID_RESPONSE');
    const previous = this.view;
    if (previous && (!view || view.revision < previous.revision
      || view.revision === previous.revision && (view.seat !== previous.seat || view.phase !== previous.phase))) {
      throw Error('INVALID_RESPONSE');
    }
    this.gameId = gameId;
    this.view = view;
    if (this.isPendingStale(view)) { this.pending = null; this.persist(); }
    else if (view?.phase === 'HANDOFF') this.persist();
  }
  isPendingStale(view) {
    if (!this.pending) return false;
    if ((this.pending.gameId ?? null) !== this.gameId) return true;
    const {expected,seat,verb,input} = this.pending;
    if (!view) return verb !== 'CREATE' || expected !== 0;
    if (view.seat !== seat || view.revision !== expected) return true;
    if (verb === 'CONTINUE' && view.phase !== 'PLAY') return true;
    if (view.phase === 'HANDOFF') return verb !== 'REVEAL' || Object.keys(input).length !== 0;
    return verb === 'REVEAL';
  }
  async refreshAfterConflict(signal) {
    try {
      const result = await campaignResponse({}, this.fetcher, signal);
      this.adopt(result.view,result.gameId ?? null);
      this.loaded = true;
    } catch (error) {
      this.loaded = false;
      this.fault = error.message;
    }
  }
}
