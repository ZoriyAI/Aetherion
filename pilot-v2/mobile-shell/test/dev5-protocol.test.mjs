import test from 'node:test';
import assert from 'node:assert/strict';
import { MobileSessionClient } from '../src/MobileSessionClient.ts';

test('DEV5-BUG-03 broadcast DOMAIN_EVENTS with another player ackOperationId is applied, not dropped', () => {
  const seat2 = new MobileSessionClient('camp-1', 'hero-2');
  assert.equal(
    seat2.receive({
      protocolVersion: '2.0',
      type: 'STATE_SNAPSHOT',
      campaignId: 'camp-1',
      actorId: 'hero-2',
      stateVersion: 1,
      lastEventSeq: 1,
      payload: {},
    }),
    'applied',
  );
  // Hero-1 committed op-hero1; server broadcasts DOMAIN_EVENTS seq=2 to hero-2 with ackOperationId='op-hero1'
  const res = seat2.receive({
    protocolVersion: '2.0',
    type: 'DOMAIN_EVENTS',
    campaignId: 'camp-1',
    actorId: 'hero-2',
    stateVersion: 2,
    lastEventSeq: 2,
    payload: { ackOperationId: 'op-hero1', events: [] },
  });
  assert.equal(res, 'applied');
});

test('server turn is distinct from operation, a peer event cannot consume my receipt',()=>{
  const client=new MobileSessionClient('c','a');
  const snapshot={type:'STATE_SNAPSHOT',protocolVersion:'2.0',actorId:'a',campaignId:'c',
     turnId:'550e8400-e29b-41d4-a716-446655440000',stateVersion:0,lastEventSeq:0,payload:{}};
  client.receive(snapshot);
  const cmd=client.command('seat.claim',{slot:2});
  assert.equal(cmd.turnId,snapshot.turnId);
  assert.notEqual(cmd.payload.operationId,snapshot.turnId);
  assert.equal(client.receive({...snapshot,type:'DOMAIN_EVENTS',stateVersion:1,lastEventSeq:1,payload:{ackOperationId:'peer'}}),'applied');
  assert.throws(()=>client.command('seat.claim'));
  client.receive({...snapshot,stateVersion:1,lastEventSeq:1,payload:{ackOperationId:cmd.payload.operationId}});
  assert.doesNotThrow(()=>client.command('test'));
});
