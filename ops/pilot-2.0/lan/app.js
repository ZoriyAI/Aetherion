import { createView } from './view.js';
import { bindWindowControls, observeTable } from './client/window.mjs';
import { validateGuestItem } from './client/guest.mjs';

const messages=JSON.parse(document.getElementById('dictionary').textContent);
const lang=document.querySelector('#lang');
let locale='RU';
try { if (localStorage.getItem('p2locale')==='EN') locale='EN'; } catch { /* storage disabled */ }
const state={locale,sessions:[],pending:null,fault:null,current:null};
const view=createView(state,messages,{begin,home,changeLanguage,retry});
const syncWindow=bindWindowControls(document.querySelector('#screen'),key=>messages[state.locale]['UI.Entry.'+key]);
let timer, changed=false;
function tableChanged() {
  if (state.pending || state.fault || document.hidden) { changed=true; return; }
  changed=false;
  if (state.current?.details) return;
  if (document.querySelector('#picker').open) { changed=true; return; }
  home();
}
document.querySelector('#picker').addEventListener('close',()=>{if(changed) tableChanged();});
function begin(route,fields={},stateVersion=0) {
  if(state.pending) return;
  const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
  return perform({route,body:{...fields,stateVersion,operationId:id}});
}
async function perform(command) {
  if(state.pending) return;
  clearInterval(timer);
  const {route,body}=command;
  state.fault=null;
  const controller=new AbortController();
  state.pending=controller;
  view.draw();
  const timeout=setTimeout(()=>controller.abort(),12000);
  try {
    const response=await fetch('/api/'+route,{
      method:'POST',cache:'no-store',credentials:'same-origin',
      headers:{'X-Preview':'1','Content-Type':'application/json'},
      body:JSON.stringify(body),signal:controller.signal
    });
    if(!response.ok) throw Error(String(response.status));
    const value=await response.json();
    if (state.pending!==controller) return;
    if (route==='watch') validateGuestItem(value);
    if (route==='list') {
      state.sessions=value.sessions;
      state.canWatch=value.canWatch;
    } else if (route==='show'||route==='hide') {
      if (state.current) state.current.shown=value.shown;
    } else {
      state.current=value;
      state.chosen=route==='create'?body.item:state.sessions.find(s=>s.session===body.session)?.item;
    }
  } catch(error) {
    if(state.pending!==controller) return;
    if (route==='watch' && ['403','409'].includes(error.message)) {
      state.pending=null;
      return home();
    }
    const key=({'INVALID_GUEST_PROJECTION':'Entry.UnknownResponse','400':'Entry.Denied','403':'Entry.Denied','409':'Entry.Conflict','429':'Entry.Busy','503':'Entry.Unavailable'})[error.message] || 'Error.Disconnected';
    state.fault={key,command,seconds:5};
    if(key==='Error.Disconnected'||key==='Entry.Busy') {
      timer=setInterval(()=>{
        if(!state.fault) return clearInterval(timer);
        if(--state.fault.seconds<=0) retry();
        else view.countdown();
      },1000);
    }
  } finally {
    clearTimeout(timeout);
    if (state.pending===controller) {
      state.pending=null;
      view.draw();
      if(changed && !state.fault) tableChanged();
    }
  }
}
function retry() { if(state.fault) perform(state.fault.command); }
function home() {
  clearInterval(timer);
  state.pending?.abort();
  state.pending=null;
  state.current=null;
  state.fault=null;
  state.sessions=[];
  state.canWatch=false;
  state.chosen=null;
  begin('list');
}
function changeLanguage() {
  state.locale=state.locale==='RU'?'EN':'RU';
  syncWindow();
  try { localStorage.setItem('p2locale',state.locale); } catch { /* in-memory language still works */ }
  view.draw();
}
lang.addEventListener('click',changeLanguage);
window.addEventListener('online',retry);
window.addEventListener('pageshow',event=>{ if(event.persisted) restore(); });
function restore() {
  if(document.hidden||state.pending||state.fault) return;
  const {current}=state;
  if (!current) return home();
  if(current.details) begin('inspect',{session:current.session},current.stateVersion);
  else begin('watch');
}
document.addEventListener('visibilitychange',restore);
observeTable(tableChanged);
home();
