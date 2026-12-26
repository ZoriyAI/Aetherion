import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor} from '../src/browser/campaign-client.mjs';

const key = 'p2campaignOperation';
const secret = 'test-only-private-intent';
const operation = 'a'.repeat(32);
const world = {place:'City',person:'Keeper',need:'Storm',opening:'Gate',central:'Help',side:'Explore'};
const company = {starter:'p1',premise:'Cloud city',heroes:[{seat:'p1',character:'One'},{seat:'p2',character:'Two'}]};
const play = (revision = 5,seat = 'p1') => ({phase:'PLAY',revision,seat,company,world,recent:[],decisions:{}});
const handoff = (revision = 6,seat = 'p2') => ({phase:'HANDOFF',revision,seat});
const response = (view,status = 200) => ({ok:status === 200,status,json:async () => ({status,view})});
const speech = () => commandFor(play(),'SPEAK',{line:{seat:'p1',kind:'FREE',words:secret},confirmed:true},null,operation);
function retained(pending) {
  const saved = new Map([[key,JSON.stringify(pending ?? null)]]);
  return {getItem:k => saved.get(k) ?? null,setItem:(k,v) => saved.set(k,v)};
}
function restored(pending,views) {
  const storage = retained(pending);
  const sent = [];
  const client = new CampaignClient({storage,fetcher:async (_,request) => {
    sent.push(request.body);
    const next = views.shift();
    if (next instanceof Error) throw next;
    return next;
  }});
  return {client,storage,sent};
}

for (const [name,view] of [['revision',play(6)],['seat',play(5,'p2')],['older save',play(4)],
  ['handoff',handoff(6)],['same-seat handoff',handoff(5,'p1')],['absent save',null]]) {
  test('restored resume settles stale operation on ' + name,async () => {
    const {client,storage,sent} = restored(speech(),[response(view),response(view)]);
    assert.equal(await client.resume(),true);
    assert.equal(client.pending,null);
    assert.equal(storage.getItem(key),'null');
    assert.equal(storage.getItem(key).includes(secret),false);
    assert.deepEqual(sent,['{}']);
    assert.equal(await client.retry(),true);
    assert.deepEqual(sent,['{}','{}']);
  });
}

test('same-turn reads retain exact request for explicit retry including 503',async () => {
  const pending = speech();
  const {client,storage,sent} = restored(pending,[response(play()),response(play()),response(null,503),response(play()),response(play(6))]);
  assert.equal(await client.resume(),true);
  assert.deepEqual(client.pending,pending);
  assert.equal(await client.command('ROLL'),false);
  assert.deepEqual(sent,['{}']);
  assert.equal(await client.retry(),false);
  assert.equal(client.fault,'503');
  assert.equal(storage.getItem(key),JSON.stringify(pending));
  assert.equal(await client.retry(),true);
  assert.equal(sent[1],'{}');
  assert.equal(sent[3],'{}');
  assert.equal(sent[2],sent[4]);
  assert.equal(client.pending,null);
});

test('lost CREATE can resume an absent save and explicitly retry its original envelope',async () => {
  const pending = commandFor(null,'CREATE',company,'p1',operation);
  const {client,storage,sent} = restored(pending,[response(null),response(null),response({...play(1),phase:'DRAFT'})]);
  assert.equal(await client.resume(),true);
  assert.deepEqual(client.pending,pending);
  assert.equal(await client.retry(),true);
  assert.equal(sent[1],'{}');
  assert.equal(sent[2],JSON.stringify(pending));
  assert.equal(storage.getItem(key),'null');
});

test('lost REVEAL stays retryable only on its exact opaque handoff revision',async () => {
  const view = handoff();
  const pending = commandFor(view,'REVEAL',{},null,operation);
  const {client,storage,sent} = restored(pending,[response(view),response(view),response(null,503),response(view),response(play(7,'p2'))]);
  assert.equal(await client.resume(),true);
  assert.deepEqual(client.pending,pending);
  assert.deepEqual(Object.keys(JSON.parse(storage.getItem(key)).input),[]);
  assert.equal(await client.retry(),false);
  assert.equal(client.fault,'503');
  assert.equal(await client.retry(),true);
  assert.equal(sent[1],'{}');
  assert.equal(sent[3],'{}');
  assert.equal(sent[2],sent[4]);
  assert.equal(storage.getItem(key),'null');
});

for (const [name,pending,view] of [
  ['new revision',commandFor(handoff(),'REVEAL',{},null,operation),handoff(7)],
  ['different seat',commandFor(handoff(),'REVEAL',{},null,operation),handoff(6,'p1')],
  ['already revealed',commandFor(handoff(),'REVEAL',{},null,operation),play(6,'p2')],
  ['unexpected input',commandFor(handoff(),'REVEAL',{words:secret},null,operation),handoff()],
  ['absent nonzero create', {...commandFor(null,'CREATE',company,'p1',operation),expected:5},null],
]) {
  test('restored ' + name + ' is not eligible for handoff retry',async () => {
    const {client,storage} = restored(pending,[response(view)]);
    assert.equal(await client.resume(),true);
    assert.equal(client.pending,null);
    assert.equal(storage.getItem(key),'null');
  });
}

test('live handoff clears pending text before changed callback observes the curtain',async () => {
  const pending = speech();
  const storage = retained(pending);
  const queue = [response(play()),response(handoff())];
  const observations = [];
  const client = new CampaignClient({storage,fetcher:async () => queue.shift(),changed:state => {
    if (state.view?.phase === 'HANDOFF') observations.push([state.pending,storage.getItem(key)]);
  }});
  await client.resume();
  await client.resume();
  assert.deepEqual(observations,[[null,'null']]);
});

for (const status of [400,403,409]) {
  test('terminal ' + status + ' settles restored operation; conflict refresh never replays it',async () => {
    const {client,storage,sent} = restored(speech(),[response(play()),response(null,status),response(handoff())]);
    assert.equal(await client.retry(),false);
    assert.equal(client.fault,String(status));
    assert.equal(client.pending,null);
    assert.equal(storage.getItem(key),'null');
    assert.equal(sent[0],'{}','restored retry first verifies the current game');
    assert.equal(sent.length,status === 409 ? 3 : 2);
    if (status === 409) { assert.equal(sent[2],'{}'); assert.equal(client.view.phase,'HANDOFF'); }
  });
}

test('invalid or regressed responses retain unresolved request and do not replace canonical view',async () => {
  for (const invalid of [null,play(4),handoff(5,'p1'),{...play(),seat:'p2'}]) {
    const pending = speech();
    const {client,storage} = restored(pending,[response(play()),response(invalid)]);
    assert.equal(await client.resume(),true);
    const previous = client.view;
    assert.equal(await client.resume(),false);
    assert.equal(client.fault,'INVALID_RESPONSE');
    assert.equal(client.view,previous);
    assert.deepEqual(client.pending,pending);
    assert.equal(storage.getItem(key),JSON.stringify(pending));
  }
});

test('storage write failure is exposed while stale in-memory input is still cleared',async () => {
  const client = new CampaignClient({storage:{getItem:() => JSON.stringify(speech()),setItem:() => {throw Error('denied');}},
    fetcher:async () => response(handoff())});
  assert.equal(await client.resume(),true);
  assert.equal(client.pending,null);
  assert.equal(client.storageFault,true);
});

test('corrupt recovery is surfaced and overwritten on a valid handoff read',async () => {
  const storage = retained();
  storage.setItem(key,'{"words":"' + secret + '"}');
  const client = new CampaignClient({storage,fetcher:async () => response(handoff())});
  assert.equal(client.storageFault,true);
  assert.equal(client.pending,null);
  assert.equal(await client.resume(),true);
  assert.equal(storage.getItem(key),'null');
});

test('unavailable storage does not block in-memory retry or handoff recovery',async () => {
  const queue = [response(play()),new Error('offline'),response(handoff())];
  const client = new CampaignClient({storage:{getItem:() => {throw Error('denied');},setItem:() => {throw Error('denied');}},
    fetcher:async () => {const next = queue.shift(); if (next instanceof Error) throw next; return next;}});
  assert.equal(await client.resume(),true);
  assert.equal(await client.command('SPEAK',speech().input),false);
  assert.ok(client.pending);
  assert.equal(await client.resume(),true);
  assert.equal(client.pending,null);
  assert.equal(client.storageFault,true);
});
