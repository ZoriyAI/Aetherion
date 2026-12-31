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

async function setup(initial=play(),locale='RU',values=new Map(),initialResponse=response(initial),time={}) {
  const nodes=new Map(['campaign-sheet','campaign-actions','campaign-status','stage','lang','title'].map(id=>[id,new Element('div')]));
  const listeners={},sent=[],queue=[initialResponse];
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
  const app=startCampaign(document,{...host,...time}); while(app.client.busy) await tick();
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

test('waiting for a real SPEAK updates the elapsed time without issuing a second command',async()=>{
  let now=0,scheduled;
  const clock={performance:{now:()=>now},setTimeout(fn){scheduled=fn;return 1;},clearTimeout(){scheduled=null;}};
  const request=Promise.withResolvers(),app=await setup(play(),'RU',new Map(),response(play()),clock);
  app.queue.push(request.promise);
  const sending=speak(app);
  await tick();
  const before=app.sent.slice(),status=app.nodes.get('campaign-status');
  assert.equal(JSON.parse(before.at(-1)).verb,'SPEAK');
  assert.equal(typeof scheduled,'function');
  now=56000;scheduled();
  assert.match(status.textContent,/56/);
  assert.deepEqual(app.sent,before);
  const late=scheduled;
  request.resolve(response(accepted()));
  await sending;
  late();
  assert.equal(scheduled,null);
  assert.equal(status.textContent,'');
  assert.deepEqual(app.sent,before);
});
const received=view=>({...view,speechReceived:true});
const speechRead=raw=>{ const {gameId,...checkSpeech}=JSON.parse(raw); return {gameId,checkSpeech}; };

function compose(app,value=line.words) {
  const input=byName(app.nodes.get('campaign-sheet'),'words');
  input.value=value; input.oninput();
  return input;
}
const storedDraft=app=>JSON.parse(app.values.get('p2campaignDraft')??'null');

for(const locale of ['RU','EN']) for(const reviewing of [false,true]) test(locale+' reload restores only the same-seat unsent '+(reviewing?'review':'draft'),async()=>{
  const app=await setup(play(),locale),original='  '+line.words+'  ';
  const input=compose(app,original);
  if(reviewing)input.parent.parent.onsubmit({preventDefault(){}});
  const restarted=await setup(play(),locale,app.values);
  assert.equal(restarted.state.speech.words,original);
  if(reviewing) {
    assert.equal(restarted.state.review.words,line.words);
    assert.ok(restarted.nodes.get('campaign-sheet').textContent.includes(line.words));
    button(restarted.nodes.get('campaign-actions'),words[locale].change).onclick();
  }
  assert.equal(draft(restarted),original);
  assert.deepEqual(restarted.sent.map(JSON.parse),[{}],'restoring text never submits a command');
});

for(const status of [400,403,409]) test('reload preserves words after explicit '+status+' rejection at the same revision',async()=>{
  const app=await setup(); app.queue.push(response(null,status));
  if(status===409)app.queue.push(response(play()));
  await speak(app);
  assert.equal(app.client.pending,null);
  const restarted=await setup(play(),'RU',app.values);
  assert.equal(restarted.state.speech.words,line.words);
  assert.deepEqual(restarted.sent.map(JSON.parse),[{}]);
});

for(const boundary of ['revision','seat','game','handoff']) test('reload discards a draft across the '+boundary+' boundary',async()=>{
  const app=await setup(); compose(app);
  assert.equal(storedDraft(app).speech.words,line.words);
  const view=boundary==='handoff'?{phase:'HANDOFF',revision:3,seat:'p2'}:
    boundary==='revision'?play(3):boundary==='seat'?play(2,{seat:'p2'}):play();
  const initial=boundary==='game'?{ok:true,status:200,json:async()=>({status:200,view,gameId:'b'.repeat(32)})}:response(view);
  const restarted=await setup(view,'RU',app.values,initial);
  assert.equal(restarted.state.speech.words,undefined);
  assert.equal(restarted.nodes.get('campaign-sheet').textContent.includes(line.words),false);
  assert.equal(storedDraft(restarted),null);
  const again=await setup(play(),'RU',app.values);
  assert.equal(draft(again),'','discarded text cannot return with a previous scope');
});

test('a dispatched operation takes priority over a stored draft without changing its bytes',async()=>{
  const app=await setup(); app.queue.push(new Error('offline')); await speak(app);
  const pending=app.values.get('p2campaignOperation');
  app.values.set('p2campaignDraft',JSON.stringify({gameId,seat:'p1',revision:2,speech:{kind:'FREE',words:'Another unsent text.'},review:false}));
  const restarted=await setup(play(),'RU',app.values);
  assert.equal(restarted.state.speech.words,undefined);
  assert.equal(storedDraft(restarted),null);
  assert.equal(restarted.values.get('p2campaignOperation'),pending);
  assert.deepEqual(restarted.sent.map(JSON.parse),[speechRead(pending)]);
});

test('accepted speech clears its saved draft and cannot reappear after reload',async()=>{
  const app=await setup(); compose(app); assert.ok(storedDraft(app));
  app.queue.push(response(accepted())); await speak(app);
  assert.equal(storedDraft(app),null);
  const restarted=await setup(accepted(),'RU',app.values);
  assert.equal(draft(restarted),''); assert.equal(restarted.client.pending,null);
});

test('erasing the unsent text clears its stored draft',async()=>{
  const app=await setup(); compose(app); assert.ok(storedDraft(app));
  compose(app,''); assert.equal(storedDraft(app),null);
});

test('draft storage failure keeps the in-memory text and exposes the existing storage warning',async()=>{
  class FailedDraftWrite extends Map {set(key,value){if(key==='p2campaignDraft')throw Error('fixture quota');return super.set(key,value);}}
  const app=await setup(play(),'RU',new FailedDraftWrite());
  compose(app); app.draw();
  assert.equal(app.state.speech.words,line.words);
  assert.equal(app.client.storageFault,true);
  assert.ok(app.nodes.get('campaign-sheet').textContent.includes(words.RU.storage));
});

test('a FOLLOW draft preserves its last selected target and can remain incomplete',async()=>{
  const app=await setup(); compose(app);
  const kind=byName(app.nodes.get('campaign-sheet'),'kind');kind.value='FOLLOW';kind.onchange();app.draw();
  let restarted=await setup(play(),'RU',app.values);
  assert.equal(restarted.state.speech.kind,'FOLLOW');assert.equal(draft(restarted),line.words);
  const thread=byName(restarted.nodes.get('campaign-sheet'),'thread');thread.value='SIDE';thread.onchange();
  restarted=await setup(play(),'RU',app.values);
  assert.equal(restarted.state.speech.thread,'SIDE');assert.equal(draft(restarted),line.words);
});

test('saved text is not adopted or shown before a successful canonical resume',async()=>{
  const app=await setup(); compose(app);
  const restarted=await setup(play(),'RU',app.values,response(null,503));
  assert.equal(restarted.state.speech.words,undefined);
  assert.equal(restarted.nodes.get('campaign-sheet').textContent.includes(line.words),false);
  assert.ok(storedDraft(restarted));
  restarted.queue.push(response(play()));await restarted.client.resume();
  assert.equal(draft(restarted),line.words);
  assert.deepEqual(restarted.sent.map(JSON.parse),[{},{}]);
});

for(const corrupt of ['{','[]',JSON.stringify({gameId,seat:'p1',revision:2,review:false,speech:{kind:'FREE',words:line.words,audio:'forbidden'}}),
  JSON.stringify({gameId,seat:'p1',revision:2,review:true,speech:{kind:'FOLLOW',words:line.words}}),
  JSON.stringify({gameId,seat:'p1',revision:2,review:false,speech:{kind:'FREE',words:'x'.repeat(513)}})])
test('malformed stored text cannot render or become a command: '+corrupt.slice(0,12),async()=>{
  const app=await setup(play(),'RU',new Map([['p2campaignDraft',corrupt]]));
  assert.equal(app.client.storageFault,true);assert.equal(app.client.fault,null);
  assert.equal(draft(app),'');assert.equal(storedDraft(app),null);
  assert.deepEqual(app.sent.map(JSON.parse),[{}]);
});

test('a failed draft read preserves normal campaign startup and warns without logging text',async()=>{
  class FailedDraftRead extends Map {get(key){if(key==='p2campaignDraft')throw Error('fixture access');return super.get(key);}}
  const app=await setup(play(),'RU',new FailedDraftRead());
  assert.equal(app.client.loaded,true);assert.equal(app.client.storageFault,true);assert.equal(draft(app),'');
});

for(const kind of ['ASK','RULE']) for(const locale of ['RU','EN']) test(locale+' '+kind+' clarification text remains memory-only during review, redraw and resume',async()=>{
  const view=play(2,{pending:line,answer:{kind,reply:'Which gate?',development:''}});
  const app=await setup(view,locale),input=compose(app,'The eastern gate.');
  input.parent.parent.onsubmit({preventDefault(){}});
  app.nodes.get('lang').onclick();app.queue.push(response(view));await app.client.resume();
  assert.equal(app.state.speech.words,'The eastern gate.');
  assert.equal(app.state.review.words,'The eastern gate.');
  assert.equal(app.values.size,0,'clarification never creates a draft or null storage entry');
  const restarted=await setup(view,locale,app.values);
  assert.equal(draft(restarted),'');assert.deepEqual(restarted.sent.map(JSON.parse),[{}]);
});

for(const kind of ['ASK','RULE']) test(kind+' cannot restore ordinary stored text at an otherwise matching scope',async()=>{
  const app=await setup();compose(app);assert.ok(storedDraft(app));
  const view=play(2,{pending:line,answer:{kind,reply:'Which gate?',development:''}});
  const restarted=await setup(view,'RU',app.values);
  assert.equal(draft(restarted),'');assert.equal(storedDraft(restarted),null);
  assert.deepEqual(restarted.sent.map(JSON.parse),[{}]);
});

for(const kind of ['ASK','RULE']) test('entering '+kind+' clears persisted text while retaining the in-memory editor',async()=>{
  const app=await setup();compose(app);assert.ok(storedDraft(app));
  app.queue.push(response(play(3,{pending:line,answer:{kind,reply:'Which gate?',development:''}})));
  await app.client.resume();assert.equal(draft(app),line.words);assert.equal(storedDraft(app),null);
});

test('a read error preserves only the ordinary exact-scope draft without creating an operation',async()=>{
  const app=await setup();compose(app);const before=app.values.get('p2campaignDraft');
  app.queue.push(response(null,503));await app.client.resume();
  assert.equal(app.client.fault,'503');assert.equal(app.values.get('p2campaignDraft'),before);
  assert.equal(app.client.pending,null);assert.equal(app.values.has('p2campaignOperation'),false);
  const restarted=await setup(play(),'RU',app.values);
  assert.equal(draft(restarted),line.words);assert.deepEqual(restarted.sent.map(JSON.parse),[{}]);
});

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
  const app=await setup(); app.queue.push(response(null,503),response(null,503),response(play()),response(play()),response(accepted()));
  await speak(app); const pending=structuredClone(app.client.pending),original=app.sent[1];
  await app.client.resume(); assert.deepEqual(app.client.pending,pending); assert.equal(app.state.speech.words,line.words);
  assert.equal(app.sent[2],original); assert.deepEqual(JSON.parse(app.sent[3]),speechRead(original));
  await retry(app); assert.equal(app.sent[5],original); assert.equal(draft(app),'');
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

for(const failure of [500,502,503,504,'network']) test('confirmed SPEAK recovers automatically once after '+failure,async()=>{
  const app=await setup();
  app.queue.push(failure==='network'?new TypeError('Load failed'):response(null,failure),response(accepted()));
  await speak(app);
  assert.equal(app.sent.length,3);
  assert.equal(app.sent[2],app.sent[1]);
  assert.equal(app.client.view.revision,3);
  assert.equal(app.client.busy,false);
  assert.equal(app.client.fault,null);
  assert.equal(app.client.pending,null);
  assert.equal(app.values.get('p2campaignOperation'),'null');
  assert.equal(draft(app),'');
});

test('two missing deliveries use one read-only receipt and no third command',async()=>{
  const app=await setup();
  app.queue.push(response(null,503),new TypeError('Load failed'),response(received(accepted())));
  await speak(app);
  assert.equal(app.sent.length,4);
  assert.equal(app.sent[1],app.sent[2]);
  assert.deepEqual(JSON.parse(app.sent[3]),speechRead(app.sent[1]));
  assert.equal(app.client.busy,false);
  assert.equal(app.client.pending,null);
  assert.equal(app.client.fault,null);
  assert.equal(app.client.view.revision,3);
  assert.equal(draft(app),'');
});

test('no receipt after exhaustion unlocks the UI with one recoverable draft and no auto-loop',async()=>{
  const app=await setup();
  app.queue.push(response(null,503),response(null,503),response(play()));
  await speak(app);
  assert.equal(app.sent.length,4);
  assert.equal(app.sent[1],app.sent[2]);
  assert.deepEqual(JSON.parse(app.sent[3]),speechRead(app.sent[1]));
  assert.equal(app.client.busy,false);
  assert.equal(app.client.fault,'503');
  assert.equal(app.state.speech.words,line.words);
  assert.equal(app.values.get('p2campaignOperation'),app.sent[1]);
  app.queue.push(response(accepted())); await retry(app);
  assert.equal(app.sent[4],app.sent[1]);
  assert.equal(draft(app),'');
});

test('conflict on automatic retry refreshes the actual seat with no further writes',async()=>{
  const app=await setup();
  app.queue.push(response(null,502),response(null,409),response({seat:'p2',revision:3,phase:'HANDOFF'}));
  await speak(app);
  assert.equal(app.sent[1],app.sent[2]);
  assert.deepEqual(app.sent.map(JSON.parse).map(x=>x.verb??'READ'),['READ','SPEAK','SPEAK','READ']);
  assert.equal(app.client.busy,false);
  assert.equal(app.client.view.seat,'p2');
  assert.equal(app.client.pending,null);
  assert.deepEqual(app.state.speech,{});
});

test('an expired command budget cancels the scheduled retry, preserving manual recovery',async()=>{
  const app=await setup(); app.client.timeoutMs=15;
  app.queue.push(response(null,503));
  await speak(app);
  assert.equal(app.sent.length,2);
  assert.equal(app.client.busy,false);
  assert.ok(app.client.pending);
  assert.equal(app.state.speech.words,line.words);
});

test('opening draw failure releases the table and keeps exactly one unsent operation',async()=>{
  const app=await setup(),draw=app.client.changed;
  let draws=0;
  app.client.changed=(...args)=>{if (++draws===1) throw Error('private render data'); draw(...args);};
  assert.equal(await app.client.command('SPEAK',{line,confirmed:true}),false);
  assert.equal(app.client.busy,false);
  assert.equal(app.client.fault,'RENDER_FAILED');
  assert.equal(app.sent.length,1);
  assert.equal(app.client.pending.verb,'SPEAK');
  app.queue.push(response(accepted()));
  assert.equal(await app.client.retry(),true);
  assert.equal(app.sent.length,2);
  assert.equal(app.client.pending,null);
});

test('a failed final draw can repaint once but cannot replay committed speech',async()=>{
  const app=await setup(),draw=app.client.changed;
  let draws=0;
  app.client.changed=(...args)=>{if (++draws===2) throw Error('private render data'); draw(...args);};
  app.queue.push(response(accepted()));
  await speak(app);
  assert.equal(draws,3); assert.equal(app.client.busy,false);
  assert.equal(app.client.view.revision,3);
  assert.equal(app.client.pending,null);
  assert.equal(draft(app),''); assert.equal(app.sent.length,2);
});

for(const phase of ['headers','body','retry','receipt']) test('timeout settles before a late '+phase+' completion and protects a later refresh',async()=>{
  const app=await setup(),delayed=Promise.withResolvers();
  const late=phase==='receipt'?received(accepted()):accepted();
  const deferred={...response(late),json:async()=>{await delayed.promise; return response(late).json();}};
  if (phase==='retry'||phase==='receipt') app.queue.push(response(null,503));
  if (phase==='receipt') app.queue.push(response(null,503));
  app.client.timeoutMs=app.queue.length ? 500 : 25;
  app.queue.push(phase==='headers'?delayed.promise:deferred);
  let released=false;
  const timer=setTimeout(()=>{released=true;delayed.resolve(response(late));},app.client.timeoutMs+750);
  try {
    await speak(app);
    assert.equal(released,false,'client must release before the ignored request returns');
    assert.equal(app.client.busy,false);
    assert.equal(app.client.fault,'TIMEOUT');
    assert.equal(app.client.view.revision,2);
    assert.equal(app.values.get('p2campaignOperation'),app.sent[1]);
    app.queue.push(response({phase:'HANDOFF',revision:4,seat:'p2'}));
    assert.equal(await app.client.resume(),true);
    delayed.resolve(response(late)); await tick();
    assert.equal(app.client.view.seat,'p2'); assert.equal(app.client.view.revision,4);
    assert.deepEqual(app.state.speech,{});
    assert.equal(app.client.pending,null);
  } finally { clearTimeout(timer); delayed.resolve(response(late)); }
});

test('failed read-only probe cannot reject the original operation',async()=>{
  for(const status of [400,403,409]){
    const app=await setup();
    app.queue.push(response(null,503),response(null,503),response(null,status));
    await speak(app);
    assert.equal(app.sent.length,4); assert.equal(app.client.busy,false);
    assert.equal(app.values.get('p2campaignOperation'),app.sent[1]);
    assert.equal(app.state.speech.words,line.words);
    app.queue.push(response(accepted())); await retry(app);
    assert.equal(app.sent[4],app.sent[1]);
    assert.equal(app.client.pending,null);
  }
});

test('a stale or skipped SPEAK revision never acknowledges the pending words',async()=>{
  for(const revision of [2,4]){
    const app=await setup(); app.queue.push(response(play(revision)));
    await speak(app);
    assert.equal(app.client.fault,'INVALID_RESPONSE');
    assert.equal(app.client.view.revision,2);
    assert.equal(app.values.get('p2campaignOperation'),app.sent[1]);
    assert.equal(app.state.speech.words,line.words);
  }
});

for(const locale of ['RU','EN'])for(const failure of ['offline','503','timeout'])test(locale+' pending PASS conceals the old observer before acknowledgement and throughout '+failure+' recovery',async()=>{
  const privateReply='Only the old observer knows this.';
  const previous=play(2,{answer:{kind:'ANSWER',reply:privateReply,development:''}});
  const app=await setup(previous,locale);
  compose(app,'Unsent old observer draft');
  const next=byName(app.nodes.get('campaign-sheet'),'next');
  next.value='p2';next.onchange();
  const form=next.parent.parent,delayed=Promise.withResolvers();
  app.queue.push(delayed.promise);
  try {
    if(failure==='timeout')app.client.timeoutMs=15;
    form.onsubmit({preventDefault(){}});
    form.onsubmit({preventDefault(){}});
    const sent=app.sent.at(-1);
    assert.equal(JSON.parse(sent).verb,'PASS');
    assert.equal(app.sent.length,2,'two submits dispatch one operation');
    assert.equal(byName(app.nodes.get('campaign-sheet'),'words'),undefined,'pending PASS removes the actual draft node');
    assert.equal(app.nodes.get('campaign-sheet').textContent.includes(privateReply),false);
    assert.equal(app.nodes.get('campaign-sheet').textContent.includes(words[locale].handoff),true);
    assert.equal(app.nodes.get('campaign-actions').children.length,0,'only authoritative HANDOFF may offer reveal');
    assert.equal(storedDraft(app),null);
    assert.equal(app.nodes.get('campaign-status').textContent,words[locale].recovery);
    if(failure==='offline')delayed.reject(new TypeError('offline'));
    else if(failure==='503')delayed.resolve(response(null,503));
    while(app.client.busy)await tick();
    assert.equal(app.client.pending?.verb,'PASS');
    assert.equal(byName(app.nodes.get('campaign-sheet'),'words'),undefined);
    assert.equal(app.nodes.get('campaign-sheet').textContent.includes(privateReply),false);
    assert.equal(app.sent.length,2,'uncertain PASS never retries automatically');
    assert.equal(app.values.get('p2campaignOperation'),sent);
    app.queue.push(response(previous));
    await app.client.resume();
    assert.equal(app.client.pending?.verb,'PASS','an unchanged read cannot acknowledge a write');
    assert.equal(byName(app.nodes.get('campaign-sheet'),'words'),undefined);
    assert.equal(app.nodes.get('campaign-sheet').textContent.includes(privateReply),false);
    const curtain={phase:'HANDOFF',revision:3,seat:'p2'};
    app.queue.push(response(curtain));
    await retry(app);
    assert.equal(app.sent.at(-1),sent,'manual retry preserves the exact operation');
    assert.equal(app.client.pending,null);
    assert.deepEqual(app.state.speech,{});
    assert.equal(app.nodes.get('campaign-sheet').textContent.includes(privateReply),false);
    assert.equal(byName(app.nodes.get('campaign-sheet'),'words'),undefined);
    assert.ok(button(app.nodes.get('campaign-actions'),words[locale].reveal));
    delayed.resolve(response(previous));await tick();
    assert.deepEqual(app.client.view,curtain,'a late result cannot reopen the old observer');
  } finally {delayed.resolve(response(previous));while(app.client.busy)await tick();}
});

for(const locale of ['RU','EN'])test(locale+' readback after a lost PASS acknowledgement reaches HANDOFF without a second mutation',async()=>{
  const app=await setup(play(),locale);compose(app,'Old private draft');
  const next=byName(app.nodes.get('campaign-sheet'),'next');next.value='p2';next.onchange();
  app.queue.push(new TypeError('response lost after commit'));
  next.parent.parent.onsubmit({preventDefault(){}});while(app.client.busy)await tick();
  assert.equal(app.client.pending?.verb,'PASS');
  app.queue.push(response({phase:'HANDOFF',revision:3,seat:'p2'}));
  await app.client.resume();
  assert.deepEqual(app.sent.map(raw=>JSON.parse(raw).verb??'READ'),['READ','PASS','READ']);
  assert.equal(app.client.pending,null);
  assert.equal(byName(app.nodes.get('campaign-sheet'),'words'),undefined);
  assert.deepEqual(app.state.speech,{});
});

const editSpeech=app=>button(app.nodes.get('campaign-actions'),words[app.locale].speechEdit).onclick();
for (const locale of ['RU','EN']) test(locale+' explicit fresh check returns unreceived words to editable draft without resending',async()=>{
  const app=await setup(play(),locale),original='  '+line.words+'  ';
  app.queue.push(new Error('offline'));await speak(app,original);
  const pending=app.values.get('p2campaignOperation');
  app.queue.push(response(play()));await editSpeech(app);
  assert.deepEqual(JSON.parse(app.sent.at(-1)),speechRead(pending));
  assert.equal(app.client.pending,null);assert.equal(app.client.fault,null);
  assert.equal(draft(app),original);assert.equal(app.state.review,null);
  assert.equal(app.sent.length,3);assert.equal(storedDraft(app).speech.words,original);
  const restarted=await setup(play(),locale,app.values);
  assert.equal(draft(restarted),original);assert.deepEqual(restarted.sent.map(JSON.parse),[{}]);
});

test('reload offers an explicit fresh check without restoring pending words before that read',async()=>{
  const app=await setup();app.queue.push(new Error('offline'));await speak(app);
  const pending=app.values.get('p2campaignOperation');
  const restarted=await setup(play(),'RU',app.values);
  assert.equal(draft(restarted),undefined);assert.equal(restarted.state.speech.words,undefined);
  restarted.queue.push(response(play()));await editSpeech(restarted);
  assert.equal(draft(restarted),line.words);assert.equal(restarted.client.pending,null);
  assert.deepEqual(restarted.sent.map(JSON.parse),[speechRead(pending),speechRead(pending)]);
});

for (const kind of ['FREE','QUESTION']) test(kind+' exact receipt from explicit check settles once and never restores accepted text',async()=>{
  const app=await setup();app.queue.push(new Error('offline'));await speak(app,line.words,kind);
  const pending=app.values.get('p2campaignOperation');
  app.queue.push(response(received(play(3))));await editSpeech(app);
  assert.equal(app.client.pending,null);assert.equal(draft(app),'');assert.equal(storedDraft(app),null);
  assert.deepEqual(JSON.parse(app.sent.at(-1)),speechRead(pending));
  assert.equal(app.sent.length,3);assert.equal(button(app.nodes.get('campaign-actions'),words.RU.speechEdit),undefined);
});

for (const failure of ['503','malformed','seat','revision','handoff','game']) test('explicit edit check retains pending and hides text on '+failure,async()=>{
  const app=await setup();app.queue.push(new Error('offline'));await speak(app);
  const pending=app.values.get('p2campaignOperation');
  const view=failure==='seat'?play(3,{seat:'p2'}):failure==='revision'?play(3):failure==='handoff'?{phase:'HANDOFF',revision:3,seat:'p2'}:play();
  app.queue.push(failure==='503'?response(null,503):failure==='malformed'?response({...play(),speechReceived:false}):failure==='game'?
    {ok:true,status:200,json:async()=>({status:200,view,gameId:'b'.repeat(32)})}:response(view));
  await editSpeech(app);
  assert.equal(app.values.get('p2campaignOperation'),pending);assert.ok(app.client.pending);assert.ok(app.client.fault);
  assert.equal(byName(app.nodes.get('campaign-sheet'),'words'),undefined);
  assert.equal(app.nodes.get('campaign-sheet').textContent.includes(line.words),false);
  assert.equal(app.sent.length,3);assert.equal(storedDraft(app),null);
  // A subsequent canonical read can still reach the authoritative neutral curtain.
  app.queue.push(response({phase:'HANDOFF',revision:4,seat:'p2'}));await button(app.nodes.get('campaign-actions'),words.RU.refresh).onclick();
  assert.equal(app.client.pending,null);assert.deepEqual(app.state.speech,{});
  assert.equal(app.nodes.get('campaign-sheet').textContent.includes(line.words),false);
});

test('unconfirmed QUESTION can return to draft only after its own exact fresh check',async()=>{
  const app=await setup(),question={...line,kind:'QUESTION',words:'What can I see?'};
  app.queue.push(new Error('offline'));await app.client.command('SPEAK',{line:question,confirmed:false});
  assert.equal(app.client.pending.input.confirmed,false);
  const pending=app.values.get('p2campaignOperation');
  app.queue.push(response(play()));await editSpeech(app);
  assert.deepEqual(JSON.parse(app.sent.at(-1)),speechRead(pending));
  assert.equal(draft(app),question.words);assert.equal(app.state.speech.kind,'QUESTION');assert.equal(app.state.review,null);
  assert.equal(app.client.pending,null);assert.equal(app.sent.length,3);
});

test('edit check lock suppresses duplicate clicks and discards no pending bytes before fresh result',async()=>{
  const app=await setup();app.queue.push(new Error('offline'));await speak(app);
  const pending=app.values.get('p2campaignOperation'),delayed=Promise.withResolvers();app.queue.push(delayed.promise);
  const editing=editSpeech(app);await tick();
  assert.equal(app.client.busy,true);assert.equal(app.values.get('p2campaignOperation'),pending);
  assert.equal(await app.client.checkSpeechForEdit(),null);assert.equal(app.sent.length,3);
  delayed.resolve(response(play()));await editing;assert.equal(draft(app),line.words);
});

test('edit check timeout preserves pending and ignores a late apparent success',async()=>{
  const app=await setup();app.queue.push(new Error('offline'));await speak(app);
  const pending=app.values.get('p2campaignOperation'),delayed=Promise.withResolvers();
  app.client.timeoutMs=5;app.queue.push(delayed.promise);await editSpeech(app);
  assert.equal(app.client.fault,'TIMEOUT');assert.equal(app.values.get('p2campaignOperation'),pending);
  assert.equal(draft(app),undefined);assert.equal(app.client.busy,false);
  delayed.resolve(response(play()));await tick();
  assert.equal(app.values.get('p2campaignOperation'),pending);assert.equal(draft(app),undefined);
});

test('a read cannot release a replacement pending operation',async()=>{
  const app=await setup();app.queue.push(new Error('offline'));await speak(app);
  const delayed=Promise.withResolvers();app.queue.push(delayed.promise);
  const editing=editSpeech(app);await tick();
  const replacement={...app.client.pending,operation:'c'.repeat(32)};app.client.pending=replacement;app.client.persist();
  delayed.resolve(response(play()));await editing;
  assert.equal(app.client.pending,replacement);assert.equal(app.client.fault,'SPEECH_CANCELLED');
  assert.equal(draft(app),undefined);assert.equal(app.sent.length,3);
});

test('a receipt outside the exact next revision never permits edit or acknowledgment',async()=>{
  const app=await setup();app.queue.push(new Error('offline'));await speak(app);
  const pending=app.values.get('p2campaignOperation');
  app.queue.push(response(received(play(4))));await editSpeech(app);
  assert.equal(app.client.fault,'INVALID_RESPONSE');assert.equal(app.values.get('p2campaignOperation'),pending);
  assert.equal(draft(app),undefined);assert.equal(app.sent.length,3);
});

test('pending phone handoff never offers or executes speech edit recovery',async()=>{
  const app=await setup();compose(app,'Private words before passing.');
  const next=byName(app.nodes.get('campaign-sheet'),'next');next.value='p2';next.onchange();
  app.queue.push(new Error('offline'));next.parent.parent.onsubmit({preventDefault(){}});
  while(app.client.busy)await tick();
  assert.equal(app.client.pending.verb,'PASS');const before=app.sent.slice();
  assert.equal(button(app.nodes.get('campaign-actions'),words.RU.speechEdit),undefined);
  assert.equal(await app.client.checkSpeechForEdit(),null);assert.deepEqual(app.sent,before);
  assert.equal(app.nodes.get('campaign-sheet').textContent.includes('Private words before passing.'),false);
});

test('corrupt speech owner in storage is never read or returned to a different seat',async()=>{
  const app=await setup();app.queue.push(new Error('offline'));await speak(app);
  const invalid=JSON.parse(app.values.get('p2campaignOperation'));
  invalid.input.line={...invalid.input.line,seat:'p2',words:'Personal words from seat two'};
  app.values.set('p2campaignOperation',JSON.stringify(invalid));
  const restarted=await setup(play(),'RU',app.values);
  assert.equal(restarted.client.pending,null);
  assert.equal(restarted.client.storageFault,true);
  assert.deepEqual(restarted.sent.map(JSON.parse),[{}]);
  assert.notEqual(draft(restarted),invalid.input.line.words);
});

test('changed owner during the fresh receipt read cannot open a foreign draft',async()=>{
  const app=await setup();app.queue.push(new Error('offline'));await speak(app);
  const delayed=Promise.withResolvers();app.queue.push(delayed.promise);
  const editing=editSpeech(app);await tick();
  app.client.pending.input.line={...line,seat:'p2',words:'Other seat'};
  delayed.resolve(response(play()));await editing;
  assert.equal(draft(app),undefined);
  assert.ok(app.client.pending);
});
