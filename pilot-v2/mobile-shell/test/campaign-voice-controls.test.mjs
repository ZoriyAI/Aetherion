import test from 'node:test';
import assert from 'node:assert/strict';
import {tableVoice} from '../src/browser/campaign-voice.mjs';
import {voicePreferences} from '../src/browser/campaign-voice-preferences.mjs';
import {voiceWords} from '../src/browser/campaign-voice-words.mjs';
const walk=node=>[node,...(node.children??[]).filter(x=>typeof x==='object').flatMap(walk)];
class Element {
  constructor(tag,document) {this.tagName=tag;this.ownerDocument=document;this.children=[];this.dataset={};}
  append(child) {this.children.push(child);if(typeof child==='object')child.parentElement=this;}
  prepend(child) {this.children.unshift(child);child.parentElement=this;}
  after(child) {const p=this.parentElement;p.children=p.children.filter(x=>x!==child);p.children.splice(p.children.indexOf(this)+1,0,child);child.parentElement=p;}
  set textContent(value) {this.text=String(value);this.children=[];}
  get textContent() {return (this.text??'')+this.children.map(x=>typeof x==='object'?x.textContent:x).join('');}
  setAttribute(key,value) {this[key]=value;}
  querySelector(selector) {return walk(this).find(x=>x.tagName===selector)??null;}
  querySelectorAll(selector) {return walk(this).filter(x=>selector.includes('textarea') && x.tagName==='textarea');}
}
function fixture({locale='RU',mode='dictation',stored=new Map()}={}) {
  const events={},requests=[],sources=[],timers=new Set();
  const document={body:{dataset:{voice:mode}},hidden:false,addEventListener:(key,fn)=>{events[key]=fn;}};
  document.createElement=tag=>new Element(tag,document);
  const sheet=document.createElement('section');document.getElementById=()=>sheet;
  function reset() {
    sheet.children=[];sheet.append(document.createElement('h2'));
    const form=document.createElement('form'),label=document.createElement('label'),input=document.createElement('textarea');
    input.name='premise';input.form=form;label.append(input);form.append(label);sheet.append(form);
  }
  reset();
  class AudioContext {
    state='running';
    decodeAudioData=async()=>({numberOfChannels:1,sampleRate:48000,getChannelData:()=>new Float32Array(16)});
    createBufferSource() {const source={start(){},connect(){},disconnect(){},stop(){this.stopped=true;}};sources.push(source);return source;}
  }
  const host={AudioContext,addEventListener:(key,fn)=>{events[key]=fn;},
    localStorage:{getItem:key=>stored.get(key),setItem:(key,value)=>stored.set(key,value)},
    setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn),
    fetch:async(url,request)=>{requests.push({url,...request});return new Response('wave',{headers:{'X-Voice-Parts':'1'}});}};
  const client={loaded:true,busy:false,view:null,gameId:'old-game'},state={locale};
  const voice=tableVoice(document,host,client,state);
  const find=tag=>walk(sheet).find(x=>x.tagName===tag);
  const button=()=>walk(sheet).find(x=>x.dataset?.voiceAction==='sample'||x.dataset?.voiceAction==='play');
  return {voice,client,state,document,sheet,host,requests,sources,events,stored,reset,find,button,timers};
}

for(const locale of ['RU','EN'])test(locale+' a player can select a recognized public name for correction without resending or touching prior text',async()=>{
  const f=fixture({mode:'local',locale});
  const hero=locale==='RU'?'Ольха':'Iris',known=locale==='RU'?'Мая':'Robin';
  const before='🗺 '+hero;
  const phrase=(locale==='RU'?'Если позовёт ':'If called by ')+hero.toLowerCase()+', '+known+'! '+known+'a Private';
  const input=f.find('textarea'),changes=[],selections=[];
  Object.assign(input,{isConnected:true,name:'words',value:before,maxLength:400,dispatchEvent:e=>changes.push(e.type),
    addEventListener:(event,fn)=>{input[event]=fn;},focus(){this.active=true;},setSelectionRange:(a,b)=>selections.push([a,b])});
  f.client.view={phase:'PLAY',seat:'p1',revision:3,company:{heroes:[{character:hero,player:'Private'}]},people:[{person:known}]};
  class Recorder {
    start(){this.state='recording';}
    stop(){this.state='inactive';this.ondataavailable({data:new Blob(['clip'])});this.onstop();}
  }
  Object.assign(f.host,{MediaRecorder:Recorder,isSecureContext:true,Blob,navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[]})}},
    fetch:async(url)=>{f.requests.push(url);return Response.json({text:phrase});}});
  f.voice.mount();
  const record=walk(f.sheet).find(x=>x.dataset?.voiceAction==='record');
  record.onclick();await new Promise(setImmediate);record.onclick();await new Promise(setImmediate);
  const buttons=walk(f.sheet).filter(x=>x.dataset?.voiceAction==='check-name');
  assert.equal(buttons.length,2);
  assert.equal(buttons[0].type,'button');
  assert.equal(input.value,before+' '+phrase);
  assert.ok(buttons[0].textContent.includes(hero));
  buttons[0].onclick();
  const at=input.value.indexOf(hero.toLowerCase());
  assert.ok(input.active);
  assert.deepEqual(selections,[[at,at+hero.length]]);
  f.client.view={phase:'HANDOFF'};
  buttons[1].onclick();
  assert.equal(selections.length,1);
  input.value=before;input.input();
  assert.ok(buttons.every(x=>x.hidden));
  assert.deepEqual(changes,['input']);
  assert.deepEqual(f.requests,['/api/voice/stt']);
});

for (const locale of ['RU','EN']) test(`${locale} entry sample preserves keyboard dictation and selected voice in ordinary scenes`,async()=>{
  const f=fixture({locale}),words=voiceWords[locale];f.voice.mount();
  assert.equal(f.sheet.children[1].className,'voice-controls');
  assert.equal(f.button().textContent,words.voiceSample);
  assert.equal(f.find('small').textContent,words.dictation);
  assert.ok(!walk(f.sheet).some(x=>x.dataset?.voiceAction==='record'));
  assert.equal(f.requests.length,0);
  const select=f.find('select');assert.equal(select.value,'first');
  assert.deepEqual(select.children.map(x=>x.textContent),[words.voiceFirst,words.voiceSecond]);
  select.value='second';select.onchange();
  assert.equal(f.stored.get('p2voice-'+locale),'second');assert.equal(f.requests.length,0);
  await f.button().onclick();
  assert.equal(f.requests[0].url,'/api/voice/sample');assert.equal(f.requests[0].headers['X-Table-View'],'-/0/-');
  assert.equal(f.requests[0].headers['X-Voice-Variant'],'second');
  assert.equal(f.requests[0].headers['X-Speech-Locale'],locale==='RU'?'ru-RU':'en-US');
  assert.equal(f.button().textContent,words.voiceStop);
  f.button().onclick();assert.ok(f.sources[0].stopped);assert.equal(f.button().textContent,words.voiceSample);
  f.client.view={phase:'DRAFT',revision:3,seat:'p1',world:{opening:'A scene'}};
  f.reset();f.voice.mount();assert.equal(f.find('select').value,'second');
  await f.button().onclick();
  assert.equal(f.requests[1].url,'/api/voice/tts');assert.equal(f.requests[1].headers['X-Voice-Variant'],'second');
  assert.equal(f.requests[1].headers['X-Table-View'],'old-game/3/p1');
  f.voice.cancel();assert.equal(f.timers.size,0);
});

test('selection stops playback, locale preferences remain independent, and reload restores the preset',async()=>{
  const f=fixture();f.voice.mount();await f.button().onclick();
  f.find('select').value='second';f.find('select').onchange();assert.ok(f.sources[0].stopped);
  f.state.locale='EN';f.reset();f.voice.mount();assert.equal(f.find('select').value,'first');
  const reload=fixture({stored:f.stored});reload.voice.mount();assert.equal(reload.find('select').value,'second');
});

test('page hiding, pagehide and HANDOFF mount always stop the sample',async()=>{
  for (const reason of ['hidden','pagehide','handoff']) {
    const f=fixture();f.voice.mount();await f.button().onclick();
    if (reason==='hidden') {f.document.hidden=true;f.events.visibilitychange();}
    if (reason==='pagehide') f.events.pagehide();
    if (reason==='handoff') {f.client.view={phase:'HANDOFF'};f.reset();f.voice.mount();assert.equal(f.button(),undefined);}
    assert.ok(f.sources[0].stopped,reason);assert.equal(f.timers.size,0);
  }
});

test('unloaded and busy clients do not show the sample or request audio',()=>{
  for (const state of [{loaded:false},{busy:true}]) {
    const f=fixture();Object.assign(f.client,state);f.voice.mount();
    assert.equal(f.button(),undefined);assert.equal(f.requests.length,0);
  }
});

test('preset storage accepts only known variants and blocked storage keeps in-memory selection',()=>{
  const host={localStorage:{getItem:()=>'{bad}',setItem(){throw Error('blocked');}}};
  const prefs=voicePreferences(host);assert.equal(prefs.variant('RU'),'first');
  prefs.choose('RU','second');assert.equal(prefs.variant('RU'),'second');
  prefs.choose('RU','arbitrary');assert.equal(prefs.variant('RU'),'second');
  const blocked=voicePreferences({get localStorage(){throw Error('blocked');}});
  blocked.choose('EN','second');assert.equal(blocked.variant('EN'),'second');
});
