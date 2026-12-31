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
  querySelectorAll(selector){return walk(this).filter(node=>selector.includes('textarea')&&node.tagName==='textarea');}
}
function fixture({locale='RU',kind='words',original='  🗺 Иду заключу,\tзатем жду. \n'}={}) {
  const events={},requests=[],changes=[],timers=new Map(),stored=[];
  const document={body:{dataset:{voice:'local'}},hidden:false,addEventListener:(key,fn)=>{events[key]=fn;}};
  document.createElement=tag=>new Element(tag,document);
  const sheet=document.createElement('section'),form=document.createElement('form'),label=document.createElement('label'),input=document.createElement('textarea');
  Object.assign(input,{name:kind,form,value:original,maxLength:1000,selectionStart:0,selectionEnd:0});
  label.append(input);form.append(label);sheet.append(form);document.getElementById=()=>sheet;
  const client={loaded:true,busy:false,gameId:'game',view:kind==='premise'?null:{phase:'PLAY',seat:'p1',revision:3}},state={locale};
  let phrase='за ключом',response=null;
  class Recorder{start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['clip'])});this.onstop();}}
  const host={MediaRecorder:Recorder,Blob,isSecureContext:true,navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[]})}},
    addEventListener:(key,fn)=>{events[key]=fn;},setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(timer){timers.delete(timer);},
    localStorage:{getItem(){},setItem(...args){stored.push(args);}},fetch:async(url)=>{requests.push(url);return response?await response:Response.json({text:phrase});}};
  input.addEventListener('input',event=>changes.push({value:input.value,bubbles:event.bubbles}));
  const voice=tableVoice(document,host,client,state);voice.mount();
  const button=action=>walk(sheet).find(node=>node.dataset.voiceAction===action);
  const record=async()=>{button('record').onclick();await tick();button('record').onclick();await tick();};
  const retake=async text=>{phrase=text;button('retake').onclick();await tick();button('record').onclick();await tick();};
  const select=(start,end)=>{input.selectionStart=start;input.selectionEnd=end;};
  return {voice,input,client,state,document,events,requests,changes,timers,stored,host,sheet,button,record,retake,select,
    phrase:text=>{phrase=text;},response:value=>{response=value;}};
}
for(const locale of ['RU','EN'])for(const kind of ['words','premise'])test(`${locale} ${kind}: selected correction preserves every surrounding character, retake and exact undo`,async()=>{
  const f=fixture({locale,kind}),original=f.input.value,start=original.indexOf('заключу'),end=start+'заключу'.length;
  f.select(start,end);await f.record();
  assert.equal(f.input.value,original.slice(0,start)+'за ключом'+original.slice(end));
  assert.equal(f.changes.length,1);assert.equal(f.changes[0].bubbles,true);
  f.select(0,f.input.value.length);await f.retake('за нужным ключом');
  assert.equal(f.input.value,original.slice(0,start)+'за нужным ключом'+original.slice(end));
  await f.retake('за ключом');f.button('undo').onclick();assert.equal(f.input.value,original);
  assert.deepEqual(f.requests,['/api/voice/stt','/api/voice/stt','/api/voice/stt']);assert.deepEqual(f.stored,[]);
});
for(const [original,start,end,phrase] of [
  ['  first, last. \n',0,2,'Start: '],['  first, last. \n',14,16,'!'],['  first, last. \n',0,16,'Whole draft.'],
  ['🙂 ошибкa — конец',3,9,'слово'],['\twrong\nnext  ',1,6,'right'],
])test('selected boundaries preserve exact text: '+JSON.stringify([start,end]),async()=>{
  const f=fixture({original});f.select(start,end);f.phrase(phrase);await f.record();
  // The existing speech transport trims recognition itself; surrounding draft stays exact.
  assert.equal(f.input.value,original.slice(0,start)+phrase.trim()+original.slice(end));
  f.button('undo').onclick();assert.equal(f.input.value,original);
});
test('collapsed selection keeps existing append behavior and starts a fresh undo series',async()=>{
  const f=fixture(),original=f.input.value;f.select(original.indexOf('заключу'),original.indexOf('заключу')+7);
  await f.record();const corrected=f.input.value;f.select(2,2);f.phrase('Новая фраза.');await f.record();
  assert.equal(f.input.value,corrected.trim()+' Новая фраза.');
  f.button('undo').onclick();assert.equal(f.input.value,corrected);
});
for(const limit of [0,10,13])test('selected replacement respects maxlength '+limit+' without truncating',async()=>{
  const f=fixture({original:'A wrong Z'});f.select(2,7);f.input.maxLength=limit;f.phrase('corrected');await f.record();
  assert.equal(f.input.value,limit===13?'A corrected Z':'A wrong Z');
  assert.equal(f.changes.length,limit===13?1:0);
  const status=walk(f.sheet).find(node=>node.role==='status');
  assert.equal(status.textContent,voiceWords.RU[limit===13?'micReady':'micLong']);
});
test('replacing a long selection can fit maxlength even when appending cannot',async()=>{
  const f=fixture({original:'A lengthy error Z'});f.select(2,15);f.input.maxLength=f.input.value.length;f.phrase('ok');await f.record();
  assert.equal(f.input.value,'A ok Z');
});
for(const change of ['manual','manual-return','disabled','readonly','detached','other-form','hidden-field','hidden','pagehide','busy','review','pending','fault','unloaded','locale','game','seat','revision','handoff','mount','cancel'])test(`late selected replacement cannot overwrite ${change}`,async()=>{
  const f=fixture(),original=f.input.value,start=original.indexOf('заключу');f.select(start,start+7);
  let resolve;f.response(new Promise(done=>{resolve=done;}));await f.record();
  if(change==='manual'||change==='manual-return'){f.input.value='Keyboard edit';f.input.dispatchEvent(new Event('input'));if(change==='manual-return')f.input.value=original;}
  if(change==='disabled')f.input.disabled=true;
  if(change==='readonly')f.input.readOnly=true;
  if(change==='detached')f.input.isConnected=false;
  if(change==='other-form')f.input.form={};
  if(change==='hidden-field')f.input.hidden=true;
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
  if(change==='cancel')walk(f.sheet).find(node=>node.textContent===voiceWords.RU.micCancel).onclick();
  const before=f.input.value,count=f.changes.length;resolve(Response.json({text:'Late correction'}));await tick();
  assert.equal(f.input.value,before);assert.equal(f.changes.length,count);assert.equal(f.timers.size,0);
});
for(const failure of ['empty','long','cancel'])test(`selected retake ${failure} preserves surrounding text and exact undo`,async()=>{
  const f=fixture(),original=f.input.value,start=original.indexOf('заключу');f.select(start,start+7);await f.record();
  const corrected=f.input.value;f.phrase(failure==='empty'?'':failure==='long'?'x'.repeat(1200):'Rejected');
  f.button('retake').onclick();await tick();
  if(failure==='cancel')walk(f.sheet).find(node=>node.textContent===voiceWords.RU.micCancel).onclick();
  else {f.button('record').onclick();await tick();}
  assert.equal(f.input.value,corrected);assert.equal(f.button('undo').hidden,false);
  f.button('undo').onclick();assert.equal(f.input.value,original);
});
test('moving selection during recognition cannot move the replacement range',async()=>{
  const f=fixture(),original=f.input.value,start=original.indexOf('заключу');f.select(start,start+7);
  let resolve;f.response(new Promise(done=>{resolve=done;}));await f.record();f.select(0,original.length);
  resolve(Response.json({text:'за ключом'}));await tick();assert.equal(f.input.value,original.slice(0,start)+'за ключом'+original.slice(start+7));
});
test('name-review selections are limited to the corrected fragment, with no suffix suggestions',async()=>{
  const f=fixture({original:'Before wrong; Iris remains.'});f.client.view.company={heroes:[{character:'Iris'}]};
  f.select(7,12);f.phrase('right');await f.record();
  assert.equal(f.input.value,'Before right; Iris remains.');assert.equal(f.button('check-name'),undefined);
  let selected;f.input.focus=()=>{};f.input.setSelectionRange=(start,end)=>{selected=[start,end];};
  await f.retake('Iris');f.button('check-name').onclick();assert.deepEqual(selected,[7,11]);
});
for(const locale of ['RU','EN'])test(locale+' ready guidance explains the existing selection and Speak controls',()=>{
  assert.ok(voiceWords[locale].micReady.includes(voiceWords[locale].micStart));
  assert.match(voiceWords[locale].micReady,locale==='RU'?/выделите/:/select/);
});
