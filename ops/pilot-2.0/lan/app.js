import { createView } from './view.js';
const messages=await fetch('/messages.json').then(response=>response.json());
const lang=document.querySelector('#lang');
const state={locale:localStorage.getItem('p2locale')==='EN'?'EN':'RU',sessions:[],pending:null,fault:null,current:null};
const view=createView(state,messages,{begin,home,changeLanguage,retry});
let timer;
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
    if (route==='list') {
      state.sessions=value.sessions;
      state.canWatch=value.canWatch;
    } else if (route==='show'||route==='hide') {
      state.current.shown=value.shown;
    } else {
      state.current=value;
      state.chosen=route==='create'?body.item:state.sessions.find(s=>s.session===body.session)?.item;
    }
  } catch(error) {
    if(state.pending!==controller) return;
    const key=({'400':'Entry.Denied','403':'Entry.Denied','409':'Entry.Conflict','429':'Entry.Busy','503':'Entry.Unavailable'})[error.message] || 'Error.Disconnected';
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
  localStorage.setItem('p2locale',state.locale);
  view.draw();
}
lang.addEventListener('click',changeLanguage);
window.addEventListener('online',retry);
window.addEventListener('pageshow',event=>{ if(event.persisted&&!state.pending) home(); });
document.addEventListener('visibilitychange',()=>{
  if(document.hidden||state.pending||state.fault) return;
  const {current}=state;
  if (!current) return home();
  if(current.details) begin('inspect',{session:current.session},current.stateVersion);
  else begin('watch');
});
home();
