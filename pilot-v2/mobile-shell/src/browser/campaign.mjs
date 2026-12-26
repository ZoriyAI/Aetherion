import {CampaignClient} from './campaign-client.mjs';
import {renderCampaign} from './campaign-view.mjs';

export function startCampaign(document, host = globalThis) {
  const state = {locale:'RU',creation:{},edits:{},speech:{},transfer:{},sheets:{},activityForm:{},review:null};
  let storage;
  try {
    storage = host.sessionStorage;
    if (host.localStorage.getItem('p2locale') === 'EN') state.locale = 'EN';
  } catch { /* Session proceeds in memory; the client displays the recovery limitation. */ }
  let revision = null;
  const client = new CampaignClient({fetcher:host.fetch.bind(host),storage,random:host.crypto,changed:() => {
    if (revision !== client.view?.revision) {
      state.review = null;
      state.edits = {};
      state.activityForm = {};
      revision = client.view?.revision;
    }
    draw();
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
