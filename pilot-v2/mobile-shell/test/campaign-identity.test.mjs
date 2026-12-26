import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateRecovery,campaignRequest} from '../src/browser/campaign-client.mjs';

const gameA = 'a'.repeat(32), gameB = 'b'.repeat(32), operation = 'c'.repeat(32);
const company = {starter:'p1',premise:'City',heroes:[{seat:'p1',character:'One'},{seat:'p2',character:'Two'}]};
const world = {place:'City',person:'Keeper',need:'Storm',opening:'Gate',central:'Help',side:'Explore'};
const play = revision => ({phase:'PLAY',revision,seat:'p1',company,world,recent:[],decisions:{}});
const handoff = {phase:'HANDOFF',revision:6,seat:'p2'};
const response = (view,gameId,status = 200) => ({ok:status === 200,status,
  json:async () => ({status,view,...(gameId === undefined ? {} : {gameId})})});
const command = gameId => commandFor(play(5),'SPEAK',
  {line:{seat:'p1',kind:'QUESTION',words:'What is here?'}},null,operation,gameId);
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
  assert.deepEqual(sent,[{},{}],'both retries perform only read-only identity checks');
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
  assert.deepEqual(sent,[{},pending]);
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
