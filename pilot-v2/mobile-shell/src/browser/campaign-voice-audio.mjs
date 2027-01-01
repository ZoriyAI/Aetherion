import {pcmRecorder} from './campaign-voice-pcm.mjs';
import {levelSpeechBuffer} from './campaign-voice-level.mjs';
import {speechFetch} from './campaign-speech-transport.mjs';
import {beforeAbort,reportCampaignEvent} from './campaign-operation.mjs';

// One job owns its deadline and cancellation, including platform calls that ignore abort.
class AudioJob {
  controller=new AbortController();
  version=0;
  constructor(host,update) { this.host=host;this.update=update; }
  clear() { this.version++;this.host.clearTimeout(this.timer);this.timer=null; }
  deadline(ms,expire) {
    this.clear();const version=this.version;
    this.timer=this.host.setTimeout(()=>{if(this.version===version)expire();},ms);
  }
  wait(task) { return beforeAbort(this.controller.signal,task); }
}
const formats = ['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'];
export function audioOperations(host) {
  let owner, context;
  const released=new WeakSet();
  function safely(action,event='AUDIO_RELEASE_FAILED') {
    try { action();return true; } catch { reportCampaignEvent(event);return false; }
  }
  function notify(job,label) { return safely(()=>job.update(label),'DRAW_FAILED'); }
  function release(stream) {
    if (!stream) return;
    let tracks;
    if (!safely(()=>{tracks=stream.getTracks();})) return;
    for (const track of tracks) {
      if (released.has(track)) continue;
      released.add(track);
      safely(()=>track.stop());
    }
  }
  function session(type) {
    // Public API, supported by Safari; no permission prompt and no routing hack.
    // https://www.w3.org/TR/audio-session/#microphone-mediastreamtrack
    safely(()=>{
      const audioSession=host.navigator?.audioSession;
      if (audioSession && audioSession.type!==type) audioSession.type=type;
    });
  }
  function releaseCapture(job) {
    const stream=job.stream;job.stream=null;
    release(stream);
    session('playback');
  }
  function releaseSource(job,stop=false) {
    const source=job.source;job.source=null;
    if (!source) return;
    safely(()=>{source.onended=null;});
    if (stop) safely(()=>source.stop());
    safely(()=>source.disconnect());
  }
  function finish(job,label) {
    if (owner!==job) return;
    owner=null;
    job.clear();
    job.controller.abort();
    const preparation=job.preparation;job.preparation=null;
    if (preparation) { preparation.clear();preparation.controller.abort(); }
    safely(()=>{if (job.recorder?.state==='recording') job.recorder.stop();});
    releaseCapture(job);
    releaseSource(job,true);
    notify(job,label);
  }
  function cancel() { if (owner) finish(owner,''); }
  function begin(update) {
    cancel();
    owner=new AudioJob(host,update);
    return owner;
  }
  function deadline(job,ms,label,event) {
    job.deadline(ms,()=>{
      if (owner!==job) return;
      reportCampaignEvent(event);
      finish(job,label);
    });
  }
  async function post(job,route,headers,body,operation=job) {
    const options={method:'POST',cache:'no-store',credentials:'same-origin',
      signal:operation.controller.signal,headers:{...headers,'X-Preview':'1'},body};
    const response=await operation.wait(()=>route==='stt'
      ? speechFetch(host.fetch.bind(host),'/api/voice/stt',options,()=>owner===job,host)
      : host.fetch('/api/voice/'+route,options));
    if (!response.ok) throw Error('VOICE_UNAVAILABLE');
    return response;
  }
  async function decode(job,headers,receive) {
    if (owner!==job) return;
    try {
      releaseCapture(job);
      // Both attempts share the original clip, seat/locale binding and one deadline.
      // No new capture or permission request; handoff cancels even the retry pause.
      deadline(job,50000,'voiceOffline','DECODE_TIMEOUT');
      if (!notify(job,'micDecode')) return finish(job,'voiceOffline');
      if (owner!==job) return;
      const clip=new host.Blob(job.chunks,{type:job.recorder.mimeType || job.chunks[0]?.type});
      if (!clip.size) return finish(job,'micQuiet');
      const response=await post(job,'stt',headers,clip);
      const {text}=await job.wait(()=>response.json());
      if (owner===job) finish(job,typeof text==='string' && text.trim() ? receive(text.trim()) : 'micQuiet');
    } catch {
      if (owner===job) { reportCampaignEvent('DECODE_FAILED');finish(job,'voiceOffline'); }
    }
  }
  function stop() {
    const job=owner;
    if (!job) return;
    try {
      if (job.recorder?.state!=='recording') return;
      deadline(job,5000,'voiceOffline','MIC_TIMEOUT');
      if (!notify(job,'micDecode')) return finish(job,'voiceOffline');
      if (owner!==job) return;
      job.recorder.stop();
      releaseCapture(job);
    } catch { reportCampaignEvent('CAPTURE_FAILED');finish(job,'voiceOffline'); }
  }
  async function record(headers,update,receive) {
    const job=begin(update),binding={...headers};
    try {
      const Recorder=host.MediaRecorder;
      if ((!Recorder && !host.AudioWorkletNode) || !host.navigator?.mediaDevices?.getUserMedia || !host.isSecureContext) return finish(job,'micUnsupported');
      deadline(job,30000,'micUnsupported','MIC_TIMEOUT');
      if (!notify(job,'micWaiting')) return finish(job,'voiceOffline');
      if (owner!==job) return;
      session('play-and-record');
      const capture=Promise.resolve(host.navigator.mediaDevices.getUserMedia({audio:true,video:false})).then(stream=>{
        // A dismissed permission sheet may still resolve after the next seat starts capture.
        if (owner!==job || job.controller.signal.aborted) release(stream);
        else job.stream=stream;
        return stream;
      });
      // Start Web Audio in the input gesture, before the permission sheet resolves.
      const ready=Recorder ? null : unlock(false).then(()=>true,()=>false);
      const stream=await job.wait(()=>capture);
      if (owner!==job) return;
      const mimeType=formats.find(type=>Recorder?.isTypeSupported?.(type));
      if (!Recorder) {
        deadline(job,8000,'micUnsupported','MIC_TIMEOUT');
        if (!await job.wait(()=>ready)) return finish(job,'micUnsupported');
      }
      const recorder=job.recorder=Recorder ? new Recorder(stream,mimeType ? {mimeType} : {})
        : await job.wait(()=>pcmRecorder(host,context,stream,job.controller.signal));
      if (owner!==job) return;
      job.clear();
      job.chunks=[];
      recorder.ondataavailable=e=>{
        if (owner!==job) return;
        try { if(e.data.size) job.chunks.push(e.data); }
        catch { reportCampaignEvent('CAPTURE_FAILED');finish(job,'voiceOffline'); }
      };
      recorder.onstop=()=>decode(job,binding,receive);
      recorder.onerror=()=>{if(owner===job){reportCampaignEvent('CAPTURE_FAILED');finish(job,'voiceOffline');}};
      recorder.start();
      if (!notify(job,'micLive')) return finish(job,'voiceOffline');
      if (owner===job) job.deadline(28000,()=>{if(owner===job)stop();});
    } catch (e) {
      if (owner===job) {
        reportCampaignEvent(e?.name==='NotAllowedError'?'MIC_DENIED':'CAPTURE_FAILED');
        finish(job,e?.name==='NotAllowedError'?'micDenied':'micUnsupported');
      }
    }
  }
  async function unlock(playback=true) {
    if (playback) session('playback');
    const Audio=host.AudioContext ?? host.webkitAudioContext;
    if (!context || context.state==='closed') context=new Audio();
    if (context.state!=='running') await context.resume();
  }
  function prepare(job,headers,index) {
    // One bounded lookahead belongs to the same public job, but its timeout must
    // neither replace the output watchdog nor cut off the part already playing.
    const part=job.preparation=new AudioJob(host);
    part.deadline(50000,()=>{part.timedOut=true;part.controller.abort();});
    part.promise=(async()=>{
      try {
        const response=await post(job,job.route,{...headers,'Content-Type':'application/json','X-Voice-Part':String(index)},'{}',part);
        const total=Number(response.headers.get('X-Voice-Parts')??1);
        if (!Number.isInteger(total) || total<=index || total>100 || (job.route==='sample' && total!==1)
          || (job.total!==undefined && total!==job.total)) throw Error('VOICE_UNAVAILABLE');
        const bytes=await part.wait(()=>response.arrayBuffer());
        const audio=await part.wait(()=>job.context.decodeAudioData(bytes));
        if (owner!==job) return {};
        const seconds=audio.duration ?? audio.getChannelData(0).length/audio.sampleRate;
        if (!Number.isFinite(seconds) || seconds<=0) throw Error('VOICE_UNAVAILABLE');
        return {audio:levelSpeechBuffer(audio),total,seconds};
      } catch (error) {
        // Never reject an unobserved background promise or retain platform error
        // text. The current part owns the UI until its natural ended event.
        return {failed:true,blocked:error?.name==='NotAllowedError',timedOut:part.timedOut===true};
      } finally { part.clear();part.controller.abort(); }
    })();
    return part;
  }
  async function segment(job,headers,index) {
    if (job!==owner) return;
    try {
      job.clear();
      if (!notify(job,'voiceLoad')) return finish(job,'voiceOffline');
      if (owner!==job) return;
      const part=job.preparation ?? prepare(job,headers,index);
      const result=await job.wait(()=>part.promise);
      if (job!==owner) return;
      job.preparation=null;
      if (result.failed) {
        reportCampaignEvent(result.timedOut?'AUDIO_TIMEOUT':'PLAYBACK_FAILED');
        return finish(job,result.blocked?'voiceBlocked':'voiceOffline');
      }
      const {audio,total,seconds}=result;
      job.total=total;
      const source=job.source=job.context.createBufferSource();
      source.buffer=audio;
      source.connect(job.context.destination);
      source.onended=()=>{
        if (owner!==job || job.source!==source) return;
        releaseSource(job);
        job.clear();
        if (index+1<total) segment(job,headers,index+1);
        else finish(job,'');
      };
      // Output needs its own deadline: suspended audio contexts may never emit ended.
      // Size it per decoded segment so long narration keeps its full playback time.
      const playbackMs=Math.ceil(seconds*1000);
      deadline(job,playbackMs+Math.max(5000,Math.ceil(playbackMs/4)),'voiceOffline','AUDIO_TIMEOUT');
      source.start();
      if (!notify(job,'voicePlaying')) return finish(job,'voiceOffline');
      if (owner===job && job.source===source && index+1<total) prepare(job,headers,index+1);
    } catch (e) {
      if (owner===job) {
        reportCampaignEvent('PLAYBACK_FAILED');
        finish(job,e?.name==='NotAllowedError'?'voiceBlocked':'voiceOffline');
      }
    }
  }
  async function playback(headers,update,route) {
    const job=begin(update);
    job.route=route;
    const binding={...headers};
    try {
      deadline(job,5000,'voiceBlocked','AUDIO_TIMEOUT');
      if (!notify(job,'voiceLoad')) return finish(job,'voiceOffline');
      if (owner!==job) return;
      await job.wait(()=>unlock());
      if (job!==owner) return;
      job.context=context;
      await segment(job,binding,0);
    } catch (e) {
      if (owner===job) {
        reportCampaignEvent('PLAYBACK_FAILED');
        finish(job,e?.name==='NotAllowedError'?'voiceBlocked':'voiceOffline');
      }
    }
  }
  const play=(headers,update)=>playback(headers,update,'tts');
  const sample=(headers,update)=>playback({...headers,'X-Table-View':'-/0/-'},update,'sample');
  return {record,stop,play,sample,unlock,cancel};
}
