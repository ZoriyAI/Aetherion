import {CampaignCommandPolicy,emptyInput,battleInput,reactionOrder} from './campaign-command-policy.mjs';
import {CampaignAttempt,beforeAbort,requireTime,reportCampaignEvent} from './campaign-operation.mjs';
import {SpeechDelivery} from './campaign-speech-transport.mjs';
import {fontInput} from './campaign-font.mjs';
import {recklessFeatureInput} from './campaign-reckless-contract.mjs';
import {arcaneFinishInput} from './campaign-arcane-contract.mjs';
import {longRestStepInput} from './campaign-long-rest.mjs';
import {bardicGrantInput,bardicDecisionInput} from './campaign-bardic-contract.mjs';
import {martialFeatureInput} from './campaign-martial-contract.mjs';
import {handsInput} from './campaign-hands-contract.mjs';
import {mindInput} from './campaign-wind-contract.mjs';
import {growthInput} from './campaign-growth.mjs';
import {fightingStyleInput} from './campaign-style-contract.mjs';
import {readPersonalPage,resetPersonalPages,validatePersonalPages} from './campaign-personal-pages.mjs';
import {finaleInput} from './campaign-finale-contract.mjs';
import {workInput,workFields} from './campaign-work.mjs';
import {hireInput,hireFields} from './campaign-hire.mjs';
import {purchaseInput,purchaseFields,goldInput} from './campaign-purchase.mjs';
import {gearShape} from './campaign-gear-contract.mjs';
import {validateCampaignView,spellList,speechProjection,validSpeechInput,promptLocaleInput,heroGenderInput,worldLoreInput} from './campaign-validation.mjs';
export {validateCampaignView} from './campaign-validation.mjs';
// HTTP and operation recovery only. Kotlin owns every campaign transition.
export const campaignVerbs = ['CREATE','EDIT','UNDO','REJECT','ACCEPT','SPEAK','PASS','REVEAL','CANCEL','SHEET','ROLL','CONFIRM','REST_SPEND','REST_FINISH','REST_STEP','REST_RESUME','REST_STOP','WAIT_FOR_RECOVERY','BATTLE','NPC_STEP','REACT','CONTINUE','GEAR','FINALE','GROWTH','RAGE','EXTEND_RAGE','SECOND_WIND','TACTICAL_MIND','LAY_ON_HANDS','BARDIC_INSPIRATION','BARDIC_DECISION','FONT_OF_INSPIRATION'];
export function operationId(random = globalThis.crypto) {
  return Array.from(random.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2,'0')).join('');
}
const validGameId = value => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
const commandPolicy = new CampaignCommandPolicy(campaignVerbs);
export function commandFor(view, verb, input, starter, operation = operationId(), gameId = null) {
  if (!commandPolicy.allows(view,verb,input,'ENVELOPE')) throw Error('INVALID_COMMAND');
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
    || value.verb === 'SPEAK' && !validSpeechInput(value)
    || value.verb === 'BATTLE' && !battleInput(value.input)
    || value.verb === 'REACT' && reactionOrder(value.input) === null
    || value.verb === 'GROWTH' && !growthInput(value.input)
    || value.verb === 'FINALE' && !finaleInput(value.input)
    || value.verb === 'REST_FINISH' && !arcaneFinishInput(value.input)
    || value.verb === 'REST_STEP' && !longRestStepInput(value.input)
    || ['REST_RESUME','REST_STOP','WAIT_FOR_RECOVERY'].includes(value.verb) && !emptyInput(value.input)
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
function campaignResponse(input, fetcher, signal) {
  return beforeAbort(signal,()=>readCampaignResponse(input,fetcher,signal));
}
async function readCampaignResponse(input, fetcher, signal) {
  const response = await fetcher('/api/campaign', {method:'POST', credentials:'same-origin', cache:'no-store',
    headers:{'Content-Type':'application/json','X-Preview':'1'}, body:JSON.stringify(input), signal});
  requireTime(signal);
  if (!response.ok) throw Error(String(response.status));
  const result = await response.json();
  requireTime(signal);
  if (!result || result.status !== response.status || !Object.hasOwn(result,'view') || input.operation && result.view === null) throw Error('INVALID_RESPONSE');
  if (Object.hasOwn(result,'gameId') && (!validGameId(result.gameId) || result.view === null)
    || Object.hasOwn(input,'gameId') && result.gameId !== input.gameId) throw Error('INVALID_RESPONSE');
  const projection = speechProjection(input,result);
  const view = validateCampaignView(projection.view);
  validatePersonalPages(input,view);
  return {gameId:result.gameId,view,speechReceipt:projection.received};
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
    catch { this.storageFault = true; reportCampaignEvent('STORAGE_FAILED'); }
    this.gameId = this.pending?.gameId ?? null;
  }
  persist() {
    try { this.storage?.setItem('p2campaignOperation', JSON.stringify(this.pending)); }
    catch { this.storageFault = true; reportCampaignEvent('STORAGE_FAILED'); }
  }
  async activePage(page) { return readPersonalPage(this,'active',page,campaignResponse); }
  async servicePage(page) { return readPersonalPage(this,'service',page,campaignResponse); }
  async factPage(page) { return readPersonalPage(this,'fact',page,campaignResponse); }
  async chroniclePage(page) { return readPersonalPage(this,'chronicle',page,campaignResponse); }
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
    if (!commandPolicy.allows(this.view,verb,input)) return false;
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
  // ADR-0160: an explicit fresh read may release only an unchanged, unreceived SPEAK.
  async checkSpeechForEdit() {
    const pending=this.pending;
    if (this.busy || pending?.verb!=='SPEAK' || !pending.gameId) return null;
    const attempt=new CampaignAttempt(this);
    let acknowledged=null;
    this.fault=null;
    try {
      attempt.start();
      const snapshot=JSON.stringify(validateRecovery(pending));
      const {gameId,...checkSpeech}=JSON.parse(snapshot);
      const result=await campaignResponse({gameId,checkSpeech},this.fetcher,attempt.signal);
      requireTime(attempt.signal);
      if (this.pending!==pending || JSON.stringify(pending)!==snapshot) throw Error('SPEECH_CANCELLED');
      const view=result.view;
      if (!result.speechReceipt && (result.gameId!==gameId || view?.phase!=='PLAY'
        || view.seat!==pending.seat || view.revision!==pending.expected
        || !commandPolicy.allows(view,'SPEAK',pending.input))) throw Error('409');
      this.adopt(view,result.gameId);
      this.loaded=true;
      this.pending=null;
      this.persist();
      if (result.speechReceipt) { acknowledged=checkSpeech; return null; }
      reportCampaignEvent('SPEECH_EDIT');
      return {...pending.input.line};
    } catch (error) {
      this.fault=attempt.failure(error);
      if (this.fault==='INVALID_RESPONSE') this.loaded=false;
      return null;
    } finally { attempt.finish(acknowledged); }
  }
  async perform(body) {
    const attempt=new CampaignAttempt(this);
    this.fault = null;
    let acknowledged = null;
    try {
      attempt.start();
      const result=await new SpeechDelivery(this,body,attempt.signal,campaignResponse).deliver();
      requireTime(attempt.signal);
      this.adopt(result.view,result.gameId ?? null);
      this.loaded = true;
      if (result.unconfirmed) { this.fault='409'; return false; }
      if (body.operation || result.speechReceipt) {
        this.pending = null; this.persist(); acknowledged = body.operation ? body : body.checkSpeech;
      }
      return true;
    } catch (error) {
      this.fault = attempt.failure(error);
      if (this.fault === 'INVALID_RESPONSE') this.loaded = false;
      if (['400','403','409'].includes(this.fault) && body.operation) {
        this.pending = null;
        this.persist();
      }
      if (this.fault === '409') await this.refreshAfterConflict(attempt.signal);
      return false;
    } finally {
      attempt.finish(acknowledged);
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
    if (!view) return verb !== 'CREATE' || expected !== 0 || !commandPolicy.allows(view,verb,input);
    if (view.seat !== seat || view.revision !== expected) return true;
    return !commandPolicy.allows(view,verb,input);
  }
  async refreshAfterConflict(signal,current = () => true) {
    try {
      const result = await campaignResponse({}, this.fetcher, signal);
      requireTime(signal);
      if (!current()) return false;
      this.adopt(result.view,result.gameId ?? null);
      this.loaded = true;
      return true;
    } catch (error) {
      if (!current()) return false;
      this.loaded = false;
      this.fault = signal?.aborted ? 'TIMEOUT' : error?.message || 'REQUEST_FAILED';
      reportCampaignEvent(signal?.aborted?'TIMEOUT':'FAILED');
      return false;
    }
  }
}
