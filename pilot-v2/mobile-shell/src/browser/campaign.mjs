import {CampaignClient} from './campaign-client.mjs';
import {renderCampaign} from './campaign-view.mjs';

export function startCampaign(document, host = globalThis) {
  const state = {locale:'RU',creation:{},edits:{},speech:{},transfer:{},sheets:{},gear:{},activityForm:{},finale:{},review:null};
  let storage;
  try {
    storage = host.sessionStorage;
    if (host.localStorage.getItem('p2locale') === 'EN') state.locale = 'EN';
  } catch { /* Session proceeds in memory; the client displays the recovery limitation. */ }
  let revision = null;
  let seat = null;
  const client = new CampaignClient({fetcher:host.fetch.bind(host),storage,random:host.crypto,changed:() => {
    const view = client.view;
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
    }
    const newPage = revision !== view?.revision;
    if (newPage) {
      state.review = null;
      state.edits = {};
      state.activityForm = {};
      state.gear = {};
      state.finale = {};
      revision = view?.revision;
    }
    seat = view?.seat ?? null;
    draw();
    if (newPage) document.getElementById('campaign-sheet').scrollTop = 0;
  }});
  if (!storage) client.storageFault = true;
  const draw = () => renderCampaign({document,state,client,draw,send});
  async function send(verb, input = {}, starter) {
    if (await client.command(verb,input,starter)) {
      if (['SPEAK','CANCEL','PASS'].includes(verb)) state.speech = {};
      if (verb === 'PASS') { state.sheets = {}; state.transfer = {}; }
      state.review = null;
      draw();
    }
  }
  bindCampaignWindow(document,host,state,client,draw);
  client.resume();
  return {client,state,draw};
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
