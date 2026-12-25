import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTable } from './table-access.mjs';

const token='a'.repeat(64);
const guest='b'.repeat(64);
const denied=status=>e=>e.status===status;
const ticket=({key,revision})=>({key,revision});

async function example() {
  const root=await mkdtemp(join(tmpdir(),'aetherion-handoff-'));
  const file=join(root,'operator.json');
  await writeFile(file,JSON.stringify({id:'probe'}));
  const calls=[];
  let revision=0;
  // Contract double only. verify-table.cjs runs the actual CLI and checks the browser.
  async function run(dir,snapshot,op,expected,choice) {
    calls.push([op,choice]);
    if(expected!==undefined) assert.equal(expected,String(revision));
    if(op==='answer') revision++;
    const seat=revision?3:2;
    return {revision,seat,phase:'OPPORTUNITY',targetSeat:1,message:'seat-'+seat,
      hidden:'never forward',hp:20,remaining:30};
  }
  const open=()=>openTable(root,file,run);
  const api=await open();
  const ask=(route,body={},who=token)=>api.request(who,route,body);
  return {open,file,calls,ask};
}

test('handoff and answer contain no private fields, other browser cannot reveal',async()=>{
  const {ask}=await example();
  const h=await ask('status');
  assert.deepEqual(Object.keys(h).sort(),['key','revision','seat']);
  await assert.rejects(ask('reveal',ticket(h),guest),denied(403));
  const view=await ask('reveal',ticket(h));
  assert.equal(view.message,'seat-2');
  assert.deepEqual(Object.keys(view).sort(),['key','message','phase','revision','seat','targetSeat']);
  const next=await ask('answer',{...ticket(view),choice:'DECLINE'});
  assert.deepEqual(next,{revision:1,seat:3,key:next.key});
  assert.equal((await ask('reveal',ticket(next))).message,'seat-3');
});

test('owner survives restart but capabilities do not, changed setup fails closed',async()=>{
  const {ask,file,open}=await example();
  const before=await ask('status');
  const second=await open();
  await assert.rejects(second.request(guest,'status',{}),denied(403));
  await assert.rejects(second.request(token,'reveal',ticket(before)),denied(409));
  assert.equal((await second.request(token,'status',{})).seat,2);
  await writeFile(file,JSON.stringify({id:'probe',seats:[]}));
  await assert.rejects(open(),denied(403));
});

test('extra actor, invalid operation, stale window and duplicated answer cannot reach Kotlin',async()=>{
  const {ask,calls}=await example();
  const h=await ask('status');
  await assert.rejects(ask('reveal',{...ticket(h),actor:'other'}),denied(400));
  const v=await ask('reveal',ticket(h));
  await assert.rejects(ask('answer',{...ticket(v),choice:'CONCENTRATION_SAVE'}),denied(409));
  const get=async()=>ask('reveal',ticket(await ask('status')));
  const old=await get();
  const fresh=await get();
  await assert.rejects(ask('answer',{...ticket(old),choice:'ACCEPT'}),denied(409));
  const cmd={...ticket(fresh),choice:'ACCEPT'};
  const first=ask('answer',cmd);
  await assert.rejects(ask('answer',cmd),denied(409));
  await first;
  await assert.rejects(ask('answer',cmd),denied(409));
  assert.deepEqual(calls.filter(([op])=>op==='answer'),[['answer','ACCEPT']]);
});

test('reveal cannot follow a different seat, even if the revision number is unchanged',async()=>{
  const root=await mkdtemp(join(tmpdir(),'aetherion-reveal-'));
  const file=join(root,'seat.json');
  await writeFile(file,JSON.stringify({id:'mismatch'}));
  const api=await openTable(root,file,async(dir,data,op)=>({
    seat:op==='reveal'?1:2,revision:0,message:'private',phase:'OPPORTUNITY'
  }));
  const h=await api.request(token,'status',{});
  await assert.rejects(api.request(token,'reveal',ticket(h)),denied(409));
});
