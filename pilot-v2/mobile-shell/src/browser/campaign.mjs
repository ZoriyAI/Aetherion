import {creationDraftRecovery} from './campaign-creation-draft.mjs';
import {CampaignClient} from './campaign-client.mjs';
import {renderCampaign} from './campaign-view.mjs';
import {tableVoice} from './campaign-voice.mjs';
import {createCampaignWaitingStatus} from './campaign-creation.mjs';
import {reportCampaignEvent} from './campaign-operation.mjs';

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
      state.growthStyle = null;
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
      state.growthStyle = null;
      revision = view?.revision;
    }
    seat = view?.seat ?? null;
    drafts.reconcile();
    creationDrafts.reconcile();
    draw();
    if (newPage) document.getElementById('campaign-sheet').scrollTop = 0;
  }});
  if (!storage) client.storageFault = true;
  const drafts = speechDraftRecovery(storage,client,state);
  const creationDrafts=creationDraftRecovery(storage,client,state,{scope:host.location?.href?.split(/[?#]/)[0],random:host.crypto});
  host.addEventListener('pagehide',()=>creationDrafts.save());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)creationDrafts.save();});
  const voice = tableVoice(document,host,client,state);
  const waitStatus = createCampaignWaitingStatus(document,host,client,state);
  const draw = () => {
    drafts.save();
    creationDrafts.save();
    voice?.cancel();
    renderCampaign({document,state,client,draw,send,waitStatus,saveSpeech:drafts.save,saveCreation:creationDrafts.save,clearCreation:creationDrafts.clear});
    if(!document.querySelector?.('.world-creation'))voice?.mount();
  };
  async function send(verb, input = {}, starter) {
    if (verb === 'CHECK_SPEECH') {
      const original=state.speech;
      const line=await client.checkSpeechForEdit();
      if (line) {
        const matches=sameLine(line,{seat:client.view?.seat,kind:original.kind??'FREE',
          words:original.words?.trim(),thread:['FOLLOW','DECLINE'].includes(original.kind)?original.thread:null});
        state.speech={kind:line.kind,words:matches?original.words:line.words,
          ...(['FOLLOW','DECLINE'].includes(line.kind)?{thread:line.thread}:{})};
        state.review=null;
        draw();
      }
      return;
    }
    if (verb === 'RETRY') {
      const repeated = client.pending?.verb;
      const retried = await (repeated==='SPEAK' ? waitStatus.run(()=>client.retry()) : client.retry());
      if (retried && repeated) voice?.announce(repeated);
      return;
    }
    if (verb === 'SPEAK' && state.locale === 'EN' && input.line?.kind === 'FREE'
      && client.view?.battle && !client.view.battle.ended) input = {...input,promptLocale:'EN'};
    const issue = () => client.command(verb,input,starter);
    if (await (verb==='SPEAK' ? waitStatus.run(issue) : issue())) {
      if(verb==='CREATE'){creationDrafts.clear();state.creation={};}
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

// Browser-only text recovery. A dispatched operation always owns recovery; this
// record never becomes a command and is read only after an exact canonical PLAY scope.
// Replies to a pending ASK/RULE stay memory-only, including review and read-only redraw.
function speechDraftRecovery(storage,client,state) {
  const key='p2campaignDraft';
  let saved=null,serialized;
  const ordinary=view=>view?.phase==='PLAY' && !(view.pending && ['ASK','RULE'].includes(view.answer?.kind));
  const failed=()=>{client.storageFault=true;reportCampaignEvent('STORAGE_FAILED');};
  const write=value=>{
    const next=JSON.stringify(value);
    if(next===serialized)return;
    try {storage?.setItem(key,next);serialized=next;}
    catch {failed();}
  };
  try {
    const raw=storage?.getItem(key)??'null';
    if(raw.length>8192)throw Error('INVALID_DRAFT');
    saved=JSON.parse(raw);
    if(saved!==null && !validSpeechDraft(saved))throw Error('INVALID_DRAFT');
    serialized=raw;
  } catch {saved=null;failed();write(null);}
  if(client.pending){saved=null;write(null);}
  const save=()=>{
    if(client.pending){saved=null;write(null);return;}
    if(!client.loaded || client.busy)return;
    const view=client.view,speech=state.speech;
    const candidate={gameId:client.gameId,seat:view?.seat,revision:view?.revision,
      speech:{kind:speech.kind??'FREE',words:speech.words??'',
        ...(['FOLLOW','DECLINE'].includes(speech.kind)&&speech.thread?{thread:speech.thread}:{})},
      review:Boolean(state.review && state.reviewRevision===view?.revision &&
        sameLine(state.review,{seat:view?.seat,kind:speech.kind??'FREE',words:speech.words?.trim(),
          thread:['FOLLOW','DECLINE'].includes(speech.kind)?speech.thread:null}))};
    write(ordinary(view) && validSpeechDraft(candidate)?candidate:null);
  };
  return {save,reconcile(){
    if(client.busy || !client.loaded || !saved)return;
    const candidate=saved; saved=null;
    const view=client.view;
    if(client.pending || !ordinary(view) || candidate.gameId!==client.gameId ||
      candidate.seat!==view.seat || candidate.revision!==view.revision){write(null);return;}
    state.speech={...candidate.speech};
    if(candidate.review){
      state.review={seat:view.seat,kind:state.speech.kind,words:state.speech.words.trim(),
        thread:['FOLLOW','DECLINE'].includes(state.speech.kind)?state.speech.thread:null};
      state.reviewRevision=view.revision;
    }
  }};
}

// Storage is untrusted. Accept bounded text and closed compose fields, never audio
// or an operation envelope. A missing FOLLOW target is still an editable draft.
function validSpeechDraft(value) {
  if(!value || Object.keys(value).sort().join(',')!=='gameId,review,revision,seat,speech' ||
    typeof value.gameId!=='string' || !/^[0-9a-f]{32}$/.test(value.gameId) ||
    !/^p[1-4]$/.test(value.seat) || !Number.isSafeInteger(value.revision) || value.revision<0 ||
    typeof value.review!=='boolean')return false;
  const speech=value.speech;
  return !!speech && !Array.isArray(speech) && Object.keys(speech).every(k=>['kind','words','thread'].includes(k)) &&
    ['FREE','QUESTION','FOLLOW','DECLINE'].includes(speech.kind) && typeof speech.words==='string' &&
    speech.words.length>0 && speech.words.length<=512 &&
    (!Object.hasOwn(speech,'thread') || ['FOLLOW','DECLINE'].includes(speech.kind) && ['CENTRAL','SIDE'].includes(speech.thread)) &&
    (!value.review || speech.words.trim().length>0 && (!['FOLLOW','DECLINE'].includes(speech.kind) || Boolean(speech.thread)));
}

function sameLine(left,right) {
  return left && right && ['seat','kind','words'].every(key => left[key] === right[key])
    && (left.thread ?? null) === (right.thread ?? null);
}

function captureSpeech(state,client) {
  const command = client.pending, draft = state.speech, line = command?.input.line;
  if (command?.verb !== 'CANCEL' && (command?.verb !== 'SPEAK' || !sameLine(line,{seat:client.view?.seat,kind:draft.kind ?? 'FREE',
    words:draft.words?.trim(),thread:['FOLLOW','DECLINE'].includes(draft.kind) ? draft.thread : null}))) return null;
  return {command,draft,signature:JSON.stringify(draft)};
}

function reconcileSpeech(state,client,attempt,acknowledged) {
  if (client.busy) return attempt ?? captureSpeech(state,client);
  if (!attempt) return null;
  const accepted = acknowledged?.operation === attempt.command.operation;
  if (!client.fault && accepted && state.speech === attempt.draft && JSON.stringify(state.speech) === attempt.signature) state.speech = {};
  return client.pending ? attempt : null;
}

// iOS can shrink and pan the visual viewport without resizing the layout viewport.
// Keep the active field inside the scrolling leaf. Native pinch zoom owns the page.
export function bindTableViewport(document,host) {
  const viewport=host.visualViewport,style=document.body?.style;
  if(!viewport?.addEventListener || !style?.setProperty || !host.requestAnimationFrame)return;
  let scheduled=false;
  const update=()=>{
    if(scheduled)return;
    scheduled=true;
    host.requestAnimationFrame(()=>{
      scheduled=false;
      if(Math.abs(viewport.scale-1)>.01 || host.innerHeight-viewport.height<85) {
        style.removeProperty('--table-height');style.removeProperty('--table-top');
        return;
      }
      style.setProperty('--table-height',Math.round(viewport.height)+'px');
      style.setProperty('--table-top',Math.max(0,Math.round(viewport.offsetTop))+'px');
      const sheet=document.getElementById('campaign-sheet'),field=document.activeElement;
      if(!sheet?.contains(field)||!['INPUT','TEXTAREA'].includes(field?.tagName))return;
      const box=sheet.getBoundingClientRect(),rect=field.getBoundingClientRect();
      if(rect.top<box.top+8 || rect.height>box.bottom-box.top-16)sheet.scrollTop+=rect.top-box.top-8;
      else if(rect.bottom>box.bottom-8)sheet.scrollTop+=rect.bottom-box.bottom+8;
    });
  };
  viewport.addEventListener('resize',update);
  viewport.addEventListener('scroll',update);
  host.addEventListener('resize',update);
  document.addEventListener('focusin',update);
  update();
}

function bindCampaignWindow(document, host, state, client, draw) {
  bindTableViewport(document,host);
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
