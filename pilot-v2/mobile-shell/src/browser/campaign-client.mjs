// HTTP and operation recovery only. Kotlin owns every campaign transition.
export const campaignVerbs = ['CREATE','EDIT','UNDO','REJECT','ACCEPT','SPEAK','PASS','REVEAL','CANCEL','SHEET','ROLL'];
export function operationId(random = globalThis.crypto) {
  return Array.from(random.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2,'0')).join('');
}
export function commandFor(view, verb, input, starter, operation = operationId()) {
  if (!campaignVerbs.includes(verb)) throw Error('INVALID_COMMAND');
  return {operation, expected:view?.revision ?? 0, seat:view?.seat ?? starter, verb, input};
}
export function validateRecovery(value) {
  if (value === null) return null;
  const keys = ['operation','expected','seat','verb','input'];
  if (!value || Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value,key))
    || !/^[0-9a-f]{32}$/.test(value.operation) || !Number.isSafeInteger(value.expected) || value.expected < 0
    || !/^p[1-4]$/.test(value.seat) || !campaignVerbs.includes(value.verb)
    || !value.input || typeof value.input !== 'object' || Array.isArray(value.input)) throw Error('INVALID_RECOVERY');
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
  if (view.answer) validateNarration(view.answer);
  for (const event of view.recent) { validateNarration(event.gm); validateLine(event.hero); }
  if (view.pending) validateLine(view.pending);
  if (view.plan && (typeof view.plan.skill !== 'string' || typeof view.plan.ability !== 'string'
    || !Number.isSafeInteger(view.plan.dc) || typeof view.plan.onSuccess !== 'string'
    || typeof view.plan.onFailure !== 'string')) throw Error('INVALID_RESPONSE');
}
function validateNarration(value) {
  if (!value || !['ASK','RULE','ANSWER','SCENE'].includes(value.kind) || typeof value.reply !== 'string'
    || typeof value.development !== 'string') throw Error('INVALID_RESPONSE');
}
function validateLine(value) {
  if (!value || !/^p[1-4]$/.test(value.seat) || typeof value.words !== 'string'
    || !['FREE','QUESTION','FOLLOW','DECLINE'].includes(value.kind)) throw Error('INVALID_RESPONSE');
}
export async function campaignRequest(input = {}, fetcher = globalThis.fetch, signal) {
  const response = await fetcher('/api/campaign', {method:'POST', credentials:'same-origin', cache:'no-store',
    headers:{'Content-Type':'application/json','X-Preview':'1'}, body:JSON.stringify(input), signal});
  if (!response.ok) throw Error(String(response.status));
  const result = await response.json();
  if (!result || result.status !== response.status || !Object.hasOwn(result,'view') || input.operation && result.view === null) throw Error('INVALID_RESPONSE');
  return validateCampaignView(result.view);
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
    this.storageFault = false;
    try { this.pending = validateRecovery(JSON.parse(storage?.getItem('p2campaignOperation') ?? 'null')); }
    catch { this.storageFault = true; }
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
    this.pending = commandFor(this.view, verb, input, starter, operationId(this.random));
    this.persist();
    return this.perform(this.pending);
  }
  async retry() {
    if (this.busy) return false;
    return this.perform(this.pending ?? {});
  }
  async perform(body) {
    this.busy = true;
    this.fault = null;
    this.changed(this);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      this.view = await campaignRequest(body, this.fetcher, controller.signal);
      this.loaded = true;
      if (body.operation) { this.pending = null; this.persist(); }
      return true;
    } catch (error) {
      this.fault = error.message;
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
  async refreshAfterConflict(signal) {
    try {
      this.view = await campaignRequest({}, this.fetcher, signal);
      this.loaded = true;
    } catch (error) {
      this.loaded = false;
      this.fault = error.message;
    }
  }
}
