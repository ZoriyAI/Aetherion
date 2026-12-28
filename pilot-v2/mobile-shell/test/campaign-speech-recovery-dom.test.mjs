import test from 'node:test';
import assert from 'node:assert/strict';
import {startCampaign} from '../src/browser/campaign.mjs';
import {words} from '../src/browser/campaign-words.mjs';

// The existing Node DOM port exercises real renderers, forms and event handlers.
class Element {
  constructor(tag) { this.tagName=tag; this.children=[]; this.attributes={}; this.value=''; }
  append(node) { this.children.push(node); node.parent=this; }
  replaceChildren() { this.children=[]; this.text=''; }
  set textContent(value) { this.replaceChildren(); this.text=String(value); }
  get textContent() { return (this.text??'')+this.children.map(node=>node.textContent).join(' '); }
  setAttribute(key,value) { this.attributes[key]=value; }
  addEventListener() {}
  querySelectorAll(selector) { return walk(this).filter(node=>selector.split(',').includes(node.tagName)); }
  setCustomValidity(message) { this.validationMessage=message; }
  reportValidity() { return walk(this).every(node=>!node.validationMessage&&(!node.required||node.value)); }
}
const walk=node=>[node,...node.children.flatMap(walk)];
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
  const document={createElement:tag=>new Element(tag),documentElement:{},hidden:false,
    getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title'),addEventListener:(name,fn)=>{listeners[name]=fn;}};
  let sequence=0;
  const host={sessionStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},
    localStorage:{getItem:()=>locale},crypto:{getRandomValues:array=>array.fill(++sequence)},
    addEventListener:(name,fn)=>{listeners[name]=fn;},fetch:async(_,request)=>{
      sent.push(request.body); const result=queue.shift(); assert.ok(result,'unexpected request');
      if(result instanceof Error) throw result; return result;
    }};
  const app=startCampaign(document,host); while(app.client.busy) await tick();
  return {...app,nodes,listeners,sent,queue,values,locale};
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

for(const locale of ['RU','EN']) test(locale+' lost accepted SPEAK clears its draft after exact explicit retry',async()=>{
  const app=await setup(play(),locale); app.queue.push(new Error('offline'),response(accepted()));
  await speak(app,'  '+line.words+'  ');
  assert.equal(app.state.speech.words,'  '+line.words+'  ');
  assert.ok(app.client.pending); const original=app.sent[1];
  await retry(app);
  assert.equal(app.sent[2],original,'retry preserves the complete operation envelope');
  assert.equal(app.client.pending,null); assert.equal(app.values.get('p2campaignOperation'),'null');
  assert.equal(draft(app),'','an accepted utterance must not become a new draft');
  assert.equal(app.sent.length,3,'settlement never sends another command');
});

for(const event of ['resume','visibilitychange','pageshow']) test(event+' reconciles a newly committed public SPEAK without resending',async()=>{
  const app=await setup(); app.queue.push(new Error('offline'),response(received(accepted())));
  await speak(app);
  if(event==='resume') await app.client.resume();
  else { app.listeners[event]({persisted:true}); while(app.client.busy) await tick(); }
  assert.equal(draft(app),''); assert.deepEqual(app.sent.map(JSON.parse).map(body=>body.verb??'READ'),['READ','SPEAK','READ']);
  assert.deepEqual(JSON.parse(app.sent[2]),speechRead(app.sent[1]));
  assert.equal(Object.hasOwn(app.client.view,'speechReceived'),false);
});

test('an unchanged save after 503 retains words and the exact retryable operation',async()=>{
  const app=await setup(); app.queue.push(response(null,503),response(play()),response(accepted()));
  await speak(app); const pending=structuredClone(app.client.pending),original=app.sent[1];
  await app.client.resume(); assert.deepEqual(app.client.pending,pending); assert.equal(app.state.speech.words,line.words);
  await retry(app); assert.equal(app.sent[3],original); assert.equal(draft(app),'');
});

for(const status of [400,403,409]) test(status+' rejection preserves unsent words through recovery',async()=>{
  const app=await setup(); app.queue.push(response(null,status));
  if(status===409) app.queue.push(response(play(3)));
  await speak(app); assert.equal(app.state.speech.words,line.words); assert.equal(app.client.pending,null);
  app.queue.push(response(play(status===409?3:2))); await retry(app);
  button(app.nodes.get('campaign-actions'),words.RU.change)?.onclick();
  assert.equal(draft(app),line.words); assert.equal(app.sent.filter(raw=>JSON.parse(raw).verb==='SPEAK').length,1);
});

test('foreign revision, an older identical exchange and an unrelated retry do not acknowledge SPEAK',async()=>{
  const old=exchange(line),before=play(2,{recent:[old]}); const app=await setup(before);
  app.queue.push(new Error('offline'),response(play(3,{recent:[old]})),response(play(3,{recent:[old]})));
  await speak(app); await app.client.resume(); assert.equal(draft(app),line.words);
  assert.equal(app.client.pending,null); await app.client.retry(); assert.equal(draft(app),line.words);
  assert.deepEqual(app.sent.map(JSON.parse).map(body=>body.verb??'READ'),['READ','SPEAK','READ','READ']);
});

test('unrelated new speech at the next revision and matching speech at a later revision retain the draft',async()=>{
  for(const view of [play(3,{recent:[exchange({...line,words:'Another intention.'})]}),play(4,{recent:[exchange(line)]})]){
    const app=await setup(); app.queue.push(new Error('offline'),response(view));
    await speak(app); await app.client.resume(); assert.equal(draft(app),line.words);
  }
});

for(const mode of ['retry','resume','direct']) test(mode+' acknowledgement preserves text edited during the attempt',async()=>{
  const app=await setup();
  if(mode==='direct'){
    let finish; const pending=new Promise(resolve=>{finish=resolve;});
    app.queue.push({ok:true,status:200,json:()=>pending});
    const sent=speak(app); await tick(); app.state.speech.words='My next different intention.';
    finish({status:200,view:accepted(),gameId}); await sent;
  } else {
    app.queue.push(new Error('offline'),response(mode==='resume'?received(accepted()):accepted())); await speak(app);
    app.state.speech.words='My next different intention.';
    if(mode==='retry') await retry(app); else await app.client.resume();
  }
  assert.equal(draft(app),'My next different intention.');
});

test('a retry acknowledgement clears a QUESTION even when no public history entry exists',async()=>{
  const app=await setup(); const view=play(3,{answer:{kind:'ANSWER',reply:'An open gate.',development:''}});
  app.queue.push(new Error('offline'),response(view)); await speak(app,'What is here?','QUESTION');
  await retry(app); assert.equal(draft(app),''); assert.equal(app.sent[2],app.sent[1]);
});

test('a newly projected identical intention without a receipt does not acknowledge SPEAK',async()=>{
  const app=await setup(); app.queue.push(new Error('offline'),response(play(3,{pending:line,answer:{kind:'ASK',reply:'Which gate?',development:''}})));
  await speak(app); await app.client.resume(); assert.equal(draft(app),line.words);
  assert.ok(app.nodes.get('campaign-sheet').textContent.includes(line.words),'accepted intention stays visible separately');
});

test('unrelated successful CONTINUE leaves a speech draft intact',async()=>{
  const app=await setup(); app.state.speech.words='Not submitted.'; app.queue.push(response(play(3)));
  assert.equal(button(app.nodes.get('campaign-actions'),words.RU.CONTINUE),undefined);
  await button(app.nodes.get('campaign-sheet'),words.RU.CONTINUE).onclick(); assert.equal(draft(app),'Not submitted.');
});

test('handoff and changed seat discard previous private words and recovered commands without replay',async()=>{
  for(const view of [{phase:'HANDOFF',revision:3,seat:'p2'},play(3,{seat:'p2'})]){
    const app=await setup(); app.queue.push(new Error('offline'),response(view)); await speak(app); await app.client.resume();
    assert.equal(app.state.speech.words,undefined); assert.equal(app.client.pending,null);
    assert.equal(app.nodes.get('campaign-sheet').textContent.includes(line.words),false); assert.equal(app.sent.length,3);
    if(view.phase==='HANDOFF') assert.deepEqual(app.nodes.get('campaign-actions').children.map(node=>node.textContent),[words.RU.reveal]);
  }
});

test('reload after a lost accepted SPEAK reads the committed save and never retries automatically',async()=>{
  const app=await setup(); app.queue.push(new Error('offline')); await speak(app);
  const restarted=await setup(accepted(),'RU',app.values);
  assert.equal(restarted.client.pending,null); assert.equal(draft(restarted),'');
  assert.deepEqual(restarted.sent.map(JSON.parse),[speechRead(app.sent[1])]);
});

test('ordinary successful SPEAK clears only its submitted draft',async()=>{
  const app=await setup(); app.queue.push(response(accepted())); await speak(app);
  assert.equal(draft(app),''); assert.equal(app.sent.length,2);
});

test('replacing the draft object preserves a newly entered identical phrase',async()=>{
  const app=await setup(); app.queue.push(new Error('offline'),response(accepted())); await speak(app);
  app.state.speech={...app.state.speech}; await retry(app); assert.equal(draft(app),line.words);
});

test('an unchanged pre-existing pending intention does not acknowledge another SPEAK',async()=>{
  const before=play(2,{pending:line}),app=await setup(before);
  app.queue.push(new Error('offline'),response({...before,revision:3})); await speak(app); await app.client.resume();
  assert.equal(draft(app),line.words);
});

test('matching text with a different kind or thread is not a projection acknowledgement',async()=>{
  for(const other of [{...line,kind:'QUESTION'},{...line,kind:'FOLLOW',thread:'CENTRAL'}]){
    const app=await setup(); app.queue.push(new Error('offline'),response(play(3,{recent:[exchange(other)]})));
    await speak(app); await app.client.resume(); assert.equal(draft(app),line.words);
  }
});

test('even newly appended identical public speech never substitutes for an exact receipt',async()=>{
  const previous=Array.from({length:6},(_,i)=>exchange({...line,words:'Earlier intention '+i}));
  for(const changedPrefix of [false,true]){
    const recent=[...previous.slice(1),exchange(line)];
    if(changedPrefix) recent[0]=exchange({...line,words:'Unrelated replacement.'});
    const app=await setup(play(2,{recent:previous})); app.queue.push(new Error('offline'),response(play(3,{recent})));
    await speak(app); await app.client.resume(); assert.equal(draft(app),line.words);
  }
});

test('a full unchanged history of repeated identical words is not acknowledgement evidence',async()=>{
  const before=play(2,{recent:Array.from({length:6},()=>exchange(line))}),app=await setup(before);
  app.queue.push(new Error('offline'),response({...before,revision:3})); await speak(app); await app.client.resume();
  assert.equal(draft(app),line.words);
});

test('QUESTION after sleep is acknowledged by a read receipt without public history or implicit dispatch',async()=>{
  const app=await setup(); app.queue.push(new Error('offline'),response(received(play(3))));
  await speak(app,'What is here?','QUESTION'); await app.client.resume(); assert.equal(draft(app),'');
  assert.deepEqual(app.sent.map(JSON.parse).map(body=>body.verb??'READ'),['READ','SPEAK','READ']);
  assert.deepEqual(JSON.parse(app.sent[2]),speechRead(app.sent[1]));
});

test('default FREE is captured even when the draft kind has not been explicitly selected',async()=>{
  const app=await setup(); app.state.speech={words:line.words}; app.queue.push(response(accepted()));
  await app.client.command('SPEAK',{line,confirmed:true}); assert.equal(draft(app),'');
});
