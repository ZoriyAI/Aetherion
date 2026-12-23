import {test} from 'node:test';
import assert from 'node:assert/strict';
import {keeperSource} from '../web/keeper-source.js';

const url = 'https://test.invalid/assets/gm.glb';
const parse = {async parseAsync(bytes:ArrayBuffer, path:string) {
  assert.equal(path,'https://test.invalid/assets/');
  const copy=new Uint8Array(bytes);
  assert.equal(copy[0],42);
  copy[0]=0;
  return {copy};
}};
test('keeper mounts share one byte transfer, isolate instances, skip obsolete parses', async()=>{
  let reads=0;
  const load=keeperSource(url,async()=>{reads++;return new Response(Uint8Array.of(42))});
  const mount=()=>load(parse,()=>false);
  const [first,second,cancelled]=await Promise.all([mount(),mount(),load(parse,()=>true)]);
  assert.ok(first&&second);
  assert.notEqual(first.copy.buffer,second.copy.buffer);
  assert.equal(cancelled,null);
  await mount();
  assert.equal(reads,1);
});
test('a failed keeper transfer or decode can be retried on the next mount', async()=>{
  let reads=0;
  const load=keeperSource(url, async()=> ++reads===1?new Response(null,{status:503}):new Response(Uint8Array.of(42)));
  await assert.rejects(load(parse,()=>false),/HTTP 503/);
  await assert.rejects(load({async parseAsync(){throw new Error('decode')}},()=>false),/decode/);
  assert.ok(await load(parse,()=>false));
  assert.equal(reads,3);
});
