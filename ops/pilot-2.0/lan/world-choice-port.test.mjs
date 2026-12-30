import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {worldChoicePort} from './world-choice-port.mjs';
const profile={AETHERION_JEV_CONFIG:'/operator/config.json',AETHERION_JEV_KEY:'private',TYPESAFE_API_KEY:'sensitive'};
test('disabled, unconfigured and invalid world advice do no work',()=>{
  for(const env of [{},{AETHERION_JEV_CONFIG:'relative'},{...profile,AETHERION_JEV_WORLD_MODE:'off'},{...profile,AETHERION_JEV_WORLD_MODE:'invalid'}])
    assert.equal(worldChoicePort('/dist',env,()=>assert.fail()),undefined);
});
for(const mode of ['advise','observe'])test('world choice '+mode+' isolates argv and JVM environment, sends only stdin',async()=>{
  const request={locale:'RU',concept:'Только свой мир',objects:[]};
  const run=(cmd,args,opt,done)=>{
    assert.equal(cmd,'/bin/bash');assert.deepEqual(args,['bin/server-app','--world-choice']);
    assert.equal(opt.cwd,'/dist');assert.equal(opt.env.AETHERION_JEV_CONFIG,profile.AETHERION_JEV_CONFIG);
    assert.equal(opt.env.AETHERION_JEV_WORLD_MODE,mode);assert.ok(opt.timeout<=8000);
    assert.ok(!('AETHERION_JEV_KEY' in opt.env));assert.ok(!('TYPESAFE_API_KEY' in opt.env));
    const stdin=new PassThrough();let payload='';
    stdin.on('data',c=>payload+=c);stdin.on('end',()=>{
      assert.deepEqual(JSON.parse(payload),request);done(null,'{"choices":[null]}');
    });
    return {stdin};
  };
  const choose=worldChoicePort('/dist',mode==='advise'?profile:{...profile,AETHERION_JEV_WORLD_MODE:mode},run);
  assert.deepEqual(await choose(request,new AbortController().signal),{choices:[null]});
});
test('oversized batch and cancellation cannot reach the provider',async()=>{
  const choose=worldChoicePort('/dist',profile,()=>assert.fail());
  assert.equal(await choose({concept:'я'.repeat(16384)},new AbortController().signal),null);
  await assert.rejects(choose({},AbortSignal.abort()),{name:'AbortError'});
});
test('provider or wire failure gives no crossing data',async()=>{
  for(const error of [new Error('timeout'),null]) {
    const choose=worldChoicePort('/dist',profile,(_cmd,_args,_opts,done)=>{
      const stdin=new PassThrough();queueMicrotask(()=>done(error,'bad'));return {stdin};
    });
    assert.equal(await choose({},new AbortController().signal),null);
  }
});
