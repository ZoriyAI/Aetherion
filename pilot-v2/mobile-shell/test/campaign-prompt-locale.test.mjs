import test from 'node:test';
import assert from 'node:assert/strict';
import {startCampaign} from '../src/browser/campaign.mjs';
import {CampaignClient,commandFor,validateRecovery,campaignRequest} from '../src/browser/campaign-client.mjs';
import {speechProjection} from '../src/browser/campaign-validation.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {surgeView,context,buttons,operation,gameId} from './campaign-surge-fixture.mjs';
const line={seat:'p1',kind:'FREE',thread:null,words:'I step towards the keeper.'};
const payload=promptLocale=>({line:{...line},confirmed:true,promptLocale});
const response=view=>({ok:true,status:200,json:async()=>({status:200,view,gameId})});
const speechRead=pending=>{const {gameId,...checkSpeech}=pending;return {gameId,checkSpeech};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function setup(view,locale,values=new Map()) {
  const ctx=context(view,locale),sent=[],queue=[response(view)],listeners={};
  ctx.document.addEventListener=(name,fn)=>{listeners[name]=fn;};
  const host={sessionStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},
    localStorage:{getItem:()=>locale,setItem(){}},crypto:{getRandomValues:array=>array.fill(1)},
    addEventListener:(name,fn)=>{listeners[name]=fn;},fetch:async(_url,options)=>{
      sent.push(JSON.parse(options.body));const next=queue.shift();assert.ok(next,'unexpected transport');
      if(next instanceof Error) throw next;return next;
    }};
  const app=startCampaign(ctx.document,host);while(app.client.busy) await tick();
  return {...app,nodes:ctx.nodes,sent,queue,values,listeners};
}
async function speak(app,kind='FREE') {
  app.state.speech={kind,words:line.words};app.state.review={...line,kind};
  app.state.reviewRevision=app.client.view.revision;app.draw();
  await buttons(app.nodes.get('campaign-actions')).find(node=>node.textContent===words[app.state.locale].confirm).onclick();
}
for(const grouped of [false,true]) for(const locale of ['RU','EN']) {
  test(locale+' '+(grouped?'party':'duel')+' FREE confirmation adds only the English optional prompt locale',async()=>{
    const view=surgeView(grouped),app=await setup(view,locale);app.queue.push(response({...view,revision:8}));
    await speak(app);
    assert.deepEqual(app.sent[1],{operation:'01'.repeat(16),expected:7,seat:'p1',verb:'SPEAK',
      input:{line,confirmed:true,...(locale==='EN'?{promptLocale:'EN'}:{})},gameId});
    assert.equal(app.sent.length,2);
  });
}
for(const mode of ['question','outside','ended']) test('EN '+mode+' speech preserves the historical payload without promptLocale',async()=>{
  const view=surgeView();if(mode==='outside')view.battle=null;
  if(mode==='ended')Object.assign(view.battle,{ended:true,outcome:'TRUCE',legal:[]});
  const app=await setup(view,'EN');app.queue.push(response({...view,revision:8}));await speak(app,mode==='question'?'QUESTION':'FREE');
  assert.deepEqual(app.sent[1].input,{line:{...line,kind:mode==='question'?'QUESTION':'FREE'},confirmed:true});
});
test('explicit prompt locale validates EN/RU only for exact active-battle SPEAK FREE input',()=>{
  for(const promptLocale of ['EN','RU']) {
    const view=surgeView(),input=payload(promptLocale),command=commandFor(view,'SPEAK',input,null,operation,gameId);
    assert.deepEqual(command.input,input);assert.equal(validateRecovery(command),command);
  }
  const legacy={line,confirmed:true},view=surgeView();
  assert.deepEqual(commandFor(view,'SPEAK',legacy,null,operation).input,legacy);
  for(const promptLocale of [undefined,null,'en','ru','DE','',true,1,{},[]]) {
    const input=payload(promptLocale),command={operation,expected:7,seat:'p1',verb:'SPEAK',input,gameId};
    assert.throws(()=>commandFor(view,'SPEAK',input,null,operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery(command),/INVALID_RECOVERY/);
  }
  for(const patch of [{extra:true},{confirmed:false},{line:{...line,kind:'QUESTION'}},{line:{...line,kind:'FOLLOW',thread:'CENTRAL'}}]) {
    const input={...payload('EN'),...patch};assert.throws(()=>commandFor(view,'SPEAK',input,null,operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({operation,expected:7,seat:'p1',verb:'SPEAK',input}),/INVALID_RECOVERY/);
  }
  for(const verb of ['BATTLE','CONTINUE','PASS','CONFIRM']) {
    assert.throws(()=>commandFor(view,verb,payload('EN'),null,operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({operation,expected:7,seat:'p1',verb,input:payload('EN')}),/INVALID_RECOVERY/);
  }
  for(const battle of [null,{...view.battle,ended:true,outcome:'TRUCE',legal:[]}]) {
    assert.throws(()=>commandFor({...view,battle},'SPEAK',payload('EN'),null,operation),/INVALID_COMMAND/);
  }
});
test('new localized command direct dispatch rejects wrong phase and nonbattle context before storage or transport',async()=>{
  for(const view of [{...surgeView(),battle:null},{...surgeView(),phase:'DRAFT'},
    {...surgeView(),battle:{...surgeView().battle,ended:true,outcome:'TRUCE',legal:[]}}]) {
    let sends=0,writes=0;const client=new CampaignClient({fetcher:async()=>{sends++;throw Error('Unexpected transport');},
      storage:{getItem:()=>null,setItem:()=>{writes++;}}});client.view=view;client.loaded=true;
    assert.equal(await client.command('SPEAK',payload('EN')),false);assert.equal(sends,0);assert.equal(writes,0);
  }
});
test('exact speech read accepts optional locale even after accepted speech ends combat',async()=>{
  for(const promptLocale of ['RU','EN']) {
    const command={operation,expected:7,seat:'p1',verb:'SPEAK',input:payload(promptLocale),gameId};
    const view={...surgeView(),revision:8,battle:null,speechReceived:true};
    const result=speechProjection(speechRead(command),{view,gameId});
    assert.equal(result.received,true);assert.equal(Object.hasOwn(result.view,'speechReceived'),false);
    const read=await campaignRequest(speechRead(command),async()=>response(view));assert.equal(read.battle,null);
    assert.equal(Object.hasOwn(read,'speechReceived'),false);
    for(const patch of [{promptLocale:'en'},{promptLocale:null},{promptLocale:undefined},{extra:true},
      {line:{...line,kind:'QUESTION'}},{line:{...line,seat:'p2'}},{confirmed:false}]) {
      const bad={...command,input:{...command.input,...patch}};
      assert.throws(()=>speechProjection(speechRead(bad),{view,gameId}),/INVALID_RESPONSE/);
    }
    assert.throws(()=>speechProjection(command,{view,gameId}),/INVALID_RESPONSE/);
  }
});
for(const locale of ['RU','EN']) test(locale+' lost speech retry and receipt preserve the original locale after switching the interface',async()=>{
  for(const settlement of ['retry','resume']) {
    const view=surgeView(),app=await setup(view,locale);app.queue.push(new Error('lost'));
    await speak(app);const pending=structuredClone(app.client.pending),sent=structuredClone(app.sent[1]);
    app.nodes.get('lang').onclick();assert.notEqual(app.state.locale,locale);assert.equal(app.sent.length,2);
    const final={...view,revision:8,battle:null,answer:{kind:'ASK',reply:locale==='EN'?'Describe your action.':'Уточните действие.',development:''}};
    app.queue.push(response(settlement==='resume'?{...final,speechReceived:true}:final));
    assert.equal(await app.client[settlement](),true);
    assert.deepEqual(app.sent[2],settlement==='retry'?sent:speechRead(pending));
    assert.equal(app.client.view.answer.reply,final.answer.reply);assert.ok(app.nodes.get('campaign-sheet').textContent.includes(final.answer.reply));
    assert.equal(app.client.pending,null);assert.equal(app.state.speech.words,undefined);
  }
});
for(const savedLocale of ['RU','EN']) test(savedLocale+' saved locale is retained on reload into the opposite interface language',async()=>{
  const before=surgeView(),app=await setup(before,savedLocale);app.queue.push(new Error('lost'));await speak(app);
  const pending=structuredClone(app.client.pending),other=savedLocale==='EN'?'RU':'EN';
  const restarted=await setup(before,other,app.values);
  assert.deepEqual(restarted.sent,[speechRead(pending)]);assert.deepEqual(restarted.client.pending,pending);
  restarted.queue.push(response({...before,revision:8}));assert.equal(await restarted.client.retry(),true);
  assert.deepEqual(restarted.sent[1],pending);assert.equal(restarted.client.pending,null);
});
test('recovered localized operation loses eligibility outside the saved active battle without being resent',async()=>{
  const pending={operation,expected:7,seat:'p1',verb:'SPEAK',input:payload('EN'),gameId};
  const values=new Map([['p2campaignOperation',JSON.stringify(pending)]]);
  const app=await setup({...surgeView(),battle:null},'RU',values);
  assert.deepEqual(app.sent,[speechRead(pending)]);assert.equal(app.client.pending,null);
  assert.equal(values.get('p2campaignOperation'),'null');
});
