import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateRecovery,campaignRequest,validateCampaignView} from '../src/browser/campaign-client.mjs';
import {validSpeechInput} from '../src/browser/campaign-validation.mjs';

const gameA = 'a'.repeat(32), gameB = 'b'.repeat(32), operation = 'c'.repeat(32);
const company = {starter:'p1',premise:'City',heroes:[{seat:'p1',character:'One'},{seat:'p2',character:'Two'}]};
const world = {place:'City',person:'Keeper',need:'Storm',opening:'Gate',central:'Help',side:'Explore'};
const play = revision => ({phase:'PLAY',revision,seat:'p1',company,world,recent:[],decisions:{}});
const handoff = {phase:'HANDOFF',revision:6,seat:'p2'};
const response = (view,gameId,status = 200) => ({ok:status === 200,status,
  json:async () => ({status,view,...(gameId === undefined ? {} : {gameId})})});
const command = gameId => commandFor(play(5),'SPEAK',
  {line:{seat:'p1',kind:'QUESTION',words:'What is here?'},confirmed:true},null,operation,gameId);
const speechRead = pending => { const {gameId,...checkSpeech}=pending; return {gameId,checkSpeech}; };

test('speech recovery validates legacy omitted thread without changing original command bytes',()=>{
  for (const kind of ['FREE','QUESTION','FOLLOW','DECLINE']) {
    const threads=['FOLLOW','DECLINE'].includes(kind)?['CENTRAL','SIDE']:[undefined,null];
    for (const thread of threads) for (const confirmed of kind==='QUESTION'?[false,true]:[true]) {
      const line={words:'  Exact original words.  ',kind,seat:'p1',...(thread===undefined?{}:{thread})};
      for (const promptLocale of kind==='FREE'?[undefined,'RU','EN']:[undefined]) {
        const pending={...command(gameA),input:{confirmed,line,...(promptLocale===undefined?{}:{promptLocale})}};
        const bytes=JSON.stringify(pending);
        assert.equal(validSpeechInput(pending),true);
        assert.equal(validateRecovery(pending),pending);
        assert.equal(JSON.stringify(pending),bytes,'validation neither normalizes text nor inserts nullable fields');
      }
    }
  }
});

test('optional legacy thread never relaxes speech owner, shape or confirmation constraints',()=>{
  const pending=command(gameA);
  for (const patch of [
    {seat:'p2'}, {seat:undefined}, {input:[]},
    {input:{...pending.input,extra:true}},
    {input:{...pending.input,confirmed:null}},
    {input:{...pending.input,promptLocale:'RU'}},
    ...[
      {seat:'p2'}, {seat:undefined}, {extra:true}, {thread:undefined}, {thread:'CENTRAL'},
      {kind:'FOLLOW'}, {kind:'DECLINE',thread:null}, {kind:'UNKNOWN'},
      {words:''}, {words:'   '}, {words:'a'.repeat(513)}, {words:'line\nline'}, {words:'hidden\u200btext'}
    ].map(line=>({input:{...pending.input,line:{...pending.input.line,...line}}})),
    {input:{confirmed:false,line:{...pending.input.line,kind:'FREE'}}}
  ]) {
    const invalid={...pending,...patch};
    assert.equal(validSpeechInput(invalid),false);
    assert.throws(()=>validateRecovery(invalid),/INVALID_RECOVERY/);
  }
});
function setup(pending,queue) {
  const values = new Map([['p2campaignOperation',JSON.stringify(pending ?? null)]]);
  const storage = {getItem:key => values.get(key) ?? null,setItem:(key,value) => values.set(key,value)};
  const sent = [];
  const client = new CampaignClient({storage,fetcher:async (_,request) => {
    sent.push(JSON.parse(request.body));
    const next = queue.shift();
    if (next instanceof Error) throw next;
    assert.ok(next,'unexpected request');
    return next;
  }});
  return {client,storage,sent};
}

test('game identity roundtrips outside private projection and remains in unresolved recovery',async () => {
  const {client,storage,sent} = setup(null,[response(play(5),gameA),new Error('offline'),response(handoff,gameA)]);
  assert.equal(await client.resume(),true);
  assert.equal(client.gameId,gameA);
  assert.equal(await client.command('PASS',{next:'p2'}),false);
  const pending = JSON.parse(storage.getItem('p2campaignOperation'));
  assert.equal(pending.gameId,gameA);
  assert.equal(Object.hasOwn(pending.input,'gameId'),false);
  assert.equal(sent[1].gameId,gameA);
  assert.equal(await client.retry(),true);
  assert.deepEqual(sent[2],sent[1],'same operation is retried without rekeying');
  assert.deepEqual(Object.keys(client.view).sort(),['phase','revision','seat']);
  assert.equal(client.gameId,gameA);
  assert.equal(storage.getItem('p2campaignOperation'),'null');
});

test('restored bound pending never crosses into another game with the same revision and seat',async () => {
  const pending = command(gameA);
  const {client,storage,sent} = setup(pending,[response(play(5),gameB),response(play(5),gameB)]);
  assert.equal(await client.retry(),false);
  assert.equal(client.fault,'INVALID_RESPONSE');
  assert.equal(client.gameId,gameA);
  assert.equal(client.view,null);
  assert.equal(await client.retry(),false);
  assert.deepEqual(sent,[speechRead(pending),speechRead(pending)],'both retries perform only read-only identity checks');
  assert.deepEqual(JSON.parse(storage.getItem('p2campaignOperation')),pending);
});

test('legacy pending is settled before replay when the read first binds a game identity',async () => {
  const {client,storage,sent} = setup(command(),[response(play(5),gameB)]);
  assert.equal(await client.retry(),true);
  assert.deepEqual(sent,[{}]);
  assert.equal(client.pending,null);
  assert.equal(storage.getItem('p2campaignOperation'),'null');
  assert.equal(client.gameId,gameB);
});

test('an already loaded legacy pending is rechecked before retry after the game becomes bound',async () => {
  const {client,sent} = setup(null,[response(play(5)),new Error('offline'),response(play(5),gameB)]);
  await client.resume();
  assert.equal(await client.command('SPEAK',command().input),false);
  assert.equal(await client.retry(),true);
  assert.deepEqual(sent.map(body => body.verb ?? 'READ'),['READ','SPEAK','READ']);
  assert.equal(client.pending,null);
  assert.equal(client.gameId,gameB);
});

test('a bound pending resumes and retries its exact bytes only after matching identity read',async () => {
  const pending = command(gameA);
  const {client,sent} = setup(pending,[response(play(5),gameA),response(play(6),gameA)]);
  assert.equal(await client.retry(),true);
  assert.deepEqual(sent,[speechRead(pending),pending]);
  assert.equal(client.view.revision,6);
  assert.equal(client.pending,null);
});

for (const [name,gameId] of [['foreign',gameB],['missing',undefined]]) {
  test(name + ' identity does not replace a bound canonical view or permit another command',async () => {
    const {client,sent} = setup(null,[response(play(5),gameA),response(play(6),gameId)]);
    await client.resume();
    const previous = client.view;
    assert.equal(await client.resume(),false);
    assert.equal(client.view,previous);
    assert.equal(client.gameId,gameA);
    assert.equal(client.loaded,false);
    assert.equal(await client.command('ROLL'),false);
    assert.deepEqual(sent,[{},{}]);
  });
}

test('conflict refresh cannot switch game identity even with a later valid-looking revision',async () => {
  const {client,sent} = setup(null,[response(play(5),gameA),response(null,undefined,409),response(play(6),gameB)]);
  await client.resume();
  const previous = client.view;
  assert.equal(await client.command('PASS',{next:'p2'}),false);
  assert.equal(client.fault,'INVALID_RESPONSE');
  assert.equal(client.loaded,false);
  assert.equal(client.view,previous);
  assert.equal(client.gameId,gameA);
  assert.equal(client.pending,null);
  assert.equal(sent[1].gameId,gameA);
  assert.deepEqual(sent[2],{});
});

test('identity mismatch after an attempted operation forces read-only preflight on retry',async () => {
  const {client,sent} = setup(null,[response(play(5),gameA),response(play(6),gameB),response(play(5),gameB)]);
  await client.resume();
  assert.equal(await client.command('PASS',{next:'p2'}),false);
  assert.ok(client.pending);
  assert.equal(await client.retry(),false);
  assert.deepEqual(sent.map(body => body.verb ?? 'READ'),['READ','PASS','READ']);
});

test('malformed optional game IDs fail recovery and command construction',() => {
  assert.deepEqual(validateRecovery(command(gameA)),command(gameA));
  assert.equal(Object.hasOwn(validateRecovery(command()),'gameId'),false);
  for (const gameId of [null,0,{},'', 'A'.repeat(32),'a'.repeat(31),'a'.repeat(33)]) {
    assert.throws(() => validateRecovery({...command(),gameId}),/INVALID_RECOVERY/);
    if (gameId !== null) assert.throws(() => command(gameId),/INVALID_COMMAND/);
  }
});

test('public transport keeps its legacy view return while validating response identity',async () => {
  const view = play(5);
  assert.equal(await campaignRequest({},async () => response(view,gameA)),view);
  assert.equal(await campaignRequest({},async () => response(view)),view);
  for (const gameId of [null,0,{},'', 'A'.repeat(32),'a'.repeat(31)]) {
    await assert.rejects(campaignRequest({},async () => response(view,gameId)),/INVALID_RESPONSE/);
  }
  for (const gameId of [gameB,undefined]) {
    await assert.rejects(campaignRequest(command(gameA),async () => response(view,gameId)),/INVALID_RESPONSE/);
  }
  await assert.rejects(campaignRequest({},async () => response(null,gameA)),/INVALID_RESPONSE/);
});

test('speech read strips a true contextual receipt and preserves the exact nested envelope and input order',async()=>{
  const pending=command(gameA); pending.input={confirmed:true,line:pending.input.line};
  const flagged={...play(6),speechReceived:true},acknowledged=[];
  const {client,sent,storage}=setup(pending,[response(flagged,gameA)]);
  client.changed=(_client,ack)=>{if(ack)acknowledged.push(ack);};
  assert.equal(await client.resume(),true); assert.deepEqual(sent,[speechRead(pending)]);
  assert.equal(JSON.stringify(sent[0].checkSpeech.input),JSON.stringify(pending.input));
  assert.equal(Object.hasOwn(sent[0],'operation'),false); assert.equal(Object.hasOwn(sent[0],'verb'),false);
  assert.equal(Object.hasOwn(sent[0].checkSpeech,'gameId'),false);
  assert.equal(Object.hasOwn(client.view,'speechReceived'),false); assert.equal(flagged.speechReceived,true);
  assert.equal(acknowledged[0].operation,pending.operation); assert.equal(client.pending,null);
  assert.equal(storage.getItem('p2campaignOperation'),'null');
});

for(const marker of [false,null,undefined,0,1,'true',{}]) test('speech read rejects non-true marker '+String(marker),async()=>{
  const input=speechRead(command(gameA));
  await assert.rejects(campaignRequest(input,async()=>response({...play(6),speechReceived:marker},gameA)),/INVALID_RESPONSE/);
});

test('speech receipt is rejected outside the exact read, game, current seat and next PLAY revision',async()=>{
  const read=speechRead(command(gameA)),flagged={...play(6),speechReceived:true};
  const cases=[
    [{},flagged,gameA],[command(gameA),flagged,gameA],
    [{...read,operation},flagged,gameA],[{...read,factPage:1},flagged,gameA],
    [{...read,checkSpeech:{...read.checkSpeech,verb:'CONTINUE'}},flagged,gameA],
    [{...read,checkSpeech:{...read.checkSpeech,operation:'bad'}},flagged,gameA],
    [{...read,checkSpeech:{...read.checkSpeech,expected:-1}},flagged,gameA],
    [{...read,checkSpeech:{...read.checkSpeech,gameId:gameA}},flagged,gameA],
    ...[null,[],{line:read.checkSpeech.input.line},{...read.checkSpeech.input,confirmed:null},
      {...read.checkSpeech.input,extra:true},{...read.checkSpeech.input,line:{...read.checkSpeech.input.line,seat:'p2'}},
      {confirmed:false,line:{...read.checkSpeech.input.line,kind:'FREE'}}]
      .map(input=>[{...read,checkSpeech:{...read.checkSpeech,input}},flagged,gameA]),
    [read,{...flagged,seat:'p2'},gameA],[read,{...flagged,phase:'HANDOFF'},gameA],
    [read,{...flagged,revision:5},gameA],[read,{...flagged,revision:7},gameA],
    [read,flagged,gameB],[read,flagged,undefined],
  ];
  for(const [input,view,id] of cases) await assert.rejects(campaignRequest(input,async()=>response(view,id)),/INVALID_RESPONSE/);
  for(const marker of [true,false,null]) assert.throws(()=>validateCampaignView({...play(6),speechReceived:marker}),/INVALID_RESPONSE/);
  await assert.rejects(campaignRequest({},async()=>({ok:true,status:200,json:async()=>({status:200,view:play(6),gameId:gameA,speechReceived:true})})),/INVALID_RESPONSE/);
});

test('absent speech receipt cannot acknowledge a QUESTION or initiate a command after restore',async()=>{
  const pending=command(gameA),acknowledged=[]; const {client,sent}=setup(pending,[response(play(6),gameA)]);
  client.changed=(_client,ack)=>{if(ack)acknowledged.push(ack);};
  assert.equal(await client.retry(),true); assert.deepEqual(sent,[speechRead(pending)]); assert.deepEqual(acknowledged,[]);
});

for(const status of [400,403,409,503]) test('speech read HTTP '+status+' retains pending and cannot fall through to dispatch',async()=>{
  const pending=command(gameA),queue=[response(null,undefined,status)];
  if(status===409)queue.push(response(play(5),gameA));
  const {client,sent,storage}=setup(pending,queue); assert.equal(await client.retry(),false);
  assert.deepEqual(client.pending,pending); assert.equal(JSON.parse(storage.getItem('p2campaignOperation')).operation,pending.operation);
  assert.equal(sent.every(body=>!Object.hasOwn(body,'operation')&&!Object.hasOwn(body,'verb')),true);
  assert.deepEqual(sent[0],speechRead(pending));
});

test('invalid read receipt preserves pending and forces another read before an explicit retry',async()=>{
  const pending=command(gameA); const {client,sent}=setup(pending,[
    response({...play(6),speechReceived:false},gameA),response({...play(6),speechReceived:true},gameA)]);
  assert.equal(await client.retry(),false); assert.equal(client.loaded,false); assert.deepEqual(client.pending,pending);
  assert.equal(await client.retry(),true); assert.deepEqual(sent,[speechRead(pending),speechRead(pending)]);
});
