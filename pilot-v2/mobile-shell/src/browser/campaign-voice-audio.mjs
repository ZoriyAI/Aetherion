import {pcmRecorder} from './campaign-voice-pcm.mjs';
import {levelSpeechBuffer} from './campaign-voice-level.mjs';

// One owner per operation. A cancelled permission prompt can still return a live stream.
const release = stream => stream?.getTracks().forEach(track => track.stop());
const formats = ['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'];
export function audioOperations(host) {
  let owner, context;
  function session(type) {
    // Public API, supported by Safari; no permission prompt and no routing hack.
    // https://www.w3.org/TR/audio-session/#microphone-mediastreamtrack
    try {
      const audioSession=host.navigator?.audioSession;
      if (audioSession && audioSession.type!==type) audioSession.type=type;
    } catch { /* Optional platform hint: playback/capture still use normal APIs. */ }
  }
  function releaseCapture(job) {
    release(job.stream); job.stream=null;
    session('playback');
  }
  function cancel() {
    const job = owner;
    owner = null;
    if (!job) return;
    job.controller.abort();
    host.clearTimeout(job.timer);
    if (job.recorder?.state === 'recording') {
      try { job.recorder.stop(); } catch { /* the track may already be gone */ }
    }
    releaseCapture(job);
    if (job.source) {
      job.source.onended = null;
      try { job.source.stop(); } catch { /* playback never started */ }
      job.source.disconnect();
    }
    job.update('');
  }
  function begin(update) {
    cancel();
    owner = {controller:new AbortController(),update};
    return owner;
  }
  function finish(job, label) {
    if (owner !== job) return;
    cancel();
    job.update(label);
  }
  async function post(job, route, headers, body) {
    job.timer = host.setTimeout(() => finish(job,'voiceOffline'),50000);
    const response = await host.fetch('/api/voice/'+route,{method:'POST',cache:'no-store',credentials:'same-origin',
      signal:job.controller.signal,headers:{...headers,'X-Preview':'1'},body});
    if (!response.ok) throw Error('VOICE_UNAVAILABLE');
    return response;
  }
  async function decode(job, headers, receive) {
    if (owner !== job) return;
    releaseCapture(job);
    host.clearTimeout(job.timer);
    job.update('micDecode');
    const clip = new host.Blob(job.chunks,{type:job.recorder.mimeType || job.chunks[0]?.type});
    if (!clip.size) return finish(job,'micQuiet');
    try {
      const response = await post(job,'stt',headers,clip);
      const {text} = await response.json();
      if (owner === job) finish(job,typeof text==='string' && text.trim() ? receive(text.trim()) : 'micQuiet');
    } catch { finish(job,'voiceOffline'); }
  }
  function stop() {
    const job=owner;
    if (job?.recorder?.state !== 'recording') return;
    host.clearTimeout(job.timer);
    job.update('micDecode');
    job.timer=host.setTimeout(()=>finish(job,'voiceOffline'),5000);
    try { job.recorder.stop(); } catch { return finish(job,'voiceOffline'); }
    releaseCapture(job);
  }
  async function record(headers,update,receive) {
    const job = begin(update);
    const Recorder = host.MediaRecorder;
    if ((!Recorder && !host.AudioWorkletNode) || !host.navigator?.mediaDevices?.getUserMedia || !host.isSecureContext) return finish(job,'micUnsupported');
    update('micWaiting');
    try {
      session('play-and-record');
      const capture=host.navigator.mediaDevices.getUserMedia({audio:true,video:false});
      // Start Web Audio in the input gesture, before the permission sheet resolves.
      const ready=Recorder ? null : unlock(false).then(()=>true,()=>false);
      const stream = await capture;
      if (owner !== job) return release(stream);
      job.stream = stream;
      const mimeType = formats.find(type=>Recorder?.isTypeSupported?.(type));
      if (!Recorder) {
        job.timer=host.setTimeout(()=>finish(job,'micUnsupported'),8000);
        if (!await ready) return finish(job,'micUnsupported');
        if (owner!==job) return;
      }
      const recorder = job.recorder = Recorder ? new Recorder(stream,mimeType ? {mimeType} : {})
        : await pcmRecorder(host,context,stream,job.controller.signal);
      if (owner!==job) return;
      host.clearTimeout(job.timer);
      job.chunks = [];
      recorder.ondataavailable = e=>{ if (owner===job && e.data.size) job.chunks.push(e.data); };
      recorder.onstop = ()=>decode(job,headers,receive);
      recorder.onerror = ()=>finish(job,'voiceOffline');
      recorder.start();
      update('micLive');
      job.timer = host.setTimeout(stop,28000);
    } catch (e) { finish(job,e.name==='NotAllowedError'?'micDenied':'micUnsupported'); }
  }
  async function unlock(playback=true) {
    if (playback) session('playback');
    const Audio = host.AudioContext ?? host.webkitAudioContext;
    if (!context || context.state==='closed') context = new Audio();
    if (context.state!=='running') await context.resume();
  }
  async function segment(job,headers,index) {
    if (job!==owner) return;
    job.update('voiceLoad');
    try {
      const response = await post(job,job.route,{...headers,'Content-Type':'application/json','X-Voice-Part':String(index)},'{}');
      const total=Number(response.headers.get('X-Voice-Parts')??1);
      if (!Number.isInteger(total) || total<=index || total>100 || (job.route==='sample' && total!==1)) throw Error('VOICE_UNAVAILABLE');
      const audio = await context.decodeAudioData(await response.arrayBuffer());
      if (job!==owner) return;
      host.clearTimeout(job.timer);
      const source = job.source = context.createBufferSource();
      source.buffer = levelSpeechBuffer(audio);
      source.connect(context.destination);
      source.onended = ()=>{
        source.disconnect();
        job.source=null;
        if (index+1<total) segment(job,headers,index+1);
        else finish(job,'');
      };
      source.start();
      job.update('voicePlaying');
    } catch (e) { finish(job,e.name==='NotAllowedError'?'voiceBlocked':'voiceOffline'); }
  }
  async function playback(headers,update,route) {
    const job = begin(update);
    job.route=route;
    update('voiceLoad');
    try {
      job.timer = host.setTimeout(()=>finish(job,'voiceBlocked'),5000);
      await unlock();
      if (job!==owner) return;
      host.clearTimeout(job.timer);
      await segment(job,headers,0);
    } catch (e) { finish(job,e.name==='NotAllowedError'?'voiceBlocked':'voiceOffline'); }
  }
  const play=(headers,update)=>playback(headers,update,'tts');
  const sample=(headers,update)=>playback({...headers,'X-Table-View':'-/0/-'},update,'sample');
  return {record,stop,play,sample,unlock,cancel};
}
