import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {levelSpeechBuffer} from '../src/browser/campaign-voice-level.mjs';

const buffer=(channels,sampleRate=48000)=>({numberOfChannels:channels.length,sampleRate,
  getChannelData:index=>channels[index]});
const rms=data=>Math.sqrt(data.reduce((sum,x)=>sum+x*x,0)/data.length);
const peak=data=>data.reduce((highest,x)=>Math.max(highest,Math.abs(x)),0);
const tone=(gain,length=48000)=>Float32Array.from({length},(_,i)=>gain*Math.sin(i*2*Math.PI*310/48000));

test('silence and noise-only buffers are never amplified',()=>{
  for (const channel of [new Float32Array(),new Float32Array(48000),tone(0.0001)]) {
    const original=channel.slice(),audio=buffer([channel]);
    assert.equal(levelSpeechBuffer(audio),audio);
    assert.deepEqual(channel,original);
  }
});

test('speech makeup gain is bounded, finite, and does not turn pauses into sound',()=>{
  const data=tone(0.01),before=rms(data);
  data.fill(0,10000,18000);
  levelSpeechBuffer(buffer([data]));
  assert.ok(rms(data)>before*2);
  assert.ok(peak(data)<=0.01*10**(12/20)+1e-7);
  assert.ok(data.subarray(10000,18000).every(x=>x===0));
  assert.ok(data.every(Number.isFinite));
});

test('linked stereo compression preserves balance and sample ceiling even for overloaded input',()=>{
  const left=tone(0.2),right=Float32Array.from(left,x=>x*0.25);
  left[24000]=3;right[24000]=0.75;
  levelSpeechBuffer(buffer([left,right]));
  assert.ok(peak(left)<=10**(-1.49/20));
  assert.ok(peak(left)<0.9);
  assert.ok(rms(left)>0.15);
  for (let i=0;i<left.length;i++) assert.ok(Math.abs(right[i]-left[i]*0.25)<1e-7);
});

test('lookahead changes gain smoothly before an isolated peak and recovers afterwards',()=>{
  const data=new Float32Array(4800).fill(0.25);
  data[2400]=1;
  levelSpeechBuffer(buffer([data]));
  assert.ok(data[2300]<data[1500]);
  assert.ok(data[2600]<data[4000]);
  // No abrupt gain edge except the deliberately supplied peak itself.
  let jump=0;
  for (let i=1;i<data.length;i++) if (i!==2400 && i!==2401) jump=Math.max(jump,Math.abs(data[i]-data[i-1]));
  assert.ok(jump<0.01,`gain jump ${jump}`);
});

test('makeup preserves a useful speech bed between recurring loud consonants',()=>{
  const data=tone(0.1);
  for (let i=1000;i<data.length;i+=1000) data[i]=0.95;
  levelSpeechBuffer(buffer([data]));
  // A sustained voiced bed with brief peaks must retain at least -16 dB RMS.
  // Re-limiting already compressed PCM compounds attenuation below that floor.
  assert.ok(rms(data)>=10**(-16/20),`speech bed RMS ${20*Math.log10(rms(data))} dB`);
  assert.ok(peak(data)<=10**(-1.49/20));
});

test('invalid samples and metadata fail explicitly instead of reaching the speaker',()=>{
  for (const audio of [null,buffer([new Float32Array([NaN])]),buffer([new Float32Array([Infinity])]),
    buffer([tone(0.1)],0),buffer([])]) {
    assert.throws(()=>levelSpeechBuffer(audio),/VOICE_INVALID_AUDIO/);
  }
});

// Opt-in uses the actual locally generated speech without embedding it in Git.
test('actual TTS reaches useful loudness with safe measured inter-sample peaks',
  {skip:!process.env.AETHERION_VOICE_SAMPLE},()=>{
    const decoded=spawnSync('ffmpeg',['-v','error','-i',process.env.AETHERION_VOICE_SAMPLE,'-ac','1',
      '-ar','48000','-f','f32le','pipe:1'],{maxBuffer:32*1024*1024});
    assert.equal(decoded.status,0,decoded.stderr.toString());
    const raw=decoded.stdout;
    const data=new Float32Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length));
    levelSpeechBuffer(buffer([data]));
    const measured=spawnSync('ffmpeg',['-hide_banner','-f','f32le','-ar','48000','-ac','1','-i','pipe:0',
      '-af','loudnorm=I=-14:TP=-1:LRA=11:print_format=json','-f','null','-'],
    {input:Buffer.from(data.buffer),maxBuffer:32*1024*1024});
    assert.equal(measured.status,0,measured.stderr.toString());
    const stats=JSON.parse(measured.stderr.toString().match(/\{[\s\S]*\}/)[0]);
    assert.ok(Number(stats.input_i)>=-15 && Number(stats.input_i)<=-13,JSON.stringify(stats));
    assert.ok(Number(stats.input_tp)<=-1,JSON.stringify(stats));
    console.log('Processed TTS measurement',JSON.stringify(stats));
  });
