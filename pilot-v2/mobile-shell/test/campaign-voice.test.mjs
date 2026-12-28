import test from 'node:test';
import assert from 'node:assert/strict';
import {audioOperations} from '../src/browser/campaign-voice-audio.mjs';
import {pcmWave} from '../src/browser/campaign-voice-pcm.mjs';
import {voiceWords} from '../src/browser/campaign-voice-words.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {resolve,promise};};
function phone() {
  const timers=new Map(),labels=[],requests=[],sources=[];
  let stops=0;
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
      const source={start(){},stop(){this.stopped=true;},connect(){},disconnect(){}};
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
      return new Response(JSON.stringify({text:'Вижу огонь.'}),{headers:{'X-Voice-Parts':'2'}});
    },
  };
  const audio=audioOperations(host);
  const receive=[];
  const update=k=>labels.push(k);
  const record=()=>audio.record({},update,s=>{receive.push(s);return 'micReady';});
  return {host,stream,audio,update,record,receive,requests,labels,timers,sources,stops:()=>stops};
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
    const f=phone();
    await f.audio.play({},f.update);
    assert.equal(f.sources.length,1);
    const end=f.sources[0].onended;
    if (stop) f.audio.cancel();
    end();await tick();
    assert.deepEqual(f.requests.map(r=>r.headers['X-Voice-Part']),stop?['0']:['0','1']);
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
  const malformed=phone();
  await malformed.audio.sample({},malformed.update);
  assert.equal(malformed.sources.length,0);assert.equal(malformed.labels.at(-1),'voiceOffline');
  const f=phone(),response=deferred();
  f.host.fetch=()=>response.promise;
  const playing=f.audio.sample({},f.update);await tick();f.audio.cancel();
  response.resolve(new Response('wave',{headers:{'X-Voice-Parts':'1'}}));await playing;
  assert.equal(f.sources.length,0);
});
