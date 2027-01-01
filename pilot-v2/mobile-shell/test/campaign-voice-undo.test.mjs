import test from 'node:test';
import assert from 'node:assert/strict';
import {tableVoice} from '../src/browser/campaign-voice.mjs';
import {voiceWords} from '../src/browser/campaign-voice-words.mjs';
const tick=()=>new Promise(setImmediate);
const walk=node=>[node,...node.children.flatMap(walk)];
class Element extends EventTarget {
  constructor(tag,document){super();Object.assign(this,{tagName:tag,ownerDocument:document,children:[],dataset:{},value:'',isConnected:true});}
  append(node){node.parentElement=this;this.children.push(node);}
  prepend(node){node.parentElement=this;this.children.unshift(node);}
  after(node){node.remove();node.parentElement=this.parentElement;const siblings=this.parentElement.children;siblings.splice(siblings.indexOf(this)+1,0,node);}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(x=>x!==this);this.parentElement=null;}
  set textContent(text){this.text=text;this.children=[];}
  get textContent(){return this.text??'';}
  setAttribute(key,value){this[key]=value;}
  querySelector(selector){return walk(this).find(node=>node.tagName===selector)??null;}
  querySelectorAll(selector){return walk(this).filter(node=>selector.includes('textarea')&&(node.tagName==='textarea'||node.name==='words'));}
  dispatchEvent(event){const result=super.dispatchEvent(event);this['on'+event.type]?.(event);return result;}
}
function fixture({locale='RU',kind='words'}={}){
  const events={},requests=[],stored=[],changes=[],captures=[],timers=new Map();
  const document={body:{dataset:{voice:'local'}},hidden:false,addEventListener:(type,fn)=>{events[type]=fn;}};
  document.createElement=tag=>new Element(tag,document);
  const sheet=document.createElement('section'),form=document.createElement('form'),label=document.createElement('label');
  const input=document.createElement(kind==='finale'?'input':'textarea');
  Object.assign(input,{name:kind==='premise'?'premise':'words',form,value:'  Typed 🗺 text  \n',maxLength:1000});
  label.append(input);form.append(label);sheet.append(form);document.getElementById=()=>sheet;
  const client={loaded:true,busy:false,gameId:'game',view:kind==='premise'?null:{phase:'PLAY',seat:'p1',revision:3,
    ...(kind==='finale'?{finale:{stage:'CLOSE',memories:[]}}:{})}};
  const state={locale};let phrase='Spoken words.',response=null;
  class Recorder{start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['clip'])});this.onstop();}}
  const host={MediaRecorder:Recorder,Blob,isSecureContext:true,navigator:{mediaDevices:{getUserMedia:async()=>{captures.push(true);return {getTracks:()=>[]};}}},
    addEventListener:(type,fn)=>{events[type]=fn;},setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(timer){timers.delete(timer);},
    localStorage:{getItem(){},setItem(...args){stored.push(args);}},fetch:async(url)=>{requests.push(url);return response?await response:Response.json({text:phrase});}};
  input.oninput=event=>changes.push({type:event.type,bubbles:event.bubbles,value:input.value});
  const voice=tableVoice(document,host,client,state);voice.mount();
  const buttons=action=>walk(sheet).filter(node=>node.dataset.voiceAction===action);
  const record=async()=>{buttons('record')[0].onclick();await tick();buttons('record')[0].onclick();await tick();};
  return {voice,input,client,state,document,events,requests,changes,stored,buttons,record,host,sheet,captures,timers,
    phrase:text=>{phrase=text;},response:value=>{response=value;}};
}
for(const locale of ['RU','EN'])for(const kind of ['premise','words','finale'])test(`${locale} ${kind}: undo restores exact preceding text and form input without a command or persistence`,async()=>{
  const f=fixture({locale,kind}),original=f.input.value;
  assert.equal(f.buttons('undo').filter(x=>!x.hidden).length,0);
  await f.record();const undo=f.buttons('undo')[0];assert.ok(undo,'dictation exposes undo');
  assert.equal(undo.type,'button');assert.equal(undo.textContent,locale==='RU'?'Убрать диктовку':'Undo dictation');
  assert.equal(undo.hidden,false);assert.equal(f.input.value,'Typed 🗺 text Spoken words.');
  undo.onclick();assert.equal(f.input.value,original);assert.equal(undo.hidden,true);
  assert.deepEqual(f.changes.map(x=>[x.type,x.bubbles]),[['input',true],['input',true]]);
  assert.deepEqual(f.requests,['/api/voice/stt']);assert.deepEqual(f.stored,[]);
});
for(const change of ['manual','manual-return','disabled','readonly','detached','other-form','hidden','pagehide','busy','review','pending','fault','unloaded','locale','game','seat','revision','handoff','mount','cancel'])test(`stale undo cannot change ${change}`,async()=>{
  const f=fixture();await f.record();const undo=f.buttons('undo')[0];assert.ok(undo);
  if(change==='manual'||change==='manual-return'){const previous=f.input.value;f.input.value='Keyboard edit';f.input.dispatchEvent(new Event('input'));if(change==='manual-return')f.input.value=previous;}
  if(change==='disabled')f.input.disabled=true;
  if(change==='readonly')f.input.readOnly=true;
  if(change==='detached')f.input.isConnected=false;
  if(change==='other-form')f.input.form={};
  if(change==='hidden'){f.document.hidden=true;f.events.visibilitychange();f.document.hidden=false;}
  if(change==='pagehide')f.events.pagehide();
  if(change==='busy')f.client.busy=true;
  if(change==='review')f.state.review={};
  if(change==='pending')f.client.pending={};
  if(change==='fault')f.client.fault='503';
  if(change==='unloaded')f.client.loaded=false;
  if(change==='locale')f.state.locale='EN';
  if(change==='game')f.client.gameId='other';
  if(change==='seat')f.client.view.seat='p2';
  if(change==='revision')f.client.view.revision++;
  if(change==='handoff')f.client.view={phase:'HANDOFF'};
  if(change==='mount')f.voice.mount();
  if(change==='cancel')f.voice.cancel();
  const before=f.input.value,count=f.changes.length;undo.onclick();
  assert.equal(f.input.value,before);assert.equal(f.changes.length,count);
});
test('a stale handler cannot undo a newer insertion even when its text is identical',async()=>{
  const f=fixture(),original=f.input.value;await f.record();const stale=f.buttons('undo')[0].onclick;
  f.buttons('undo')[0].onclick();await f.record();const before=f.input.value;
  stale();assert.equal(f.input.value,before);assert.equal(f.buttons('undo').length,1);
  f.buttons('undo')[0].onclick();assert.equal(f.input.value,original);
});
test('only the most recent insertion is undone and a manual edit cannot revive a pending recording',async()=>{
  const f=fixture();await f.record();const first=f.input.value;f.phrase('Second.');await f.record();
  f.buttons('undo')[0].onclick();assert.equal(f.input.value,first);assert.ok(f.buttons('undo')[0].hidden);
  let resolve;f.response(new Promise(done=>{resolve=done;}));await f.record();
  f.input.value='Keyboard';f.input.dispatchEvent(new Event('input'));f.input.value=first;
  resolve(Response.json({text:'Late.'}));await tick();assert.equal(f.input.value,first);
  assert.ok(f.buttons('undo')[0].hidden);
});
test('repeated mounting leaves one current control block and old controls cannot record',async()=>{
  const f=fixture(),old=f.buttons('record')[0];f.voice.mount();f.voice.mount();
  assert.equal(f.buttons('record').length,1);old.onclick();await tick();assert.deepEqual(f.requests,[]);
});
test('empty or oversized recognition does not offer undo or overwrite typed text',async()=>{
  for(const text of ['','x'.repeat(1200)]){const f=fixture(),before=f.input.value;f.phrase(text);await f.record();
    assert.equal(f.input.value,before);assert.equal(f.buttons('undo').filter(x=>!x.hidden).length,0);}
});

const retake=async(f,text)=>{f.phrase(text);f.buttons('retake')[0].onclick();await tick();f.buttons('record')[0].onclick();await tick();};
for(const locale of ['RU','EN'])for(const kind of ['premise','words','finale'])test(`${locale} ${kind}: retake replaces only the last fragment and undo restores the series seed`,async()=>{
  const f=fixture({locale,kind}),original=f.input.value;
  assert.equal(f.buttons('retake').filter(x=>!x.hidden).length,0);
  await f.record();const again=f.buttons('retake')[0];assert.ok(again,'successful dictation exposes retake');
  assert.equal(again.textContent,locale==='RU'?'Перезаписать':'Record again');assert.equal(again.type,'button');
  assert.equal(again.hidden,false);await retake(f,'Replacement.');
  assert.equal(f.captures.length,2);assert.equal(f.input.value,'Typed 🗺 text Replacement.');
  await retake(f,'Final correction.');assert.equal(f.input.value,'Typed 🗺 text Final correction.');
  assert.equal(f.buttons('retake').length,1);assert.equal(f.requests.length,3);
  f.buttons('undo')[0].onclick();assert.equal(f.input.value,original);assert.ok(again.hidden);
  assert.equal(f.changes.length,4);assert.deepEqual(f.stored,[]);
});
test('normal Speak appends after retake and starts a new undo series',async()=>{
  const f=fixture();await f.record();await retake(f,'First replacement.');const first=f.input.value;
  f.phrase('New fragment.');await f.record();assert.equal(f.input.value,first+' New fragment.');
  await retake(f,'New replacement.');assert.equal(f.input.value,first+' New replacement.');
  f.buttons('undo')[0].onclick();assert.equal(f.input.value,first);
});
for(const failure of ['cancel','denied','empty','long','http','network'])test(`retake ${failure} preserves the last good text and its undo receipt`,async()=>{
  const f=fixture(),original=f.input.value;await f.record();const before=f.input.value;
  assert.ok(f.buttons('retake')[0]);
  if(failure==='denied')f.host.navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('blocked','NotAllowedError');};
  if(failure==='http')f.response(Promise.resolve(new Response('',{status:503})));
  if(failure==='network')f.host.fetch=async()=>{throw new TypeError('Failed to fetch');};
  f.phrase(failure==='empty'?'':failure==='long'?'x'.repeat(1200):'Rejected.');
  f.buttons('retake')[0].onclick();await tick();
  assert.equal(f.input.value,before);
  if(failure==='cancel')walk(f.sheet).find(x=>x.textContent==='Отменить запись').onclick();
  else if(failure!=='denied'){f.buttons('record')[0].onclick();await tick();}
  if(failure==='http'||failure==='network'){
    assert.equal(f.buttons('retake')[0].disabled,true);
    const [retry]=[...f.timers].find(([,ms])=>ms===350);retry();await tick();
    assert.equal(f.captures.length,2);
    assert.equal(f.timers.size,0);
  }
  assert.equal(f.input.value,before);assert.equal(f.changes.length,1);
  assert.equal(f.buttons('retake')[0].hidden,false);assert.equal(f.buttons('retake')[0].disabled,false);
  f.buttons('undo')[0].onclick();assert.equal(f.input.value,original);
});
test('repeat clicks during permission, capture and decoding never create another take or stop capture',async()=>{
  const f=fixture();await f.record();let grant;
  f.host.navigator.mediaDevices.getUserMedia=()=>new Promise(done=>{grant=done;});
  const again=f.buttons('retake')[0];assert.ok(again);again.onclick();again.onclick();
  assert.equal(again.disabled,true);grant({getTracks:()=>[]});await tick();
  again.onclick();assert.equal(f.buttons('record')[0].textContent,'Закончить запись');
  let resolve;f.response(new Promise(done=>{resolve=done;}));f.buttons('record')[0].onclick();await tick();
  again.onclick();f.buttons('record')[0].onclick();assert.equal(f.requests.length,2);
  resolve(Response.json({text:'Only replacement.'}));await tick();assert.equal(f.input.value,'Typed 🗺 text Only replacement.');
});
for(const change of ['manual','manual-return','hidden','handoff','mount','cancel','undo','new-attempt'])test(`late retake cannot overwrite ${change}`,async()=>{
  const f=fixture();await f.record();assert.ok(f.buttons('retake')[0]);let resolve;
  f.response(new Promise(done=>{resolve=done;}));f.buttons('retake')[0].onclick();await tick();f.buttons('record')[0].onclick();await tick();
  if(change==='manual'||change==='manual-return'){const old=f.input.value;f.input.value='Keyboard';f.input.dispatchEvent(new Event('input'));if(change==='manual-return')f.input.value=old;}
  if(change==='hidden'){f.document.hidden=true;f.events.visibilitychange();f.document.hidden=false;}
  if(change==='handoff')f.client.view={phase:'HANDOFF'};
  if(change==='mount')f.voice.mount();
  if(change==='cancel')f.voice.cancel();
  if(change==='undo')f.buttons('undo')[0].onclick();
  if(change==='new-attempt'){
    walk(f.sheet).find(x=>x.textContent==='Отменить запись').onclick();f.response(null);f.phrase('Newer.');await f.record();
  }
  const before=f.input.value,count=f.changes.length;resolve(Response.json({text:'Stale replacement.'}));await tick();
  assert.equal(f.input.value,before);assert.equal(f.changes.length,count);
});
test('stale retake handler cannot start recording for a newer series with the same visible text',async()=>{
  const f=fixture();await f.record();assert.ok(f.buttons('retake')[0]);const old=f.buttons('retake')[0].onclick;
  f.buttons('undo')[0].onclick();await f.record();const count=f.captures.length;old();await tick();
  assert.equal(f.captures.length,count);assert.equal(f.buttons('retake')[0].hidden,false);
});

for(const locale of ['RU','EN'])test(`${locale} automatic STT retry keeps decoding controls guarded and preserves retake undo`,async()=>{
  const f=fixture({locale}),original=f.input.value;await f.record();const before=f.input.value;
  let calls=0;
  f.host.fetch=async()=>++calls===1?new Response(null,{status:503}):Response.json({text:'Recovered.'});
  f.buttons('retake')[0].onclick();await tick();f.buttons('record')[0].onclick();await tick();
  assert.equal(f.input.value,before);assert.equal(f.buttons('record')[0].disabled,true);
  assert.equal(f.buttons('retake')[0].disabled,true);
  const [retry]=[...f.timers].find(([,ms])=>ms===350);
  f.buttons('record')[0].onclick();f.buttons('retake')[0].onclick();
  assert.equal(f.captures.length,2);assert.equal(calls,1);
  retry();await tick();
  assert.equal(calls,2);assert.equal(f.captures.length,2);
  assert.equal(f.input.value,'Typed 🗺 text Recovered.');
  assert.equal(f.buttons('record')[0].disabled,false);assert.equal(f.timers.size,0);
  f.buttons('undo')[0].onclick();assert.equal(f.input.value,original);
});

for(const change of ['hidden','pagehide','handoff','cancel'])test(`UI ${change} cancels pending STT retry without changing input`,async()=>{
  const f=fixture(),before=f.input.value;
  f.host.fetch=async(url)=>{f.requests.push(url);return new Response(null,{status:503});};
  await f.record();const [retry]=[...f.timers].find(([,ms])=>ms===350);
  if(change==='hidden'){f.document.hidden=true;f.events.visibilitychange();}
  if(change==='pagehide')f.events.pagehide();
  if(change==='handoff'){f.client.view={phase:'HANDOFF'};f.voice.mount();}
  if(change==='cancel')walk(f.sheet).find(x=>x.textContent==='Отменить запись').onclick();
  retry();await tick();
  assert.equal(f.requests.length,1);assert.equal(f.input.value,before);
  assert.equal(f.changes.length,0);assert.equal(f.timers.size,0);
});

const micStatus=f=>walk(f.buttons('record')[0].parentElement).find(node=>node.role==='status');
const changeDraft=(f,change)=>{
  if(change==='undo') f.buttons('undo')[0].onclick();
  else {f.input.value='Keyboard edit';f.input.dispatchEvent(new Event('input',{bubbles:true}));}
};
for(const locale of ['RU','EN'])for(const kind of ['premise','words','finale'])
for(const empty of [false,true])for(const change of ['undo','manual'])
test(`${locale} ${kind} ${empty?'empty':'typed'}: ${change} clears only the completed dictation hint`,async()=>{
  const f=fixture({locale,kind});if(empty)f.input.value='';const original=f.input.value;
  await f.record();const status=micStatus(f);
  assert.equal(status['aria-live'],'polite');assert.equal(status.textContent,voiceWords[locale].micReady);
  changeDraft(f,change);
  assert.equal(f.input.value,change==='undo'?original:'Keyboard edit');
  assert.equal(status.textContent,'');assert.equal(f.buttons('undo')[0].hidden,true);
  assert.equal(f.buttons('retake')[0].hidden,true);
});
for(const locale of ['RU','EN'])for(const phase of ['micWaiting','micLive','micDecode'])
for(const change of ['undo','manual'])test(`${locale}: ${change} preserves ${phase}`,async()=>{
  const f=fixture({locale});await f.record();let grant,resolve;
  if(phase==='micWaiting')f.host.navigator.mediaDevices.getUserMedia=()=>new Promise(done=>{grant=done;});
  if(phase==='micDecode')f.response(new Promise(done=>{resolve=done;}));
  f.buttons('retake')[0].onclick();if(phase!=='micWaiting')await tick();
  if(phase==='micDecode'){f.buttons('record')[0].onclick();await tick();}
  const status=micStatus(f);assert.equal(status.textContent,voiceWords[locale][phase]);
  changeDraft(f,change);const before=f.input.value;
  assert.equal(status.textContent,voiceWords[locale][phase]);
  if(grant){grant({getTracks:()=>[]});await tick();}
  if(resolve){resolve(Response.json({text:'Stale.'}));await tick();assert.equal(f.input.value,before);}
  f.voice.cancel();
});
for(const locale of ['RU','EN'])for(const error of ['micDenied','micQuiet','micLong','voiceOffline'])
for(const change of ['undo','manual'])test(`${locale}: ${change} preserves ${error}`,async()=>{
  const f=fixture({locale});await f.record();
  if(error==='micDenied')f.host.navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('blocked','NotAllowedError');};
  if(error==='micQuiet')f.phrase('');
  if(error==='micLong')f.phrase('x'.repeat(1200));
  if(error==='voiceOffline')f.response(Promise.resolve(new Response(null,{status:400})));
  f.buttons('retake')[0].onclick();await tick();
  if(error!=='micDenied'){f.buttons('record')[0].onclick();await tick();}
  const status=micStatus(f);assert.equal(status.textContent,voiceWords[locale][error]);
  changeDraft(f,change);assert.equal(status.textContent,voiceWords[locale][error]);
});
