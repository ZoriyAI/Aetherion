import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MobileSessionClient,validateGuestItem} from '../src/MobileSessionClient.ts';
const snapshot = {
  protocolVersion:'2.0',campaignId:'c',actorId:'seat',type:'STATE_SNAPSHOT',stateVersion:6,lastEventSeq:8,payload:{}
};
test('wire matches v2 envelope, retry keeps turnId, detached arguments, stale ACK cannot consume pending',()=>{
  const client=new MobileSessionClient('c','seat');
  assert.throws(()=>client.command('test'));
  client.receive(snapshot);
  const cmd=client.command('choose',{value:1});
  const schema=JSON.parse(readFileSync(new URL('../../contracts/api-websocket-v2.schema.json',import.meta.url)));
  assert(Object.keys(cmd).every(k=>Object.hasOwn(schema.properties,k)));
  assert([...schema.required,...schema.then.required].every(k=>Object.hasOwn(cmd,k)));
  assert(schema.properties.type.enum.includes(cmd.type));
  assert.match(cmd.turnId,new RegExp(schema.properties.turnId.pattern));
  assert.equal(cmd.turnId,cmd.payload.operationId);
  cmd.payload.args.value=2;
  const ack={...snapshot,payload:{ackOperationId:cmd.turnId}};
  assert.equal(client.receive({...ack,stateVersion:5}),'ignored');
  assert.equal(client.receive({...ack,actorId:'other'}),'ignored');
  assert.equal(client.retry().payload.args.value,1);
  assert.equal(client.retry().turnId,cmd.turnId);
  client.resume();
  assert.throws(()=>client.retry());
  assert.equal(client.receive(ack),'applied');
  assert.throws(()=>client.retry());
});
test('gap freezes issuance and a newer snapshot never replays the old mutation blindly',()=>{
  const client=new MobileSessionClient('c','seat');
  client.receive(snapshot);
  const command=client.command('choose');
  assert.equal(client.receive({...snapshot,type:'DOMAIN_EVENTS',lastEventSeq:10}),'resume');
  assert.throws(()=>client.retry());
  assert.equal(client.resume().lastEventSeq,8);
  client.receive({...snapshot,lastEventSeq:10,stateVersion:7});
  assert.throws(()=>client.retry());
  assert.equal(client.receive({...snapshot,type:'COMMAND_REJECTED',stateVersion:7,lastEventSeq:10,
    payload:{ackOperationId:command.turnId}}),'resume');
  assert.throws(()=>client.command('choose'));
});
test('private data never belongs in guest payload, including nested labels',()=>{
  const label={name:'unknown',description:'unknown'};
  const view={stateVersion:1,labels:{RU:label,EN:label}};
  assert.equal(validateGuestItem(view),view);
  assert.throws(()=>validateGuestItem({...view,session:'a'.repeat(64)}));
  assert.throws(()=>validateGuestItem({...view,stateVersion:0}));
  for(const key of ['session','details','weapon','materials','bright','dim','modelKey','activeEffect','owner']){
    assert.throws(()=>validateGuestItem({...view,[key]:null}));
    assert.throws(()=>validateGuestItem({...view,labels:{...view.labels,EN:{...label,[key]:true}}}));
  }
});

test('DEV3-BUG-01: reconcileStalePending unblocks client after newer STATE_SNAPSHOT without ack while preserving COMMAND_REJECTED flow', () => {
  const client = new MobileSessionClient('c', 'seat');
  client.receive(snapshot);
  client.command('choose', { value: 1 });
  assert.equal(client.receive({ ...snapshot, stateVersion: 7, lastEventSeq: 10, payload: {} }), 'applied');
  assert.throws(() => client.retry());
  assert.equal(client.reconcileStalePending(), true);
  assert.equal(client.reconcileStalePending(), false);
  const next = client.command('choose', { value: 2 });
  assert.equal(next.stateVersion, 7);
});

test('plain LAN HTTP needs only getRandomValues and preserves the UUIDv4 on retry', () => {
  const client = new MobileSessionClient('c','seat');
  client.receive(snapshot);
  const id = client.command('roll').turnId;
  assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(client.retry().turnId,id);
});
