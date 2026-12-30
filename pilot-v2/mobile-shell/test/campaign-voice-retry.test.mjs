import test from 'node:test';
import assert from 'node:assert/strict';
import {startCampaign} from '../src/browser/campaign.mjs';
import {words} from '../src/browser/campaign-words.mjs';

// The existing Node DOM port exercises real renderers, forms and event handlers.
class Element {
  constructor(tag) { this.tagName=tag; this.children=[]; this.attributes={}; this.value=''; this.dataset={}; }
  append(node) { this.children.push(node); if(typeof node==='object')node.parent=node.parentElement=this; }
  prepend(node) { this.children.unshift(node); node.parent=node.parentElement=this; }
  after(node) {const p=this.parentElement;p.children=p.children.filter(x=>x!==node);p.children.splice(p.children.indexOf(this)+1,0,node);node.parent=node.parentElement=p;}
  querySelector(selector) { return walk(this).find(node=>node.tagName===selector)??null; }
  replaceChildren() { this.children=[]; this.text=''; }
  set textContent(value) { this.replaceChildren(); this.text=String(value); }
  get textContent() { return (this.text??'')+this.children.map(node=>typeof node==='object'?node.textContent:node).join(' '); }
  setAttribute(key,value) { this.attributes[key]=value; }
  addEventListener() {}
  querySelectorAll(selector) { return walk(this).filter(node=>selector.split(',').includes(node.tagName)); }
  setCustomValidity(message) { this.validationMessage=message; }
  reportValidity() { return walk(this).every(node=>!node.validationMessage&&(!node.required||node.value)); }
}
const walk=node=>[node,...(node.children??[]).filter(child=>typeof child==='object').flatMap(walk)];
const byName=(node,name)=>walk(node).find(item=>item.name===name);
const button=(node,label)=>walk(node).find(item=>item.tagName==='button'&&item.textContent===label);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const gameId='a'.repeat(32);
const line={seat:'p1',kind:'FREE',thread:null,words:'I open the gate.'};
const exchange=hero=>({hero,gm:{kind:'SCENE',reply:'The gate opens.',development:'The keeper notices.'}});
const play=(revision=2,extra={})=>({phase:'PLAY',revision,seat:'p1',
  company:{starter:'p1',premise:'Harbor',heroes:[{seat:'p1',character:'Ash',basis:'FIGHTER'},{seat:'p2',character:'Briar',basis:'BARD'}]},
  world:{place:'Harbor',person:'Keeper',need:'Storm',opening:'Gate',central:'Help',side:'Explore'},recent:[],decisions:{},...extra});
const response=(view,status=200)=>({ok:status===200,status,json:async()=>({status,view,...(view?{gameId}:{})})});

async function setup(initial=play(),locale='RU',values=new Map()) {
  const nodes=new Map(['campaign-sheet','campaign-actions','campaign-status','stage','lang','title'].map(id=>[id,new Element('div')]));
  const listeners={},sent=[],queue=[response(initial)];
  nodes.get('stage').append(nodes.get('campaign-sheet')); nodes.get('stage').append(nodes.get('campaign-actions'));
  const document={body:{dataset:{voice:'dictation'}},createElement:tag=>Object.assign(new Element(tag),{ownerDocument:document}),documentElement:{},hidden:false,
    getElementById:id=>nodes.get(id),querySelector:selector=>selector==='.world-creation'?null:nodes.get('title'),addEventListener:(name,fn)=>{listeners[name]=fn;}};
  for(const node of nodes.values())node.ownerDocument=document;
  let sequence=0;
  const audioRequests=[],sources=[];
  class AudioContext {state='running';async decodeAudioData(){return {numberOfChannels:1,sampleRate:48000,getChannelData:()=>new Float32Array(16)};}createBufferSource(){const source={start(){},stop(){this.stopped=true;},connect(){},disconnect(){}};sources.push(source);return source;}}
  const host={AudioContext,setTimeout,clearTimeout,sessionStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},
    localStorage:{getItem:()=>locale},crypto:{getRandomValues:array=>array.fill(++sequence)},
    addEventListener:(name,fn)=>{listeners[name]=fn;},fetch:async(url,request)=>{
      if(url==='/api/voice/tts'){audioRequests.push(request);return new Response('wave',{headers:{'X-Voice-Parts':'1'}});}
      sent.push(request.body); const result=queue.shift(); assert.ok(result,'unexpected request');
      if(result instanceof Error) throw result; return result;
    }};
  const app=startCampaign(document,host); while(app.client.busy) await tick();
  return {...app,nodes,listeners,sent,queue,values,locale,audioRequests,sources,document};
}
async function speak(app,wordsValue=line.words,kind='FREE') {
  const sheet=app.nodes.get('campaign-sheet'),input=byName(sheet,'words');
  app.state.speech.kind=kind; input.value=wordsValue; input.oninput();
  input.parent.parent.onsubmit({preventDefault(){}});
  await button(app.nodes.get('campaign-actions'),words[app.locale].confirm).onclick();
}
const draft=app=>byName(app.nodes.get('campaign-sheet'),'words')?.value;
const retry=app=>button(app.nodes.get('campaign-actions'),words[app.locale].retry).onclick();
const accepted=()=>play(3,{recent:[exchange(line)]});
const received=view=>({...view,speechReceived:true});
const speechRead=raw=>{ const {gameId,...checkSpeech}=JSON.parse(raw); return {gameId,checkSpeech}; };


const checkbox=app=>walk(app.nodes.get('campaign-sheet')).find(node=>node.type==='checkbox'&&node.parentElement?.parentElement?.className==='voice-controls');
async function auto(app,enabled) {
  const check=checkbox(app); assert.ok(check);check.checked=enabled;await check.onchange();await tick();
  if(enabled) {app.sources.at(-1).onended();await tick();}
}
const scene=()=>({...accepted(),answer:exchange(line).gm});
for(const locale of ['RU','EN']) for(const enabled of [true,false]) test(locale+' explicit retry narrates accepted scene only with current auto consent '+enabled,async()=>{
  const app=await setup(play(),locale);if(enabled)await auto(app,true);
  const before=app.audioRequests.length;
  app.queue.push(response(null,503),response(null,503),response(play()),response(scene()));await speak(app);
  assert.equal(app.audioRequests.length,before);assert.equal(app.client.fault,'503');
  const original=app.sent[1];await retry(app);await tick();
  assert.equal(app.sent[2],original);assert.equal(app.sent[4],original);assert.equal(app.client.pending,null);
  assert.equal(checkbox(app).checked,enabled);
  assert.equal(app.audioRequests.length,before+(enabled?1:0));
  if(enabled){assert.equal(app.audioRequests.at(-1).headers['X-Table-View'],gameId+'/3/p1');app.sources.at(-1).onended();}
});
test('normal send speaks once; resume and retry without a pending command never replay it',async()=>{
  const app=await setup();await auto(app,true);const before=app.audioRequests.length;
  app.queue.push(response(scene()));await speak(app);await tick();
  assert.equal(app.audioRequests.length,before+1);app.sources.at(-1).onended();await tick();
  app.queue.push(response(scene()));await app.client.resume();await tick();assert.equal(app.audioRequests.length,before+1);
  app.queue.push(response(null,503),response(scene()));await app.client.resume();await retry(app);await tick();
  assert.equal(app.audioRequests.length,before+1);
});
test('recovery retry after an unchanged read narrates only the newly accepted scene',async()=>{
  const app=await setup();await auto(app,true);const before=app.audioRequests.length;
  app.queue.push(response(null,503),response(null,503),response(play()),response(play()),response(scene()));await speak(app);
  await app.client.resume();assert.equal(app.client.fault,null);assert.ok(app.client.pending);
  assert.equal(app.audioRequests.length,before);await retry(app);await tick();
  assert.equal(app.audioRequests.length,before+1);app.sources.at(-1).onended();
});
test('hidden document and handoff suppress retry narration',async()=>{
  for(const hidden of [true,false]){
    const app=await setup();await auto(app,true);const before=app.audioRequests.length;
    app.queue.push(response(null,503),response(null,503),response(play()),response(hidden?scene():{phase:'HANDOFF',revision:3,seat:'p2'}));await speak(app);
    app.document.hidden=hidden;await retry(app);await tick();assert.equal(app.audioRequests.length,before);
    if(!hidden)assert.equal(checkbox(app),undefined);
  }
});

for(const locale of ['RU','EN']) test(locale+' automatic speech retry speaks only the committed answer once',async()=>{
  const app=await setup(play(),locale);await auto(app,true);
  const before=app.audioRequests.length;
  app.queue.push(response(null,503),response(scene()));await speak(app);await tick();
  assert.equal(app.client.fault,null);assert.equal(app.client.pending,null);
  assert.equal(app.sent[2],app.sent[1]);assert.equal(app.sent.length,3);
  assert.equal(app.audioRequests.length,before+1);
  assert.equal(app.audioRequests.at(-1).headers['X-Table-View'],gameId+'/3/p1');
  app.sources.at(-1).onended();
});
