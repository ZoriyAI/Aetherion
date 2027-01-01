import {audioOperations} from './campaign-voice-audio.mjs';
import {voiceWords} from './campaign-voice-words.mjs';
import {voicePreferences} from './campaign-voice-preferences.mjs';

import {actionSpeech,hasAttackNarration,sharedScene} from './campaign-appearance.mjs';

function canRead(view,locale) {
  if (!view || !['DRAFT','PLAY'].includes(view.phase)) return false;
  if (view.finale) return view.finale.stage==='CLOSED' && view.finale.memories.length>0;
  if (view.battle?.rebuke) return false;
  if (view.battle?.rebukeResult || hasAttackNarration(view)) return !!actionSpeech(view,locale);
  if (view.battle && !view.answer) return false;
  if (view.phase==='DRAFT') return Boolean(view.world?.opening);
  if (!view.answer) return Boolean(view.recent?.length ? sharedScene(view) : view.world?.opening);
  if (view.ruleAnswer) return true;
  const last = view.recent?.at(-1)?.gm;
  return last?.kind==='SCENE' && view.answer.kind==='SCENE'
    && view.answer.reply===last.reply && view.answer.development===last.development;
}

function element(parent,tag,text='') {
  const el=parent.ownerDocument.createElement(tag);
  el.textContent=text;
  parent.append(el);
  return el;
}

function controls(parent, name) {
  const box=element(parent,'div');
  box.className='voice-controls';
  const button=element(box,'button');
  button.type='button';
  button.dataset.voiceAction=name;
  const status=element(box,'span');
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');
  return {box,button,status};
}

// A similar sounding word can be mistaken for a character name. Only the player edits it.
function reviewNames(box,input,words,valid,view,start,finish) {
  if (view?.phase!=='PLAY' || input.name!=='words') return;
  const names=[...(view.company?.heroes??[]).map(hero=>hero.character),
    ...(view.people??[view.world]).map(person=>person?.person)];
  const text=input.value, spoken=text.slice(start,finish).toLowerCase();
  const choices=[];
  for (const name of new Set(names)) {
    if (!name || name.length>32) continue;
    const key=name.toLowerCase();
    let at=spoken.indexOf(key);
    while (at>=0) {
      const end=at+key.length;
      if (!/[\p{L}\p{N}_’-]/u.test((spoken[at-1]??'')+(spoken[end]??''))) choices.push({name,at,end});
      at=spoken.indexOf(key,end);
    }
  }
  const buttons=choices.sort((a,b)=>a.at-b.at||b.end-a.end).slice(0,3).map(({name,at,end})=>{
    const button=element(box,'button',words.checkName+' · '+name);
    button.type='button';
    button.dataset.voiceAction='check-name';
    button.onclick=()=>{
      if (!valid() || !input.isConnected || input.value!==text || button.hidden) return;
      input.focus();
      input.setSelectionRange(start+at,start+end);
    };
    return button;
  });
  return ()=>{for(const button of buttons){button.hidden=true;button.remove?.();}};
}

// A retake shares the series seed; a normal recording starts a new series.
function receiveDictation(editor,attempt,text) {
  const {input}=editor;
  if (!editor.editable() || input.value!==attempt.original || editor.version!==attempt.stamp
    || attempt.series && editor.receipt!==attempt.series) return 'micChanged';
  const {original,prefix,suffix}=attempt.series??attempt;
  const next=suffix===undefined?[prefix,text].filter(Boolean).join(' '):prefix+text+suffix;
  if (input.maxLength>=0 && next.length>input.maxLength) return 'micLong';
  input.value=next;
  input.dispatchEvent(new Event('input',{bubbles:true}));
  if (!editor.editable() || input.value!==next) return 'micChanged';
  const current=editor.receipt={original,prefix,suffix,next};
  dictationActions(editor,current);
  return 'micReady';
}

function dictationActions(editor,current) {
  const {input,box,words,view,undo,retake}=editor;
  const owned=()=>editor.receipt===current;
  const valid=()=>owned() && editor.editable() && input.value===current.next;
  undo.hidden=retake.hidden=false;
  undo.onclick=()=>{
    if (!owned()) return;
    if (undo.hidden || undo.disabled || !valid()) return editor.clear();
    editor.clear();input.value=current.original;
    input.dispatchEvent(new Event('input',{bubbles:true}));
  };
  retake.onclick=()=>{
    if (!owned() || retake.hidden || retake.disabled) return;
    if (!valid()) return editor.clear();
    editor.recordAgain(current);
  };
  const start=current.prefix.length+(current.suffix===undefined&&current.prefix?1:0);
  const finish=current.next.length-(current.suffix?.length??0);
  editor.clearNames=reviewNames(box,input,words,valid,view,start,finish)??(()=>{});
}

function dictationEditor(input,box,words,valid,view,recordAgain,clearReady) {
  const undo=element(box,'button',words.micUndo),retake=element(box,'button',words.micRetake),form=input.form;
  undo.type=retake.type='button';undo.dataset.voiceAction='undo';retake.dataset.voiceAction='retake';
  const editor={input,box,words,view,undo,retake,recordAgain,receipt:null,version:0,clearNames:()=>{}};
  editor.clear=()=>{editor.version++;editor.receipt=null;undo.hidden=retake.hidden=true;editor.clearNames();editor.clearNames=()=>{};clearReady();};
  editor.editable=()=>valid() && input.isConnected && input.form===form && !input.disabled
    && !input.readOnly && !input.hidden && !input.matches?.(':disabled')
    && !input.closest?.('[hidden],[inert],[aria-busy="true"]');
  // Capture the selected range before permission or transcription can move focus.
  editor.begin=series=>{
    const original=input.value,start=input.selectionStart,end=input.selectionEnd;
    const selected=Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end>start&&end<=original.length;
    return {original,stamp:++editor.version,series,prefix:selected?original.slice(0,start):original.trim(),
      suffix:selected?original.slice(end):undefined};
  };
  editor.receive=(attempt,text)=>receiveDictation(editor,attempt,text);
  editor.dispose=()=>{editor.clear();input.removeEventListener?.('input',editor.clear);};
  editor.clear();input.addEventListener('input',editor.clear);
  return editor;
}

// The paper scrolls independently of the bottom actions. Reveal only the newly
// inserted corrections, without focusing the field or opening the keyboard.
function revealCorrections({box,undo,retake}) {
  const sheet=box.closest?.('#campaign-sheet');
  if (!sheet || undo.hidden || retake.hidden) return;
  const viewport=sheet.getBoundingClientRect();
  const first=undo.getBoundingClientRect(),last=retake.getBoundingClientRect();
  const bottom=Math.max(first.bottom,last.bottom);
  if (bottom>viewport.bottom) sheet.scrollTop+=Math.ceil(bottom-viewport.bottom)+12;
}

function microphone(input, audio, headers, words, valid, view) {
  const {box,button,status}=controls(input.form,'record');
  input.parentElement.after(box);
  let phase;
  const editor=dictationEditor(input,box,words,valid,view,series=>record(series),()=>{
    if (phase==='micReady') update('');
  });
  const abort=element(box,'button',words.micCancel);
  abort.type='button';
  abort.onclick=audio.cancel;
  const update=key=>{
    phase=key;
    button.textContent=key==='micLive'?words.micEnd:words.micStart;
    button.disabled=key==='micWaiting'||key==='micDecode';
    editor.retake.disabled=['micWaiting','micLive','micDecode'].includes(key);
    abort.hidden=!['micWaiting','micLive','micDecode'].includes(key);
    status.textContent=key?words[key]:'';
    if (key==='micReady' && editor.editable()) revealCorrections(editor);
  };
  update('');
  function record(series=null) {
    if (!editor.editable() || ['micWaiting','micDecode'].includes(phase)) return;
    if (phase==='micLive') return series?undefined:audio.stop();
    const attempt=editor.begin(series);
    audio.record(headers,update,text=>editor.receive(attempt,text));
  }
  button.onclick=()=>record();
  return {box,clear:editor.clear,dispose:editor.dispose};
}

function voiceChoice(box,audio,words,prefs,locale) {
  const label=element(box,'label',words.voiceChoice);
  const select=element(label,'select');
  select.name='voice-variant';
  for (const [value,text] of [['first',words.voiceFirst],['second',words.voiceSecond]]) {
    const option=element(select,'option',text);
    option.value=value;
  }
  select.value=prefs.variant(locale);
  select.onchange=()=>{ audio.cancel();prefs.choose(locale,select.value); };
}

function speaker(sheet, audio, headers, words, prefs, locale, sample=false) {
  const {box,button,status}=controls(sheet,sample?'sample':'play');
  voiceChoice(box,audio,words,prefs,locale);
  const anchor=sheet.querySelector('#rebuke-result') ?? sheet.querySelector('.current-scene') ?? sheet.querySelector('h2');
  if (anchor) anchor.after(box); else sheet.prepend(box);
  const label=sample?null:element(box,'label');
  const check=label?element(label,'input'):null;
  if (check) {check.type='checkbox';check.checked=prefs.auto;label.append(words.voiceAuto);}
  let playing=false;
  const update=key=>{
    playing=key==='voiceLoad'||key==='voicePlaying';
    status.textContent=key ? words[sample && key==='voiceBlocked'?'voiceSampleBlocked':key] : '';
    button.textContent=playing?words.voiceStop:sample?words.voiceSample:words.voicePlay;
  };
  update('');
  const read=()=>audio[sample?'sample':'play']({...headers,'X-Voice-Variant':prefs.variant(locale)},update);
  button.onclick=()=>playing?audio.cancel():read();
  if (check) check.onchange=()=>{
    prefs.auto=check.checked;
    if (!check.checked) return audio.cancel();
    if (!playing) read();
  };
  return read;
}

export function tableVoice(document,host,client,state) {
  const mode=document.body?.dataset?.voice;
  if (!['local','dictation'].includes(mode)) return null;
  const audio=audioOperations(host);
  const prefs=voicePreferences(host);
  let read=null,generation=0,microphones=[];
  const cancel=()=>{generation++;audio.cancel();for(const mic of microphones)mic.clear();};
  host.addEventListener('pagehide',cancel);
  document.addEventListener('visibilitychange',()=>{ if(document.hidden) cancel(); });
  function mount() {
    cancel();
    for(const mic of microphones){mic.dispose();mic.box.hidden=true;mic.box.remove?.();}
    microphones=[];read=null;
    const view=client.view;
    if (document.hidden || !client.loaded || client.busy || view?.phase==='HANDOFF' || state.review) return;
    if (view && (client.pending || client.fault)) return;
    const words=voiceWords[state.locale], sheet=document.getElementById('campaign-sheet');
    const identity=()=>[client.gameId,client.view?.phase,client.view?.revision,client.view?.seat,state.locale].join('/');
    const stamp=generation,key=identity();
    const valid=()=>stamp===generation && !document.hidden && client.loaded && !client.busy && !client.pending
      && !client.fault && !state.review && client.view===view && identity()===key;
    const headers={'X-Table-View':[client.gameId??'-',view?.revision??0,view?.seat??'-'].join('/'),
      'X-Speech-Locale':state.locale==='RU'?'ru-RU':'en-US'};
    for (const field of sheet.querySelectorAll('textarea[name=premise],textarea[name=words]')) {
      if (mode==='local') microphones.push(microphone(field,audio,headers,words,valid,view));
      else {
        const hint=element(field.form,'small',words.dictation);
        hint.className='voice-note';
        field.parentElement.after(hint);
      }
    }
    if (!view) speaker(sheet,audio,headers,words,prefs,state.locale,true);
    else if (canRead(view,state.locale)) read=speaker(sheet,audio,headers,words,prefs,state.locale);
    else if (view?.answer && view.phase==='PLAY' && !view.finale && !view.battle?.rebuke && !view.battle?.rebukeResult) {
      element(sheet,'small',words.voicePublic).className='voice-note';
    }
  }
  return {cancel,mount,announce(verb) {
    const normal=['CREATE','EDIT','SPEAK','ROLL','FINALE'].includes(verb);
    const rebuke=client.view?.battle?.rebukeResult;
    if (prefs.auto && !document.hidden && (rebuke ? verb==='REACT' : normal || (hasAttackNarration(client.view) && verb!=='RESUME'))) read?.();
  }};
}
