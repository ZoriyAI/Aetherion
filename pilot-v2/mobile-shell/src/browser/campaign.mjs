import {CampaignClient} from './campaign-client.mjs';
import {renderCampaign} from './campaign-view.mjs';
import {tableVoice} from './campaign-voice.mjs';

export function startCampaign(document, host = globalThis) {
  const state = {locale:'RU',creation:{},edits:{},speech:{},transfer:{},sheets:{},gear:{},activityForm:{},finale:{},review:null};
  const seats=document.body?.dataset?.startSeats;
  if (/^[1-4]$/.test(seats)) state.creation.count=seats;
  let storage;
  try {
    storage = host.sessionStorage;
    if (host.localStorage.getItem('p2locale') === 'EN') state.locale = 'EN';
  } catch { /* Session proceeds in memory; the client displays the recovery limitation. */ }
  let revision = null;
  let seat = null;
  let speechAttempt = null;
  const client = new CampaignClient({fetcher:host.fetch.bind(host),storage,random:host.crypto,changed:(_client,acknowledged) => {
    const view = client.view;
    speechAttempt = reconcileSpeech(state,client,speechAttempt,acknowledged);
    if (view?.phase === 'HANDOFF' || (seat !== null && seat !== view?.seat)) {
      state.speech = {};
      state.sheets = {};
      state.transfer = {};
      state.review = null;
      state.reviewRevision = null;
      state.edits = {};
      state.activityForm = {};
      state.gear = {};
      state.finale = {};
      state.hands = null;
      state.bardic = null;
      state.arcane = null; state.missile = null;
    }
    const newPage = revision !== view?.revision;
    if (newPage) {
      state.review = null;
      state.edits = {};
      state.activityForm = {};
      state.gear = {};
      state.finale = {};
      state.hands = null;
      state.bardic = null;
      state.arcane = null; state.missile = null;
      revision = view?.revision;
    }
    seat = view?.seat ?? null;
    draw();
    if (newPage) document.getElementById('campaign-sheet').scrollTop = 0;
  }});
  if (!storage) client.storageFault = true;
  const voice = tableVoice(document,host,client,state);
  const draw = () => {
    voice?.cancel();
    renderCampaign({document,state,client,draw,send});
    if(!document.querySelector?.('.world-creation'))voice?.mount();
  };
  async function send(verb, input = {}, starter) {
    if (verb === 'SPEAK' && state.locale === 'EN' && input.line?.kind === 'FREE'
      && client.view?.battle && !client.view.battle.ended) input = {...input,promptLocale:'EN'};
    if (await client.command(verb,input,starter)) {
      if (['CANCEL','PASS'].includes(verb)) state.speech = {};
      if (verb === 'PASS') { state.sheets = {}; state.transfer = {}; }
      state.review = null;
      draw();
      voice?.announce(verb);
    }
  }
  bindCampaignWindow(document,host,state,client,draw);
  client.resume();
  return {client,state,draw};
}

function sameLine(left,right) {
  return left && right && ['seat','kind','words'].every(key => left[key] === right[key])
    && (left.thread ?? null) === (right.thread ?? null);
}

function captureSpeech(state,client) {
  const command = client.pending, draft = state.speech, line = command?.input.line;
  if (command?.verb !== 'SPEAK' || !sameLine(line,{seat:client.view?.seat,kind:draft.kind ?? 'FREE',
    words:draft.words?.trim(),thread:['FOLLOW','DECLINE'].includes(draft.kind) ? draft.thread : null})) return null;
  return {command,draft,signature:JSON.stringify(draft)};
}

function reconcileSpeech(state,client,attempt,acknowledged) {
  if (client.busy) return attempt ?? captureSpeech(state,client);
  if (!attempt) return null;
  const accepted = acknowledged?.operation === attempt.command.operation;
  if (!client.fault && accepted && state.speech === attempt.draft && JSON.stringify(state.speech) === attempt.signature) state.speech = {};
  return client.pending ? attempt : null;
}

function bindCampaignWindow(document, host, state, client, draw) {
  document.getElementById('lang').onclick = () => {
    state.locale = state.locale === 'RU' ? 'EN' : 'RU';
    try { host.localStorage.setItem('p2locale',state.locale); }
    catch { /* Language remains available without persistence. */ }
    draw();
  };
  host.addEventListener('pageshow',event => { if (event.persisted) client.resume(); });
  document.addEventListener('visibilitychange',() => { if (!document.hidden) client.resume(); });
}

if (typeof document !== 'undefined') startCampaign(document);
