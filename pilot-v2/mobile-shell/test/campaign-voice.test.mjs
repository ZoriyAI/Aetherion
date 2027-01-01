import test from 'node:test';
import assert from 'node:assert/strict';
import {audioOperations} from '../src/browser/campaign-voice-audio.mjs';
import {pcmWave} from '../src/browser/campaign-voice-pcm.mjs';
import {voiceWords} from '../src/browser/campaign-voice-words.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((done,fail)=>{resolve=done;reject=fail;});return {resolve,reject,promise};};
function phone() {
  const timers=new Map(),labels=[],requests=[],sources=[];
  let stops=0,playing=0,maxPlaying=0;
  const stream={getTracks:()=>[{stop(){stops++;}}]};
  class Recorder {
    static isTypeSupported(t) {return t==='audio/mp4';}
    constructor(_,opt) {this.mimeType=opt.mimeType;}
    start() {this.state='recording';}
    stop() {
      this.state='inactive';
      queueMicrotask(()=>{
        this.ondataavailable({data:new Blob(['test'])});
        this.onstop();
      });
    }
  }
  class AudioContext {
    state='running';
    async decodeAudioData() {return {numberOfChannels:1,sampleRate:48000,getChannelData:()=>new Float32Array(16)};}
    createBufferSource() {
      const source={start(){this.started=true;maxPlaying=Math.max(maxPlaying,++playing);},stop(){this.stopped=true;},connect(){},
        disconnect(){if(this.started && !this.disconnected)playing--;this.disconnected=true;}};
      sources.push(source);
      return source;
    }
  }
  const host={
    MediaRecorder:Recorder,AudioContext,Blob,isSecureContext:true,
    setTimeout(fn,ms) {timers.set(fn,ms);return fn;},clearTimeout(t) {timers.delete(t);},
    navigator:{mediaDevices:{getUserMedia:async()=>stream}},
    fetch:async(url,request)=>{
      requests.push({url,...request});
      return new Response(JSON.stringify({text:'Вижу огонь.'}),{headers:{'X-Voice-Parts':'1'}});
    },
  };
  const audio=audioOperations(host);
  const receive=[];
  const update=k=>labels.push(k);
  const record=()=>audio.record({},update,s=>{receive.push(s);return 'micReady';});
  return {host,stream,audio,update,record,receive,requests,labels,timers,sources,stops:()=>stops,maxPlaying:()=>maxPlaying};
}

test('cancelling a permission sheet at handoff stops late tracks without submitting audio',async()=>{
  const f=phone(),permission=deferred();
  f.host.navigator.mediaDevices.getUserMedia=()=>permission.promise;
  const pending=f.record();
  f.audio.cancel();permission.resolve(f.stream);await pending;
  assert.equal(f.stops(),1);assert.deepEqual(f.requests,[]);assert.deepEqual(f.receive,[]);
});

test('denial and insecure input leave the text action available and never call a server',async()=>{
  const f=phone();
  f.host.navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('blocked','NotAllowedError');};
  await f.record();assert.equal(f.labels.at(-1),'micDenied');
  f.host.isSecureContext=false;
  await f.record();assert.equal(f.labels.at(-1),'micUnsupported');assert.deepEqual(f.requests,[]);
});

test('one audio/mp4 recording yields only a draft, including when the 28s timer stops it',async()=>{
  const f=phone();
  await f.record();
  const [[stop,ms]]=[...f.timers.entries()];assert.equal(ms,28000);stop();
  assert.equal(f.stops(),1);await tick();
  assert.deepEqual(f.receive,['Вижу огонь.']);assert.equal(f.labels.at(-1),'micReady');
  assert.deepEqual(f.requests.map(r=>r.url),['/api/voice/stt']);
  assert.equal(f.requests[0].body.type,'audio/mp4');assert.equal(f.timers.size,0);
});

test('lost stop notification or a throwing recorder cannot leave an open microphone',async()=>{
  for (const broken of [true,false]) {
    const f=phone();
    f.host.MediaRecorder=class extends f.host.MediaRecorder {stop(){if(broken)throw Error('device lost');}};
    await f.record();f.audio.stop();
    if (!broken) [...f.timers.keys()][0]();
    assert.equal(f.stops(),1);assert.equal(f.labels.at(-1),'voiceOffline');assert.equal(f.timers.size,0);
  }
});

test('ignore a delivered transcript after seat change even if fetch ignores abort',async()=>{
  const f=phone(),stale=deferred();
  f.host.fetch=()=>stale.promise;
  await f.record();f.audio.stop();await tick();f.audio.cancel();
  stale.resolve(new Response('{"text":"старое место"}'));await tick();
  assert.deepEqual(f.receive,[]);assert.equal(f.timers.size,0);
});

test('long public narration plays each part once and does not survive a handoff',async()=>{
  for (const stop of [true,false]) {
    const f=multipartPhone(2);
    await f.audio.play({},f.update);
    assert.equal(f.sources.length,1);
    const end=f.sources[0].onended;
    if (stop) f.audio.cancel();
    end();await tick();
    assert.deepEqual(f.requests.map(r=>r.headers['X-Voice-Part']),['0','1']);
    if (!stop) f.sources[1].onended();
    assert.equal(f.labels.at(-1),'');assert.equal(f.timers.size,0);
  }
});

test('Web Audio fallback encodes mono 16-bit WAV in order and rejects empty or oversized audio',()=>{
  const bytes=pcmWave([new Float32Array([-1,-0.5]),new Float32Array([0,0.5,2])],48000);
  const v=new DataView(bytes.buffer);
  assert.equal(Buffer.from(bytes).toString('ascii',0,4),'RIFF');
  assert.equal(v.getUint32(4,true),bytes.length-8);assert.equal(v.getUint32(24,true),48000);
  assert.equal(v.getUint32(40,true),10);
  assert.deepEqual(Array.from({length:5},(_,i)=>v.getInt16(44+i*2,true)),[-32768,-16384,0,16384,32767]);
  assert.equal(pcmWave([],48000),null);
  assert.equal(pcmWave([{length:48000*31}],48000),null);
  assert.deepEqual(Object.keys(voiceWords.RU).sort(),Object.keys(voiceWords.EN).sort());
});

function audioSessionFor(f,throwOnWrite=false) {
  const transitions=[];
  let type='auto';
  f.host.navigator.audioSession={get type(){return type;},set type(value){
    transitions.push({type:value,stopped:f.stops()});
    if (throwOnWrite) throw new DOMException('not implemented','NotSupportedError');
    type=value;
  }};
  return transitions;
}

test('capture uses play-and-record and releases tracks before selecting media playback',async()=>{
  const f=phone(),transitions=audioSessionFor(f);
  await f.record();
  assert.equal(f.host.navigator.audioSession.type,'play-and-record');
  assert.equal(f.stops(),0);
  f.audio.stop();
  assert.equal(f.host.navigator.audioSession.type,'playback');
  assert.deepEqual(transitions,[{type:'play-and-record',stopped:0},{type:'playback',stopped:1}]);
  await tick();
  await f.audio.play({},f.update);
  assert.equal(f.host.navigator.audioSession.type,'playback');
  f.audio.cancel();
});

test('permission denial and late cancellation restore playback without retaining a microphone',async()=>{
  const denied=phone();audioSessionFor(denied);
  denied.host.navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('denied','NotAllowedError');};
  await denied.record();
  assert.equal(denied.host.navigator.audioSession.type,'playback');
  const f=phone(),permission=deferred();audioSessionFor(f);
  f.host.navigator.mediaDevices.getUserMedia=()=>permission.promise;
  const pending=f.record();f.audio.cancel();
  assert.equal(f.host.navigator.audioSession.type,'playback');
  permission.resolve(f.stream);await pending;
  assert.equal(f.stops(),1);assert.equal(f.host.navigator.audioSession.type,'playback');
});

test('optional audioSession rejection never blocks ordinary capture or playback',async()=>{
  const f=phone();audioSessionFor(f,true);
  await f.record();assert.equal(f.labels.at(-1),'micLive');
  f.audio.stop();await tick();
  await f.audio.play({},f.update);assert.equal(f.labels.at(-1),'voicePlaying');
  f.audio.cancel();
});

test('every decoded speech segment is leveled before its source starts',async()=>{
  const f=phone(),input=Float32Array.from({length:4800},(_,i)=>0.01*Math.sin(i*0.03));
  f.host.AudioContext.prototype.decodeAudioData=async()=>({numberOfChannels:1,sampleRate:48000,getChannelData:()=>input});
  await f.audio.play({},f.update);
  assert.ok(input.reduce((max,x)=>Math.max(max,Math.abs(x)),0)>0.03);
  assert.equal(f.sources[0].buffer.getChannelData(0),input);
  f.audio.cancel();
});

test('sample is one separate preview request with no campaign identity or user text',async()=>{
  const f=phone();
  f.host.fetch=async(url,request)=>{
    f.requests.push({url,...request});
    return new Response('wave',{headers:{'Content-Type':'audio/wav','X-Voice-Parts':'1'}});
  };
  await f.audio.sample({'X-Table-View':'old-game/7/p2','X-Speech-Locale':'ru-RU','X-Voice-Variant':'second'},f.update);
  assert.equal(f.requests.length,1);
  assert.equal(f.requests[0].url,'/api/voice/sample');assert.equal(f.requests[0].body,'{}');
  assert.equal(f.requests[0].headers['X-Table-View'],'-/0/-');
  assert.equal(f.requests[0].headers['X-Voice-Variant'],'second');
  assert.equal(f.requests[0].headers['X-Speech-Locale'],'ru-RU');
  assert.equal(f.labels.at(-1),'voicePlaying');
  f.sources[0].onended();await tick();
  assert.equal(f.requests.length,1);assert.equal(f.labels.at(-1),'');
});

test('sample rejects a multipart response and can be cancelled before decoding',async()=>{
  const malformed=multipartPhone(2);
  await malformed.audio.sample({},malformed.update);
  assert.equal(malformed.sources.length,0);assert.equal(malformed.labels.at(-1),'voiceOffline');
  const f=phone(),response=deferred();
  f.host.fetch=()=>response.promise;
  const playing=f.audio.sample({},f.update);await tick();f.audio.cancel();
  response.resolve(new Response('wave',{headers:{'X-Voice-Parts':'1'}}));await playing;
  assert.equal(f.sources.length,0);
});

function fireTimer(f,ms) {
  const entry=[...f.timers].find(([,delay])=>delay===ms);
  assert.ok(entry,`expected ${ms} ms timer`);
  f.timers.delete(entry[0]);entry[0]();
}

for (const failure of [500,502,503,504,'network']) {
  test(`STT retries ${failure} once with the same clip and original binding without asking for capture again`,async()=>{
    const f=phone(),headers={'X-Table-View':'game/17/p2','X-Speech-Locale':'en-US'};
    let permissions=0;
    f.host.navigator.mediaDevices.getUserMedia=async()=>{permissions++;return f.stream;};
    f.host.fetch=async(url,request)=>{
      f.requests.push({url,...request});
      if (f.requests.length===1) {
        if (failure==='network') throw new TypeError('Failed to fetch');
        return new Response(null,{status:failure});
      }
      return new Response('{"text":"I see a light."}');
    };
    await f.audio.record(headers,f.update,text=>{f.receive.push(text);return 'micReady';});
    headers['X-Table-View']='other/18/p3';headers['X-Speech-Locale']='ru-RU';
    f.audio.stop();await tick();
    assert.equal(f.requests.length,1);assert.equal(f.stops(),1);
    assert.equal(f.labels.at(-1),'micDecode');
    const deadline=[...f.timers].find(([,ms])=>ms===50000)[0];
    fireTimer(f,350);await tick();
    assert.equal(permissions,1);assert.equal(f.requests.length,2);
    const [first,second]=f.requests;
    assert.equal(second.body,first.body);assert.equal(await second.body.text(),'test');
    assert.equal(second.body.type,'audio/mp4');assert.equal(second.signal,first.signal);
    assert.deepEqual(second.headers,first.headers);
    assert.equal(second.headers['X-Table-View'],'game/17/p2');
    assert.equal(second.headers['X-Speech-Locale'],'en-US');
    assert.equal(second.headers['X-Preview'],'1');
    assert.deepEqual(f.receive,['I see a light.']);
    assert.equal(f.labels.at(-1),'micReady');assert.equal(f.timers.size,0);
    assert.equal(f.timers.has(deadline),false);
  });

  test(`persistent STT ${failure} ends after two requests and releases every timer`,async()=>{
    const f=phone();
    f.host.fetch=async(url,request)=>{
      f.requests.push({url,...request});
      if (failure==='network') throw new TypeError('Failed to fetch');
      return new Response(null,{status:failure});
    };
    await f.record();f.audio.stop();await tick();fireTimer(f,350);await tick();
    assert.equal(f.requests.length,2);assert.deepEqual(f.receive,[]);
    assert.equal(f.labels.at(-1),'voiceOffline');assert.equal(f.timers.size,0);
    assert.equal(f.stops(),1);
  });
}

for (const status of [400,401,403,408,409,413,415,422,429,501,505]) {
  test(`STT never retries HTTP ${status}`,async()=>{
    const f=phone();
    f.host.fetch=async(url,request)=>{f.requests.push({url,...request});return new Response(null,{status});};
    await f.record();f.audio.stop();await tick();
    assert.equal(f.requests.length,1);assert.equal(f.timers.size,0);
    assert.equal(f.labels.at(-1),'voiceOffline');assert.deepEqual(f.receive,[]);
  });
}

for (const body of ['{"text":"  "}','{"text":null}','{}','{"text":17}','invalid json']) {
  test(`STT does not retry silence or invalid recognition content: ${body}`,async()=>{
    const f=phone();
    f.host.fetch=async(url,request)=>{f.requests.push({url,...request});return new Response(body);};
    await f.record();f.audio.stop();await tick();
    assert.equal(f.requests.length,1);assert.equal(f.timers.size,0);assert.deepEqual(f.receive,[]);
    assert.equal(f.labels.at(-1),body==='invalid json'?'voiceOffline':'micQuiet');
  });
}

test('empty recording never starts recognition or retry',async()=>{
  const f=phone();
  f.host.MediaRecorder=class extends f.host.MediaRecorder {
    stop(){this.state='inactive';queueMicrotask(()=>this.onstop());}
  };
  await f.record();f.audio.stop();await tick();
  assert.deepEqual(f.requests,[]);assert.equal(f.labels.at(-1),'micQuiet');assert.equal(f.timers.size,0);
});

test('an aborted fetch failure is not retried',async()=>{
  const f=phone();
  f.host.fetch=async(url,request)=>{f.requests.push({url,...request});throw new DOMException('aborted','AbortError');};
  await f.record();f.audio.stop();await tick();
  assert.equal(f.requests.length,1);assert.equal(f.timers.size,0);assert.deepEqual(f.receive,[]);
});

for (const stop of ['cancel','deadline','new-recording']) {
  test(`${stop} fences STT retry delay, including a timer callback already queued`,async()=>{
    const f=phone();
    f.host.fetch=async(url,request)=>{f.requests.push({url,...request});return new Response(null,{status:503});};
    await f.record();f.audio.stop();await tick();
    const retry=[...f.timers].find(([,ms])=>ms===350)[0];
    if (stop==='cancel') f.audio.cancel();
    else if (stop==='deadline') fireTimer(f,50000);
    else await f.record();
    retry();await tick();
    assert.equal(f.requests.length,1);assert.deepEqual(f.receive,[]);
    assert.equal(f.timers.size,stop==='new-recording'?1:0);
    assert.equal(f.labels.at(-1),stop==='deadline'?'voiceOffline':stop==='new-recording'?'micLive':'');
    f.audio.cancel();assert.equal(f.timers.size,0);
  });
}

for (const late of ['response','network-failure']) {
  test(`handoff ignores late initial ${late} without retry even when fetch ignores abort`,async()=>{
    const f=phone();let resolve,reject;
    f.host.fetch=async(url,request)=>{
      f.requests.push({url,...request});return new Promise((yes,no)=>{resolve=yes;reject=no;});
    };
    await f.record();f.audio.stop();await tick();f.audio.cancel();
    if (late==='response') resolve(new Response(null,{status:503}));else reject(new TypeError('Failed to fetch'));
    await tick();assert.equal(f.requests.length,1);assert.equal(f.timers.size,0);assert.deepEqual(f.receive,[]);
  });
}

test('recognition retry shares the initial deadline and a late second result cannot reach a new capture',async()=>{
  const f=phone(),pending=deferred();
  f.host.fetch=async(url,request)=>{
    f.requests.push({url,...request});return f.requests.length===1?new Response(null,{status:502}):pending.promise;
  };
  await f.record();f.audio.stop();await tick();
  const deadline=[...f.timers].find(([,ms])=>ms===50000)[0];
  fireTimer(f,350);await tick();
  assert.equal(f.requests.length,2);assert.equal([...f.timers][0][0],deadline);
  fireTimer(f,50000);assert.equal(f.labels.at(-1),'voiceOffline');
  assert.equal(f.requests[1].signal.aborted,true);
  await f.record();pending.resolve(new Response('{"text":"stale second attempt"}'));await tick();
  assert.deepEqual(f.receive,[]);assert.equal(f.labels.at(-1),'micLive');
  f.audio.cancel();assert.equal(f.timers.size,0);
});

for (const route of ['play','sample']) {
  test(`${route} failures are never retried`,async()=>{
    const f=phone();
    f.host.fetch=async(url,request)=>{f.requests.push({url,...request});return new Response(null,{status:503});};
    await f.audio[route]({},f.update);await tick();
    assert.equal(f.requests.length,1);assert.equal(f.timers.size,0);
    assert.equal(f.sources.length,0);assert.equal(f.labels.at(-1),'voiceOffline');
  });
}

async function settledAfterCancellation(pending, cancel) {
  let settled=false;
  pending.then(()=>{settled=true;},()=>{settled=true;});
  cancel();await tick();
  assert.equal(settled,true,'cancelled operation must settle without the platform response');
  await pending;
}

test('permission deadline settles the caller and stops late tracks without changing the new owner',async()=>{
  const f=phone(),permission=deferred();audioSessionFor(f);
  f.host.navigator.mediaDevices.getUserMedia=()=>permission.promise;
  const pending=f.record();
  await settledAfterCancellation(pending,()=>fireTimer(f,30000));
  assert.equal(f.labels.at(-1),'micUnsupported');assert.equal(f.timers.size,0);
  f.host.navigator.mediaDevices.getUserMedia=async()=>f.stream;
  await f.record();const labels=[...f.labels];
  permission.resolve(f.stream);await tick();
  assert.equal(f.stops(),1);assert.deepEqual(f.labels,labels);
  assert.equal(f.host.navigator.audioSession.type,'play-and-record');
  f.audio.cancel();assert.equal(f.stops(),2);
});

test('cancel settles an unanswered permission request before its late denial',async()=>{
  const f=phone();let reject;
  f.host.navigator.mediaDevices.getUserMedia=()=>new Promise((_,no)=>{reject=no;});
  const pending=f.record();
  await settledAfterCancellation(pending,()=>f.audio.cancel());
  const labels=[...f.labels];reject(new DOMException('private detail','NotAllowedError'));await tick();
  assert.deepEqual(f.labels,labels);assert.equal(f.timers.size,0);
});

for (const stage of ['fetch','body','decode','resume']) {
  test(`playback ${stage} ignoring cancellation still settles the caller and fences late work`,async()=>{
    const f=phone(),late=deferred();
    if (stage==='fetch') f.host.fetch=()=>late.promise;
    if (stage==='body') f.host.fetch=async()=>({ok:true,headers:new Headers({'X-Voice-Parts':'1'}),arrayBuffer:()=>late.promise});
    if (stage==='decode') f.host.AudioContext.prototype.decodeAudioData=()=>late.promise;
    if (stage==='resume') {
      f.host.AudioContext.prototype.state='suspended';
      f.host.AudioContext=class extends f.host.AudioContext {state='suspended';resume(){return late.promise;}};
    }
    const pending=f.audio.play({},f.update);await tick();
    await settledAfterCancellation(pending,()=>fireTimer(f,stage==='resume'?5000:50000));
    assert.equal(f.labels.at(-1),stage==='resume'?'voiceBlocked':'voiceOffline');
    const labels=[...f.labels];
    late.resolve(stage==='fetch'?new Response('wave',{headers:{'X-Voice-Parts':'1'}}):stage==='decode'?{numberOfChannels:1,sampleRate:48000,getChannelData:()=>new Float32Array(16)}:new ArrayBuffer(0));
    await tick();assert.deepEqual(f.labels,labels);assert.equal(f.sources.length,0);assert.equal(f.timers.size,0);
  });
}

test('recognition body ignoring cancellation cannot reach a following recording',async()=>{
  const f=phone(),late=deferred();
  f.host.fetch=async()=>({ok:true,json:()=>late.promise});
  await f.record();f.audio.stop();await tick();
  fireTimer(f,50000);await tick();
  assert.equal(f.labels.at(-1),'voiceOffline');assert.equal(f.timers.size,0);
  await f.record();const labels=[...f.labels];late.resolve({text:'private old words'});await tick();
  assert.deepEqual(f.receive,[]);assert.deepEqual(f.labels,labels);
  f.audio.cancel();
});

for (const failure of ['blob','receive','update','tracks','stop','disconnect']) {
  test(`throwing ${failure} cannot escape cleanup or leave a voice operation busy`,async()=>{
    const f=phone();
    if (failure==='blob') f.host.Blob=class {constructor(){throw Error('private blob detail');}};
    if (failure==='tracks') f.host.navigator.mediaDevices.getUserMedia=async()=>({getTracks(){throw Error('private track detail');}});
    if (failure==='stop') f.host.navigator.mediaDevices.getUserMedia=async()=>({getTracks:()=>[{stop(){throw Error('private stop detail');}},{stop(){f.receive.push('released');}}]});
    if (failure==='disconnect') {
      await f.audio.play({},f.update);f.sources[0].disconnect=()=>{throw Error('private disconnect detail');};
      assert.doesNotThrow(()=>f.audio.cancel());assert.equal(f.timers.size,0);return;
    }
    const update=failure==='update'?()=>{throw Error('private draw detail');}:f.update;
    await assert.doesNotReject(()=>f.audio.record({},update,()=>{if(failure==='receive')throw Error('private callback detail');return 'micReady';}));
    assert.doesNotThrow(()=>f.audio.stop());await tick();
    assert.doesNotThrow(()=>f.audio.cancel());assert.equal(f.timers.size,0);
    if(failure==='stop')assert.deepEqual(f.receive,['released']);
  });
}

test('permission stream is retained for cleanup even when cancellation wins its continuation',async()=>{
  const f=phone(),permission=deferred();
  const track={stop(){stops++;}};let stops=0;
  f.host.navigator.mediaDevices.getUserMedia=()=>permission.promise;
  const pending=f.record();
  permission.resolve({getTracks:()=>[track]});
  queueMicrotask(()=>f.audio.cancel());
  await pending;await tick();f.audio.cancel();
  assert.equal(stops,1);assert.equal(f.requests.length,0);assert.equal(f.timers.size,0);
});

test('a permission timer already queued cannot expire an active recording',async()=>{
  const f=phone(),permission=deferred();
  f.host.navigator.mediaDevices.getUserMedia=()=>permission.promise;
  const pending=f.record(),waiting=[...f.timers.keys()][0];
  permission.resolve(f.stream);await pending;
  waiting();await tick();
  assert.equal(f.labels.at(-1),'micLive');assert.equal(f.stops(),0);
  assert.deepEqual([...f.timers.values()],[28000]);f.audio.cancel();
});

test('voice failures log only the closed diagnostic vocabulary without exception or transcript text',async t=>{
  const messages=[];
  for (const level of ['warn','error','info']) t.mock.method(console,level,(...args)=>messages.push(args.join(' ')));
  const f=phone();
  f.host.Blob=class {constructor(){throw Error('PRIVATE_CLIP_FAILURE');}};
  await f.record();f.audio.stop();await tick();
  const permission=deferred();f.host.navigator.mediaDevices.getUserMedia=()=>permission.promise;
  const pending=f.record();fireTimer(f,30000);await pending;
  const track={stop(){throw Error('PRIVATE_TRACK_FAILURE');}};
  permission.resolve({getTracks:()=>[track,track]});await tick();
  assert.ok(messages.includes('[ERROR] component=STT event=DECODE_FAILED'));
  assert.ok(messages.includes('[WARN] component=MIC event=MIC_TIMEOUT'));
  assert.equal(messages.filter(line=>line==='[WARN] component=AUDIO event=AUDIO_RELEASE_FAILED').length,1);
  assert.ok(messages.every(line=>/^\[(WARN|ERROR|INFO)\] component=[A-Z]+ event=[A-Z_]+$/.test(line)));
  assert.ok(messages.every(line=>!line.includes('PRIVATE')));
});


test('decoded output without ended expires according to duration and fences late events',async()=>{
  const f=phone();
  f.host.AudioContext.prototype.decodeAudioData=async()=>({duration:120,numberOfChannels:1,sampleRate:48000,getChannelData:()=>new Float32Array(16)});
  await f.audio.play({},f.update);
  assert.equal(f.labels.at(-1),'voicePlaying');
  assert.deepEqual([...f.timers.values()],[150000]);
  const source=f.sources[0],lateEnd=source.onended,queuedTimeout=[...f.timers.keys()][0];
  queuedTimeout();
  assert.equal(f.labels.at(-1),'voiceOffline');
  assert.equal(source.stopped,true);assert.equal(source.onended,null);assert.equal(f.timers.size,0);
  await f.record();const labels=[...f.labels];
  lateEnd();queuedTimeout();await tick();
  assert.deepEqual(f.labels,labels);assert.equal(f.requests.length,1);
  assert.deepEqual([...f.timers.values()],[28000]);f.audio.cancel();
});

test('cancelling decoded playback clears its watchdog and fences queued expiry and ended',async()=>{
  const f=phone();
  await f.audio.play({},f.update);
  const source=f.sources[0],lateEnd=source.onended,queuedTimeout=[...f.timers.keys()][0];
  assert.equal(f.timers.size,1);
  f.audio.cancel();
  assert.equal(f.timers.size,0);assert.equal(source.stopped,true);assert.equal(source.onended,null);
  await f.audio.play({},f.update);const labels=[...f.labels];
  lateEnd();queuedTimeout();await tick();
  assert.deepEqual(f.labels,labels);assert.equal(f.requests.length,2);
  assert.equal(f.sources[1].stopped,undefined);assert.equal(f.timers.size,1);
  f.audio.cancel();assert.equal(f.timers.size,0);
});


function multipartPhone(total=3) {
  const f=phone();
  f.host.fetch=async(url,request)=>{
    f.requests.push({url,...request});
    return new Response('wave',{headers:{'X-Voice-Parts':String(total)}});
  };
  return f;
}

test('TTS prepares exactly one next part during playback, preserves its binding and never starts it early',async()=>{
  const f=multipartPhone(),binding={'X-Table-View':'game/17/p2','X-Speech-Locale':'ru-RU'};
  await f.audio.play(binding,f.update);await tick();
  binding['X-Table-View']='other/18/p3';
  assert.deepEqual(f.requests.map(r=>r.headers['X-Voice-Part']),['0','1']);
  assert.equal(f.sources.length,1);assert.equal(f.labels.at(-1),'voicePlaying');
  assert.equal(f.timers.size,1,'finished prefetch must not replace or retain the playback timer');
  const first=f.sources[0],duplicateEnd=first.onended;
  duplicateEnd();duplicateEnd();await tick();
  assert.equal(first.onended,null);assert.equal(f.sources.length,2);
  assert.deepEqual(f.requests.map(r=>r.headers['X-Voice-Part']),['0','1','2']);
  assert.ok(f.requests.every(r=>r.headers['X-Table-View']==='game/17/p2' && r.headers['X-Speech-Locale']==='ru-RU'));
  assert.ok(f.requests.every(r=>r.body==='{}' && r.cache==='no-store' && r.credentials==='same-origin'));
  f.sources[1].onended();await tick();
  assert.equal(f.sources.length,3);assert.equal(f.requests.length,3);
  f.sources[2].onended();await tick();
  assert.equal(f.labels.at(-1),'');assert.equal(f.timers.size,0);assert.equal(f.maxPlaying(),1);
});

test('ending while lookahead is pending waits for that request without duplicate fetch or overlap',async()=>{
  const f=multipartPhone(),next=deferred(),base=f.host.fetch;
  f.host.fetch=(url,request)=>request.headers['X-Voice-Part']==='1'
    ? (f.requests.push({url,...request}),next.promise) : base(url,request);
  await f.audio.play({},f.update);
  assert.equal(f.requests.length,2);assert.equal(f.sources.length,1);
  const end=f.sources[0].onended;end();end();await tick();
  assert.equal(f.labels.at(-1),'voiceLoad');assert.equal(f.requests.length,2);
  assert.equal(f.sources.length,1);assert.deepEqual([...f.timers.values()],[50000]);
  next.resolve(new Response('wave',{headers:{'X-Voice-Parts':'3'}}));await tick();
  assert.equal(f.sources.length,2);assert.equal(f.requests.length,3);
  f.audio.cancel();assert.equal(f.sources[1].stopped,true);assert.equal(f.timers.size,0);
});

for (const failure of ['http','network','body','decode','timeout','total']) {
  test(`lookahead ${failure} failure is deferred until the current source ends`,async()=>{
    const f=multipartPhone(),base=f.host.fetch;
    let decodes=0;
    const decode=f.host.AudioContext.prototype.decodeAudioData;
    if (failure==='decode') f.host.AudioContext.prototype.decodeAudioData=function(...args){
      if(++decodes===2) return Promise.reject(Error('PRIVATE_DECODE'));
      return decode.apply(this,args);
    };
    f.host.fetch=(url,request)=>{
      if(request.headers['X-Voice-Part']!=='1')return base(url,request);
      f.requests.push({url,...request});
      if(failure==='http')return Promise.resolve(new Response(null,{status:503}));
      if(failure==='network')return Promise.reject(Error('PRIVATE_NETWORK'));
      if(failure==='body')return Promise.resolve({ok:true,headers:new Headers({'X-Voice-Parts':'3'}),arrayBuffer:()=>Promise.reject(Error('PRIVATE_BODY'))});
      if(failure==='timeout')return new Promise(()=>{});
      return Promise.resolve(new Response('wave',{headers:{'X-Voice-Parts':failure==='total'?'2':'3'}}));
    };
    await f.audio.play({},f.update);await tick();
    if(failure==='timeout')fireTimer(f,50000);
    await tick();
    assert.equal(f.labels.at(-1),'voicePlaying');assert.equal(f.sources.length,1);
    assert.equal(f.sources[0].stopped,undefined);
    assert.equal(f.requests.length,2);assert.equal(f.timers.size,1);
    f.sources[0].onended();await tick();
    assert.equal(f.labels.at(-1),'voiceOffline');assert.equal(f.sources.length,1);
    assert.equal(f.requests.length,2);assert.equal(f.timers.size,0);
  });
}

for (const stage of ['fetch','body','decode']) {
  for (const cancel of ['handoff','record','play']) {
    test(`${cancel} cancels pending lookahead ${stage} and fences its late private result`,async()=>{
      const f=multipartPhone(),late=deferred(),base=f.host.fetch;
      let decodes=0;
      const decode=f.host.AudioContext.prototype.decodeAudioData;
      if(stage==='decode')f.host.AudioContext.prototype.decodeAudioData=function(...args){
        return ++decodes===2?late.promise:decode.apply(this,args);
      };
      f.host.fetch=(url,request)=>{
        if(request.headers['X-Voice-Part']!=='1')return base(url,request);
        f.requests.push({url,...request});
        if(stage==='fetch')return late.promise;
        if(stage==='body')return Promise.resolve({ok:true,headers:new Headers({'X-Voice-Parts':'3'}),arrayBuffer:()=>late.promise});
        return Promise.resolve(new Response('wave',{headers:{'X-Voice-Parts':'3'}}));
      };
      await f.audio.play({},f.update);await tick();
      const old=f.sources[0],queuedEnd=old.onended,oldRequest=f.requests[1];
      const queuedTimers=[...f.timers.keys()];
      if(cancel==='record')await f.record();
      else if(cancel==='play') {f.host.fetch=base;await f.audio.play({'X-Table-View':'new/18/p3'},f.update);await tick();}
      else f.audio.cancel();
      assert.equal(oldRequest.signal.aborted,true);assert.equal(old.stopped,true);assert.equal(old.onended,null);
      const labels=[...f.labels],requests=f.requests.length,sources=f.sources.length;
      queuedEnd();for(const callback of queuedTimers)callback();
      late.resolve(stage==='fetch'?new Response('PRIVATE',{headers:{'X-Voice-Parts':'3'}}):stage==='decode'
        ?{numberOfChannels:1,sampleRate:48000,getChannelData:()=>new Float32Array(16)}:new ArrayBuffer(8));
      await tick();
      assert.deepEqual(f.labels,labels);assert.equal(f.requests.length,requests);assert.equal(f.sources.length,sources);
      f.audio.cancel();assert.equal(f.timers.size,0);
    });
  }
}

test('lookahead timeout is independent from a long suspended output watchdog',async()=>{
  const f=multipartPhone(),base=f.host.fetch;
  f.host.AudioContext.prototype.decodeAudioData=async()=>({duration:120,numberOfChannels:1,sampleRate:48000,getChannelData:()=>new Float32Array(16)});
  f.host.fetch=(url,request)=>request.headers['X-Voice-Part']==='1'
    ?(f.requests.push({url,...request}),new Promise(()=>{})):base(url,request);
  await f.audio.play({},f.update);
  assert.deepEqual([...f.timers.values()].sort((a,b)=>a-b),[50000,150000]);
  const source=f.sources[0],ended=source.onended;
  fireTimer(f,150000);await tick();
  assert.equal(source.stopped,true);assert.equal(f.requests[1].signal.aborted,true);
  assert.equal(f.timers.size,0);assert.equal(f.labels.at(-1),'voiceOffline');
  ended();await tick();assert.equal(f.sources.length,1);assert.equal(f.requests.length,2);
});

test('a queued successful preparation deadline cannot interrupt output or the following preparation',async()=>{
  const f=multipartPhone(),next=deferred(),base=f.host.fetch;
  f.host.fetch=(url,request)=>request.headers['X-Voice-Part']==='1'
    ?(f.requests.push({url,...request}),next.promise):base(url,request);
  await f.audio.play({},f.update);
  const queued=[...f.timers].find(([,ms])=>ms===50000)[0];
  next.resolve(new Response('wave',{headers:{'X-Voice-Parts':'3'}}));await tick();
  queued();await tick();assert.equal(f.labels.at(-1),'voicePlaying');
  f.sources[0].onended();await tick();
  assert.equal(f.sources.length,2);assert.equal(f.requests.length,3);
  queued();await tick();assert.equal(f.labels.at(-1),'voicePlaying');
  f.audio.cancel();assert.equal(f.timers.size,0);
});

test('the maximum 100-part response stays bounded to one part ahead and fetches each once',async()=>{
  const f=multipartPhone(100);await f.audio.play({},f.update);await tick();
  for(let index=0;index<100;index++) {
    assert.equal(f.sources.length,index+1);
    assert.equal(f.requests.length,Math.min(100,index+2));
    f.sources[index].onended();await tick();
  }
  assert.deepEqual(f.requests.map(r=>Number(r.headers['X-Voice-Part'])),Array.from({length:100},(_,i)=>i));
  assert.equal(f.labels.at(-1),'');assert.equal(f.timers.size,0);
});


for (const stage of ['fetch','body','decode']) {
  test(`late rejected lookahead ${stage} after cancellation is observed without changing a new owner`,async()=>{
    const f=multipartPhone(),late=deferred(),base=f.host.fetch;
    let decodes=0;
    const decode=f.host.AudioContext.prototype.decodeAudioData;
    if(stage==='decode')f.host.AudioContext.prototype.decodeAudioData=function(...args){
      return ++decodes===2?late.promise:decode.apply(this,args);
    };
    f.host.fetch=(url,request)=>{
      if(request.headers['X-Voice-Part']!=='1')return base(url,request);
      f.requests.push({url,...request});
      if(stage==='fetch')return late.promise;
      if(stage==='body')return Promise.resolve({ok:true,headers:new Headers({'X-Voice-Parts':'3'}),arrayBuffer:()=>late.promise});
      return Promise.resolve(new Response('wave',{headers:{'X-Voice-Parts':'3'}}));
    };
    await f.audio.play({},f.update);await tick();
    await f.record();const labels=[...f.labels];
    late.reject(Error('PRIVATE_LATE_FAILURE'));await tick();
    assert.deepEqual(f.labels,labels);assert.equal(f.sources.length,1);
    assert.equal(f.requests.length,2);assert.deepEqual([...f.timers.values()],[28000]);
    f.audio.cancel();assert.equal(f.timers.size,0);
  });
}

test('cancellation during the playing notification prevents any lookahead request',async()=>{
  const f=multipartPhone();
  await f.audio.play({},label=>{f.update(label);if(label==='voicePlaying')f.audio.cancel();});
  await tick();assert.equal(f.requests.length,1);assert.equal(f.sources.length,1);
  assert.equal(f.sources[0].stopped,true);assert.equal(f.timers.size,0);assert.equal(f.labels.at(-1),'');
});

test('a source that fails to start never launches lookahead',async()=>{
  const f=multipartPhone(),create=f.host.AudioContext.prototype.createBufferSource;
  f.host.AudioContext.prototype.createBufferSource=function(){
    const source=create.call(this);source.start=()=>{throw Error('PRIVATE_START');};return source;
  };
  await f.audio.play({},f.update);await tick();
  assert.equal(f.requests.length,1);assert.equal(f.sources.length,1);
  assert.equal(f.sources[0].onended,null);assert.equal(f.sources[0].stopped,true);
  assert.equal(f.labels.at(-1),'voiceOffline');assert.equal(f.timers.size,0);
});
