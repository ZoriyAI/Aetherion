const $ = id => document.getElementById(id);
const strings = JSON.parse($('words').textContent);
const turn = $('turn');
let lang = navigator.language.startsWith('ru') ? 'RU' : 'EN';
let display = {phase:'WAIT'};
let generation = 0;
let outstanding;
const tabs = typeof BroadcastChannel === 'function' ? new BroadcastChannel('aetherion-table') : null;

function t(id, values={}) {
  return strings[lang]['UI.'+id].replace(/\{(\w+)\}/g, (_,name) => String(values[name]));
}
function node(tag, id, text, parent=turn) {
  const el = document.createElement(tag);
  el.id = id;
  el.textContent = text;
  parent.append(el);
  return el;
}
function button(id,label,action) {
  const element = node('button',id,label);
  element.type='button';
  element.onclick=action;
  return element;
}

function opportunity(view) {
  const title = t('Phone.Turn',view);
  node('h1','title',title);
  const box=node('div','detail','');
  const target=t(view.targetSeat ? 'Phone.Leaving' : 'Phone.LeavingNPC',{seat:view.targetSeat});
  node('strong','target',target,box);
  if(view.message) node('p','personal',view.message,box);
  node('span','shield',t('Phone.NoShield'));
  const attack=button('accept',t('Phone.Strike'),()=>answer('ACCEPT'));
  attack.setAttribute('aria-label',t('Combat.ReactionOA'));
  button('decline',t('Table.ReactionDecline'),()=>answer('DECLINE'));
  node('p','timing',t('Phone.Calm'));
  button('conceal',t('Phone.Close'),hide);
}

function letter(title,copy,label,act) {
  node('h1','title',title);
  node('div','detail',copy);
  if (label) button('compass',label,act);
}

function describe(v) {
  switch (v.phase) {
    case 'HANDOFF':
      return letter(t(v.seat ? 'Phone.Pass':'Phone.Group'),v.seat ? t('Phone.Seat',v):t('Phone.Group'),
        t('Phone.Open'),()=>send('reveal',{key:v.key,revision:v.revision}));
    case 'SAVE':
      letter(t('Phone.Save'),t('Phone.Constitution'),t('Phone.Roll'),()=>answer('CONCENTRATION_SAVE'));
      button('conceal',t('Phone.Close'),hide);
      return;
    case 'MOVED': case 'STOPPED':
      letter(t(v.phase==='MOVED'?'Phone.Moved':'Phone.Stopped'),
        v.seat ? t('Phone.Result',{hp:v.hp,feet:v.remaining}) : t('Phone.Group'),t('Phone.Table'),hide);
      return;
    case 'OPPORTUNITY': return opportunity(v);
    case 'BLOCKED': return letter(t('Phone.Hold'),'','','');
    case 'WAIT': return letter('',t('Phone.Wait'));
    case 'HIDDEN': return letter(t('Phone.Hidden'),'',t('Phone.Check'),refresh);
    default: return letter(t('Phone.Retry'),t('Phone.Refresh'),t('Phone.Check'),refresh);
  }
}

function paint(next) {
  display=next;
  turn.replaceChildren();
  document.documentElement.lang=lang.toLowerCase();
  $('locale').textContent=t('Locale.Toggle');
  $('board').className=display.phase==='OPPORTUNITY' ? 'decision':'letter';
  turn.dataset.phase=display.phase;
  describe(display);
  const heading=$('title');
  heading.tabIndex=-1;
  if (heading.textContent) heading.focus({preventScroll:true});
}

function hide() {
  ++generation;
  outstanding?.abort();
  outstanding=null;
  paint({phase:'HIDDEN'});
}

async function send(op,body) {
  const seq=++generation;
  const controller = new AbortController();
  outstanding=controller;
  paint({phase:'WAIT'});
  tabs?.postMessage('conceal');
  try {
    const r=await fetch('/api/table/'+op,{method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json','X-Preview':'1'},body:JSON.stringify(body),signal:controller.signal});
    if(!r.ok) {
      if(seq===generation) paint({phase:r.status===403?'BLOCKED':'RETRY'});
      return;
    }
    const view=await r.json();
    if(seq!==generation || document.hidden) return;
    paint(op==='reveal' ? view : {...view,phase:'HANDOFF'});
  } catch {
    if(seq===generation) paint({phase:'RETRY'});
  } finally {
    if(seq===generation) outstanding=null;
  }
}

function answer(choice) {
  const {revision,key}=display;
  send('answer',{revision,key,choice});
}
function refresh() { send('status',{}); }

$('locale').onclick=()=>{lang=lang==='RU'?'EN':'RU';paint(display);};
window.addEventListener('blur',hide);
window.addEventListener('pagehide',hide);
window.addEventListener('pageshow',event=>{if(event.persisted) hide();});
document.addEventListener('visibilitychange',()=>{if(document.hidden) hide();});
tabs?.addEventListener('message',hide);
if(document.hidden) hide(); else refresh();
