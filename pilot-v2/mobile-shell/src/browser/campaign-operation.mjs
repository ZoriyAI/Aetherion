// Fixed events only. Exceptions, audio, player input and operation IDs stay out of device logs.
const events = Object.freeze({
  DRAW_FAILED:['ERROR','DISPLAY'], REDRAWN:['INFO','DISPLAY'],
  TIMEOUT:['WARN','CAMPAIGN'], INVALID_RESPONSE:['ERROR','CAMPAIGN'],
  FAILED:['ERROR','CAMPAIGN'], REJECTED:['WARN','CAMPAIGN'], STORAGE_FAILED:['WARN','STORAGE'],
  RETRY:['WARN','SPEECH'], RETRIED:['INFO','SPEECH'], PROBE:['WARN','SPEECH'],
  SPEECH_EDIT:['INFO','SPEECH'], RECEIPT:['INFO','SPEECH'], PROBE_FAILED:['ERROR','SPEECH'], BODY_CANCEL_FAILED:['WARN','SPEECH'],
  DECODE_FAILED:['ERROR','STT'], DECODE_TIMEOUT:['WARN','STT'], CAPTURE_FAILED:['ERROR','MIC'],
  MIC_DENIED:['WARN','MIC'], MIC_TIMEOUT:['WARN','MIC'], PLAYBACK_FAILED:['ERROR','TTS'],
  AUDIO_RELEASE_FAILED:['WARN','AUDIO'], AUDIO_TIMEOUT:['WARN','AUDIO'],
});
export function reportCampaignEvent(event) {
  if (typeof event !== 'string' || !Object.hasOwn(events,event)) return;
  const [level,component]=events[event];
  try { globalThis.console?.[level.toLowerCase()]?.('['+level+'] component='+component+' event='+event); }
  catch { /* Diagnostics cannot decide whether a turn succeeded. */ }
}

export function requireTime(signal) {
  if (signal?.aborted) throw Error('TIMEOUT');
}

// Cancellation must settle the waiter even when a fetch adapter or a body decoder ignores its signal.
// The task only produces data. Callers must still check ownership before applying the result.
export async function beforeAbort(signal,task) {
  if (!signal) return task();
  requireTime(signal);
  let stop;
  const expired=new Promise((_,reject)=>{stop=()=>reject(Error('TIMEOUT'));});
  signal.addEventListener('abort',stop,{once:true});
  try {
    const result=await Promise.race([task(),expired]);
    requireTime(signal);
    return result;
  } finally { signal.removeEventListener('abort',stop); }
}

// A command or a private journal read owns exactly one lock and one deadline, including recovery.
export class CampaignAttempt {
  #controller=new AbortController();
  #timer;
  constructor(client) { this.client=client; }
  get signal() { return this.#controller.signal; }
  start() {
    this.client.busy=true;
    this.#timer=setTimeout(()=>this.#controller.abort(),this.client.timeoutMs);
    if (!this.#notify()) throw Error('RENDER_FAILED');
  }
  failure(error) {
    const code=this.signal.aborted?'TIMEOUT':error?.message || 'REQUEST_FAILED';
    if (code!=='RENDER_FAILED') reportCampaignEvent(['TIMEOUT','INVALID_RESPONSE'].includes(code)?code:
      /^4\d\d$/.test(code)?'REJECTED':'FAILED');
    return code;
  }
  finish(acknowledged) {
    clearTimeout(this.#timer);
    this.client.busy=false;
    // Redraw the same result only. A committed command is never sent again to repair a display fault.
    if (!this.#notify(acknowledged) && this.#notify(acknowledged)) reportCampaignEvent('REDRAWN');
  }
  #notify(acknowledged) {
    try { this.client.changed(this.client,acknowledged); return true; }
    catch { reportCampaignEvent('DRAW_FAILED'); return false; }
  }
}
