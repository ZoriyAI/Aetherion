import test from 'node:test';
import assert from 'node:assert/strict';
import {startCampaign} from '../src/browser/campaign.mjs';
import {words} from '../src/browser/campaign-words.mjs';

// Production renderers, handlers and recovery transport; synthetic campaign only.
class Element {
  constructor(tag) { this.tagName=tag; this.children=[]; this.attributes={}; this.value=''; }
  append(node) { this.children.push(node); node.parent=this; }
  replaceChildren() { this.children=[]; this.text=''; }
  set textContent(value) { this.replaceChildren(); this.text=String(value); }
  get textContent() { return (this.text??'')+this.children.map(node=>node.textContent).join(' '); }
  setAttribute(key,value) { this.attributes[key]=value; }
  addEventListener() {}
  querySelectorAll(selector) { return walk(this).filter(node=>selector.split(',').includes(node.tagName)); }
  querySelector(selector) { return selector==='textarea[name=words]' ? walk(this).find(node=>node.tagName==='textarea'&&node.name==='words') : null; }
  focus(options) { this.focusOptions=options; }
  scrollIntoView(options) { this.scrollOptions=options; }
  setCustomValidity(message) { this.validationMessage=message; }
  reportValidity() { return walk(this).every(node=>!node.validationMessage&&(!node.required||node.value)); }
}
const walk=node=>[node,...node.children.flatMap(walk)];
const named=(node,name)=>walk(node).find(item=>item.name===name);
const button=(node,label)=>walk(node).find(item=>item.tagName==='button'&&item.textContent===label);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const gameId='b'.repeat(32);
const intention={seat:'p1',kind:'FREE',thread:null,words:'I cross the river with the parcel.'};
const question={kind:'ASK',reply:'Which crossing do you use?',development:'The parcel is still yours.'};
const play=(revision=4,extra={})=>({phase:'PLAY',revision,seat:'p1',
  company:{starter:'p1',premise:'Synthetic river town',heroes:[{seat:'p1',character:'Ash',basis:'FIGHTER'},
    {seat:'p2',character:'Briar',basis:'BARD'}]},
  world:{place:'River',person:'Ferrier',need:'Storm',opening:'Quay',central:'Help',side:'Explore'},
  recent:[],decisions:{},...extra});
const ask=(revision=4)=>play(revision,{pending:intention,answer:question});
const response=(view,status=200)=>({ok:status===200,status,json:async()=>({status,view,...(view?{gameId}:{})})});

async function setup(initial=ask(),locale='RU',values=new Map()) {
  const nodes=new Map(['campaign-sheet','campaign-actions','campaign-status','stage','lang','title'].map(id=>[id,new Element('div')]));
  nodes.get('stage').append(nodes.get('campaign-sheet')); nodes.get('stage').append(nodes.get('campaign-actions'));
  const document={createElement:tag=>new Element(tag),documentElement:{},hidden:false,
    getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title'),addEventListener(){}};
  const sent=[],queue=[response(initial)];
  let sequence=0;
  const host={sessionStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},
    localStorage:{getItem:()=>locale},crypto:{getRandomValues:array=>array.fill(++sequence)},addEventListener(){},
    fetch:async(_,request)=>{
      sent.push(request.body); const result=queue.shift(); assert.ok(result,'unexpected request');
      if(result instanceof Error) throw result; return result;
    }};
  const app=startCampaign(document,host); while(app.client.busy) await tick();
  return {...app,nodes,sent,queue,values,locale};
}
const sheet=app=>app.nodes.get('campaign-sheet');
const actions=app=>app.nodes.get('campaign-actions');
const click=(app,key)=>(button(actions(app),words[app.locale][key])??button(sheet(app),words[app.locale][key])).onclick();
function enter(app,text) {
  const input=named(sheet(app),'words'); input.value=text; input.oninput(); return input;
}
function review(app,text) {
  const input=enter(app,text); input.parent.parent.onsubmit({preventDefault(){}});
}

for(const locale of ['RU','EN']) {
  for(const kind of ['ASK','RULE']) {
    test(locale+' '+kind+' puts clarification first and focuses the unsent reply without dispatch',async()=>{
      const app=await setup(play(4,{pending:intention,answer:{...question,kind}}),locale);
      const clarify=locale==='RU'?'Уточнить действие':'Clarify action';
      assert.deepEqual(actions(app).children.map(node=>node.textContent),[clarify,words[locale].cancel]);
      const input=enter(app,'The ferry.');
      await button(actions(app),clarify).onclick();
      assert.deepEqual(input.focusOptions,{preventScroll:true});
      assert.deepEqual(input.scrollOptions,{block:'center'});
      assert.equal(named(sheet(app),'words'),input);
      assert.equal(input.value,'The ferry.');
      assert.equal(app.state.review,null);
      assert.equal(app.sent.length,1);
      assert.ok(sheet(app).textContent.includes(question.reply));
      assert.ok(sheet(app).textContent.includes(intention.words));
      assert.ok(button(sheet(app),words[locale].CONTINUE));
      assert.equal(button(actions(app),words[locale].CONTINUE),undefined);
    });

    test(locale+' '+kind+' keeps a long intention available and expands it for final review',async()=>{
      const long={...intention,words:'A long request about the landing by the ferry. '.repeat(6).trim()};
      const app=await setup(play(4,{pending:long,answer:{...question,kind}}),locale);
      const label=locale==='RU'?'Уточнение действия':'Clarify this action';
      assert.ok(sheet(app).textContent.includes(label));
      assert.ok(!sheet(app).textContent.includes(locale==='RU'?'Требуется правило':'A rule is required'));
      const original=()=>walk(sheet(app)).find(node=>node.tagName==='blockquote'&&node.textContent===long.words);
      assert.equal(original().parent.tagName,'details');
      assert.ok(!original().parent.open);
      assert.equal(original().parent.children[0].tagName,'summary');
      assert.ok(original().parent.children[0].textContent);
      review(app,'I only look at the landing.');
      assert.equal(original().parent,sheet(app));
      assert.ok(sheet(app).textContent.includes(label));
      assert.ok(sheet(app).textContent.includes('I only look at the landing.'));
      assert.equal(app.sent.length,1);
    });

    test(locale+' '+kind+' review offers only send and edit, then restores the pending reply',async()=>{
      const app=await setup(play(4,{pending:intention,answer:{...question,kind}}),locale);
      review(app,'The ferry.');
      assert.deepEqual(actions(app).children.map(node=>node.textContent),[words[locale].confirm,words[locale].change]);
      assert.equal(button(sheet(app),words[locale].CONTINUE),undefined);
      assert.ok(sheet(app).textContent.includes(question.reply));
      assert.equal(app.sent.length,1);
      await click(app,'change');
      const input=named(sheet(app),'words');
      assert.equal(input.value,'The ferry.');
      assert.deepEqual(input.focusOptions,{preventScroll:true});
      assert.ok(sheet(app).textContent.includes(intention.words));
      assert.ok(button(sheet(app),words[locale].CONTINUE));
      assert.equal(app.sent.length,1);
    });
  }

  test(locale+' ASK reload and CONTINUE retain question, intention and an unsent reply without dispatching speech',async()=>{
    const app=await setup(ask(),locale);
    assert.ok(sheet(app).textContent.includes(question.reply));
    assert.ok(sheet(app).textContent.includes(intention.words));
    enter(app,'The ferry.');
    app.queue.push(response(ask(5))); await click(app,'CONTINUE');
    assert.equal(named(sheet(app),'words').value,'The ferry.');
    assert.ok(sheet(app).textContent.includes(question.reply));
    assert.deepEqual(app.sent.map(JSON.parse).map(body=>body.verb??'READ'),['READ','CONTINUE']);
    const reloaded=await setup(ask(5),locale,app.values);
    assert.ok(sheet(reloaded).textContent.includes(question.reply));
    assert.ok(sheet(reloaded).textContent.includes(intention.words));
    assert.equal(named(sheet(reloaded),'words').value,'');
    assert.deepEqual(reloaded.sent.map(JSON.parse),[{}]);
    assert.ok([...app.values.values()].every(value=>!value.includes(question.reply)&&!value.includes('The ferry.')));
  });

  test(locale+' short ASK answer is reviewed, sent as FREE once, and then cleared',async()=>{
    const app=await setup(ask(),locale); review(app,'  The ferry.  ');
    assert.equal(app.sent.length,1,'review never dispatches an utterance');
    assert.ok(sheet(app).textContent.includes(question.reply),'the GM question remains available during review');
    app.queue.push(response(play(5,{answer:{kind:'SCENE',reply:'You board the ferry.',development:''}})));
    await click(app,'confirm');
    const sent=JSON.parse(app.sent[1]);
    assert.equal(sent.verb,'SPEAK');
    assert.equal(sent.expected,4); assert.equal(sent.seat,'p1');
    assert.deepEqual(sent.input,{line:{seat:'p1',kind:'FREE',thread:null,words:'The ferry.'},confirmed:true});
    assert.equal(named(sheet(app),'words').value,''); assert.equal(app.sent.length,2);
  });

  test(locale+' explicit ASK cancellation clears the reply before a neutral HANDOFF and reload',async()=>{
    const app=await setup(ask(),locale); enter(app,'Unsubmitted private reply.');
    app.queue.push(response(play(5))); await click(app,'cancel');
    assert.equal(named(sheet(app),'words').value,'');
    assert.equal(sheet(app).textContent.includes(question.reply),false);
    const next=named(sheet(app),'next'); next.value='p2'; next.onchange();
    app.queue.push(response({phase:'HANDOFF',revision:6,seat:'p2'}));
    next.parent.parent.onsubmit({preventDefault(){}});
    while(app.client.busy) await tick();
    assert.deepEqual(JSON.parse(app.sent[2]).input,{next:'p2'});
    assert.deepEqual(actions(app).children.map(node=>node.textContent),[words[locale].reveal]);
    for(const text of [question.reply,intention.words,'Unsubmitted private reply.']) assert.equal(sheet(app).textContent.includes(text),false);
    assert.deepEqual(app.state.speech,{});
    const reloaded=await setup({phase:'HANDOFF',revision:6,seat:'p2'},locale,app.values);
    assert.deepEqual(actions(reloaded).children.map(node=>node.textContent),[words[locale].reveal]);
    assert.deepEqual(reloaded.sent.map(JSON.parse),[{}]);
  });
}

test('successful exact retry of a lost CANCEL also discards its unchanged ASK reply draft',async()=>{
  const app=await setup(); enter(app,'Do not leave this cancelled reply in the editor.');
  app.queue.push(new Error('offline'),response(play(5))); await click(app,'cancel');
  assert.ok(app.client.pending); const original=app.sent[1];
  await click(app,'retry');
  assert.equal(app.sent[2],original); assert.equal(app.client.pending,null);
  assert.equal(named(sheet(app),'words').value,'');
  assert.equal(app.values.get('p2campaignOperation'),'null');
});

test('rejected ASK cancellation preserves the unsent answer for editing',async()=>{
  const app=await setup(); enter(app,'The footbridge.');
  app.queue.push(response(null,400)); await click(app,'cancel');
  assert.equal(app.state.speech.words,'The footbridge.');
  app.queue.push(response(ask())); await click(app,'retry');
  assert.equal(named(sheet(app),'words').value,'The footbridge.');
});

test('CANCEL acknowledgement retains a different reply drafted during the lost attempt',async()=>{
  const app=await setup(); enter(app,'Cancelled reply.');
  app.queue.push(new Error('offline'),response(play(5))); await click(app,'cancel');
  app.state.speech.words='A different intention entered afterwards.';
  await click(app,'retry');
  assert.equal(named(sheet(app),'words').value,'A different intention entered afterwards.');
});

test('reloading a lost CANCEL only reads and never automatically replays cancellation',async()=>{
  const app=await setup(); enter(app,'Cancelled reply.');
  app.queue.push(new Error('offline')); await click(app,'cancel');
  const reloaded=await setup(ask(),'RU',app.values);
  assert.deepEqual(reloaded.sent.map(JSON.parse),[{}]);
  assert.ok(reloaded.client.pending);
  assert.deepEqual(actions(reloaded).children.map(node=>node.textContent),[words.RU.retry]);
  assert.equal(sheet(reloaded).textContent.includes('Cancelled reply.'),false);
});

test('ASK language redraw and read-only resume do not send or persist a reply',async()=>{
  const app=await setup(); enter(app,'The footbridge.');
  app.nodes.get('lang').onclick();
  assert.equal(named(sheet(app),'words').value,'The footbridge.');
  app.queue.push(response(ask())); await app.client.resume();
  assert.deepEqual(app.sent.map(JSON.parse),[{},{}]);
  assert.equal(named(sheet(app),'words').value,'The footbridge.');
  assert.equal(app.values.size,0);
});

test('changed seat removes ASK question and private reply without replay',async()=>{
  const app=await setup(); review(app,'Private draft.');
  app.queue.push(response(play(5,{seat:'p2'}))); await app.client.resume();
  assert.equal(app.state.review,null); assert.equal(app.state.speech.words,undefined);
  for(const text of [question.reply,intention.words,'Private draft.']) assert.equal(sheet(app).textContent.includes(text),false);
  assert.deepEqual(app.sent.map(JSON.parse),[{},{}]);
});
