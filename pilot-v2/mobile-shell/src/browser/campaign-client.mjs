import {fontInput} from './campaign-font.mjs';
import {recklessDecision,recklessFeatureInput} from './campaign-reckless-contract.mjs';
import {rageDecision} from './campaign-rage-contract.mjs';
import {arcaneDecision,arcaneFinishInput} from './campaign-arcane-contract.mjs';
import {longRestDecision,longRestStepInput} from './campaign-long-rest.mjs';
import {bardicDecision,bardicGrantInput,bardicDecisionInput} from './campaign-bardic-contract.mjs';
import {martialDecision,martialReaction,martialFeatureInput} from './campaign-martial-contract.mjs'; import {mobilityDecision} from './campaign-mobility-contract.mjs';
import {handsDecision,handsInput} from './campaign-hands-contract.mjs'; import {sneakDecision} from './campaign-sneak.mjs';
import {windDecision,mindInput} from './campaign-wind-contract.mjs';
import {growthInput,growthDecision} from './campaign-growth.mjs';
import {fightingStyleInput,fightingStyleDecision} from './campaign-style-contract.mjs';
import {readPersonalPage,resetPersonalPages,validatePersonalPages} from './campaign-personal-pages.mjs';
import {finaleInput,finaleDecision} from './campaign-finale-contract.mjs';
import {workInput,workFields,legalWork,workDecision} from './campaign-work.mjs';
import {hireInput,hireFields,legalHire,hireDecision} from './campaign-hire.mjs';
import {parleyDecision} from './campaign-parley.mjs';
import {journeyActivity,journeyDecision} from './campaign-journey.mjs';
import {purchaseInput,purchaseFields,goldInput,legalPurchase} from './campaign-purchase.mjs';
import {gearShape,legalGear} from './campaign-gear-contract.mjs';
import {validateCampaignView,spellList,battleOrder,rebukeWindow,speechProjection,promptLocaleInput,promptLocaleDecision,heroGenderInput,worldLoreInput} from './campaign-validation.mjs';
export {validateCampaignView} from './campaign-validation.mjs';
// HTTP and operation recovery only. Kotlin owns every campaign transition.
export const campaignVerbs = ['CREATE','EDIT','UNDO','REJECT','ACCEPT','SPEAK','PASS','REVEAL','CANCEL','SHEET','ROLL','CONFIRM','REST_SPEND','REST_FINISH','REST_STEP','REST_RESUME','REST_STOP','BATTLE','NPC_STEP','REACT','CONTINUE','GEAR','FINALE','GROWTH','RAGE','EXTEND_RAGE','SECOND_WIND','TACTICAL_MIND','LAY_ON_HANDS','BARDIC_INSPIRATION','BARDIC_DECISION','FONT_OF_INSPIRATION'];
export function operationId(random = globalThis.crypto) {
  return Array.from(random.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2,'0')).join('');
}
const emptyInput = value => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0;
const rallyInput = value => value && typeof value === 'object' && !Array.isArray(value)
  && (value.join === false && Object.keys(value).sort().join(',') === 'join'
    || value.join === true && [30,35].includes(value.speed) && Object.keys(value).sort().join(',') === 'join,speed');
const validGameId = value => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
const objectInput = value => value && typeof value === 'object' && !Array.isArray(value);
const battleInput = value => objectInput(value) && Object.keys(value).join(',') === 'order'
  && battleOrder(value.order) && !value.order.startsWith('ACCEPT') && !['DECLINE','HELLISH_REBUKE','DECLINE_REBUKE'].includes(value.order);
function reactionOrder(value) {
  if (!objectInput(value) || typeof value.accept !== 'boolean') return null;
  const keys = Object.keys(value).sort().join(',');
  if (keys === 'accept,spell') return value.spell === 'spell:hellish-rebuke' ? (value.accept ? 'HELLISH_REBUKE' : 'DECLINE_REBUKE') : null;
  if (keys === 'accept,martial') return value.accept && martialReaction(value.martial) ? value.martial : null;
  if (keys === 'accept') return value.accept ? 'ACCEPT' : 'DECLINE';
  if (!value.accept || value.weapon !== true) return null;
  const twoHands = Object.hasOwn(value,'twoHands');
  const mastery = Object.hasOwn(value,'mastery');
  if (twoHands && value.twoHands !== true || mastery && !(twoHands ? ['SAP','TOPPLE'] : ['SAP','VEX','SLOW','TOPPLE']).includes(value.mastery)
    || keys !== ['accept',...(mastery ? ['mastery'] : []),...(twoHands ? ['twoHands'] : []),'weapon'].join(',')) return null;
  return 'ACCEPT_' + (mastery ? value.mastery : 'WEAPON') + (twoHands ? '_2H' : '');
}
function legalBattleCommand(view,verb,input) {
  if (!recklessDecision(view,verb,input) || !rageDecision(view,verb,input) || !martialDecision(view,verb,input) || !sneakDecision(view,verb,input) || !mobilityDecision(view,verb,input)) return false;
  if (!['BATTLE','REACT'].includes(verb)) return true;
  const battle = view?.battle;
  if (view?.phase !== 'PLAY' || !battle || battle.ended || battle.next !== view.seat) return false;
  if (verb === 'BATTLE') return !battle.reaction && battleInput(input) && battle.legal.includes(input.order);
  const order = reactionOrder(input);
  if (Object.hasOwn(input ?? {},'spell') && !rebukeWindow(view)) return false;
  return battle.reaction && order !== null && battle.legal.includes(order);
}
export function commandFor(view, verb, input, starter, operation = operationId(), gameId = null) {
  if (!heroGenderInput(verb,input) || !worldLoreInput(verb,input) || !fightingStyleDecision(view,verb,input)) throw Error('INVALID_COMMAND');
  if (!longRestDecision(view,verb,input) || !arcaneDecision(view,verb,input) || !bardicDecision(view,verb,input) || !campaignVerbs.includes(verb) || !promptLocaleDecision(view,verb,input) || !handsDecision(view,verb,input) || !windDecision(view,verb,input) || !legalBattleCommand(view,verb,input) || !growthDecision(view,verb,input) || !finaleDecision(view,verb,input)
    || journeyActivity(view) && !journeyDecision(verb,input)) throw Error('INVALID_COMMAND');
  if (view?.activity?.kind === 'WORK' && !workDecision(view,verb,input)) throw Error('INVALID_COMMAND');
  if (verb === 'CONFIRM' && workFields(input) && !legalWork(view,input)) throw Error('INVALID_COMMAND');
  if (view?.activity?.kind === 'HIRE' && !hireDecision(view,verb,input)) throw Error('INVALID_COMMAND');
  if (verb === 'CONFIRM' && hireFields(input) && !legalHire(view,input)) throw Error('INVALID_COMMAND');
  if (view?.parley && !parleyDecision(verb,input)) throw Error('INVALID_COMMAND');
  if (verb === 'CONFIRM' && (view?.activity?.kind === 'BUY' || !hireFields(input) && purchaseFields(input)) && !legalPurchase(view,input)) throw Error('INVALID_COMMAND');
  if (verb === 'SHEET' && (!goldInput(input) || ['classGold','backgroundGold'].some(key => Object.hasOwn(input,key)) && (view?.phase !== 'PLAY' || view.sheet || !view.startingGold))) throw Error('INVALID_COMMAND');
  if (verb === 'CONTINUE' && (view?.phase !== 'PLAY' || !emptyInput(input))) throw Error('INVALID_COMMAND');
  if (verb === 'CONFIRM' && Object.hasOwn(input,'opponents')) {
    const group = view?.activity?.group;
    if (!group || ![30,35].includes(input.speed) || Object.keys(input).sort().join(',') !== 'opponents,speed'
      || !Array.isArray(input.opponents) || input.opponents[0] !== group.primary
      || input.opponents.some(id => id !== group.primary && !group.options.some(option => option.id === id))
      || new Set(input.opponents).size !== input.opponents.length
      || !group.invitees.length && input.opponents.length < 2) throw Error('INVALID_COMMAND');
  }
  if (verb === 'SHEET' && Object.hasOwn(input,'spells') && (view?.phase !== 'PLAY' || view.sheet
    || !spellList(input.spells) || !input.spells.length
    || input.spells.some(id => !view.spellOptions?.includes(id)))) throw Error('INVALID_COMMAND');
  if (verb === 'GEAR' && !legalGear(view,input)) throw Error('INVALID_COMMAND');
  if (view?.pack?.offer && verb !== 'CONTINUE' && (verb !== 'GEAR' || !legalGear(view,input))) throw Error('INVALID_COMMAND');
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
    || !value.input || typeof value.input !== 'object' || Array.isArray(value.input) || !promptLocaleInput(value.verb,value.input)
    || !heroGenderInput(value.verb,value.input)
    || !worldLoreInput(value.verb,value.input)
    || !fightingStyleInput(value.verb,value.input) || !recklessFeatureInput(value.verb,value.input) || !martialFeatureInput(value.verb,value.input)
    || value.verb === 'BATTLE' && !battleInput(value.input)
    || value.verb === 'REACT' && reactionOrder(value.input) === null
    || value.verb === 'GROWTH' && !growthInput(value.input)
    || value.verb === 'FINALE' && !finaleInput(value.input)
    || value.verb === 'REST_FINISH' && !arcaneFinishInput(value.input)
    || value.verb === 'REST_STEP' && !longRestStepInput(value.input)
    || ['REST_RESUME','REST_STOP'].includes(value.verb) && !emptyInput(value.input)
    || value.verb === 'BARDIC_INSPIRATION' && !bardicGrantInput(value.input)
    || value.verb === 'FONT_OF_INSPIRATION' && !fontInput(value.input)
    || value.verb === 'BARDIC_DECISION' && !bardicDecisionInput(value.input)
    || value.verb === 'LAY_ON_HANDS' && !handsInput(value.input)
    || value.verb === 'TACTICAL_MIND' && !mindInput(value.input)
    || ['CONTINUE','CANCEL','RAGE','EXTEND_RAGE','SECOND_WIND'].includes(value.verb) && !emptyInput(value.input)
    || value.verb === 'CONFIRM' && workFields(value.input) && !workInput(value.input)
    || value.verb === 'CONFIRM' && (hireFields(value.input) ? !hireInput(value.input) : purchaseFields(value.input) && !purchaseInput(value.input))
    || value.verb === 'SHEET' && !goldInput(value.input)
    || value.verb === 'GEAR' && !gearShape(value.input)
    || value.verb === 'SHEET' && Object.hasOwn(value.input,'spells') && (!spellList(value.input.spells) || !value.input.spells.length)) throw Error('INVALID_RECOVERY');
  return value;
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
  const projection = speechProjection(input,result);
  const view = validateCampaignView(projection.view);
  validatePersonalPages(input,view);
  return {...result,view,speechReceipt:projection.received};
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
    resetPersonalPages(this,null,null);
    try { this.pending = validateRecovery(JSON.parse(storage?.getItem('p2campaignOperation') ?? 'null')); }
    catch { this.storageFault = true; }
    this.gameId = this.pending?.gameId ?? null;
  }
  persist() {
    try { this.storage?.setItem('p2campaignOperation', JSON.stringify(this.pending)); }
    catch { this.storageFault = true; }
  }
  async activePage(page) { return readPersonalPage(this,'active',page,campaignResponse); }
  async servicePage(page) { return readPersonalPage(this,'service',page,campaignResponse); }
  async factPage(page) { return readPersonalPage(this,'fact',page,campaignResponse); }
  async resume() {
    if (this.busy) return false;
    if (this.pending?.verb === 'SPEAK' && this.pending.gameId) {
      const {gameId,...checkSpeech} = this.pending;
      return this.perform({gameId,checkSpeech});
    }
    return this.perform({});
  }
  async command(verb, input = {}, starter) {
    if (this.busy || this.pending || !this.loaded || this.fault) return false;
    if (!fightingStyleDecision(this.view,verb,input)) return false;
    if (!arcaneDecision(this.view,verb,input) || !bardicDecision(this.view,verb,input) || !promptLocaleDecision(this.view,verb,input) || !handsDecision(this.view,verb,input) || !windDecision(this.view,verb,input) || !legalBattleCommand(this.view,verb,input) || !growthDecision(this.view,verb,input) || !finaleDecision(this.view,verb,input)) return false;
    if (this.view?.activity?.kind === 'WORK' && !workDecision(this.view,verb,input)) return false;
    if (this.view?.activity?.kind === 'HIRE' && !hireDecision(this.view,verb,input)) return false;
    if (this.view?.parley && !parleyDecision(verb,input)) return false;
    if (journeyActivity(this.view) && !journeyDecision(verb,input)) return false;
    if (this.view?.phase === 'HANDOFF' && (verb !== 'REVEAL' || !emptyInput(input))) return false;
    if (this.view?.activity?.kind === 'BUY' && !(['CONTINUE','CANCEL'].includes(verb) && emptyInput(input) || verb === 'CONFIRM' && legalPurchase(this.view,input))) return false;
    if (this.view?.rally && verb !== 'CONTINUE' && (verb !== 'CONFIRM' || !rallyInput(input))) return false;
    if (this.view?.pack?.offer && verb !== 'CONTINUE' && (verb !== 'GEAR' || !legalGear(this.view,input))) return false;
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
    let acknowledged = null;
    try {
      const result = await campaignResponse(body, this.fetcher, controller.signal);
      this.adopt(result.view,result.gameId ?? null);
      this.loaded = true;
      if (body.operation || result.speechReceipt) {
        this.pending = null; this.persist(); acknowledged = body.operation ? body : body.checkSpeech;
      }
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
      this.changed(this,acknowledged);
    }
  }
  adopt(view, gameId = null) {
    if (this.gameId !== null && gameId !== this.gameId) throw Error('INVALID_RESPONSE');
    const previous = this.view;
    if (previous && (!view || view.revision < previous.revision
      || view.revision === previous.revision && (view.seat !== previous.seat || view.phase !== previous.phase))) {
      throw Error('INVALID_RESPONSE');
    }
    resetPersonalPages(this,previous,view);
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
    if (!fightingStyleDecision(view,verb,input)) return true;
    if (!arcaneDecision(view,verb,input) || !bardicDecision(view,verb,input) || !promptLocaleDecision(view,verb,input) || !handsDecision(view,verb,input) || !windDecision(view,verb,input) || !legalBattleCommand(view,verb,input) || !growthDecision(view,verb,input) || !finaleDecision(view,verb,input)) return true;
    if (view.activity?.kind === 'WORK' && !workDecision(view,verb,input)) return true;
    if (verb === 'CONFIRM' && workFields(input) && !legalWork(view,input)) return true;
    if (view.activity?.kind === 'HIRE' && !hireDecision(view,verb,input)) return true;
    if (verb === 'CONFIRM' && hireFields(input) && !legalHire(view,input)) return true;
    if (view.parley && !parleyDecision(verb,input)) return true;
    if (journeyActivity(view) && !journeyDecision(verb,input)) return true;
    if (verb === 'CONFIRM' && (view.activity?.kind === 'BUY' || !hireFields(input) && purchaseFields(input)) && !legalPurchase(view,input)) return true;
    if (verb === 'SHEET' && ['classGold','backgroundGold'].some(key => Object.hasOwn(input,key)) && (view.phase !== 'PLAY' || view.sheet || !view.startingGold)) return true;
    if (verb === 'CONTINUE' && view.phase !== 'PLAY') return true;
    if (view.phase === 'HANDOFF') return verb !== 'REVEAL' || Object.keys(input).length !== 0;
    return verb === 'REVEAL';
  }
  async refreshAfterConflict(signal,current = () => true) {
    try {
      const result = await campaignResponse({}, this.fetcher, signal);
      if (!current()) return false;
      this.adopt(result.view,result.gameId ?? null);
      this.loaded = true;
      return true;
    } catch (error) {
      if (!current()) return false;
      this.loaded = false;
      this.fault = error.message;
      return false;
    }
  }
}
