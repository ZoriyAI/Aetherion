/** Local-only audio adapter. No browser-vendor SpeechRecognition or hosted TTS.
 * @param {{onText?:(text:string)=>void,onState?:(state:{state:string,locale:string,interim:string,final:string,recognitionSupported:boolean,synthesisSupported:boolean,levelSource:string,recognitionService:string})=>void,onLevel?:(level:number)=>void,onError?:(message:string)=>void}} callbacks
 */
export function createVoice({onText=()=>{},onState=()=>{},onLevel=()=>{},onSpectrum=()=>{},onError=()=>{}}={}) {
  const win=globalThis.window,nav=globalThis.navigator;
  const buttons=new Set();
  let locale='ru-RU',state='idle',base='/audio',capabilities={local:false,stt:false,tts:false,ttsLocales:[]};
  let held=false,unlocked=false,epoch=0,recorder=null,mic=null,source=null,audio=null,analyser=null,meter,holdLimit,request=null,finalText='';
  const message=(ru,en)=>locale==='ru-RU'?ru:en;
  const mediaAvailable=()=>!!(nav?.mediaDevices?.getUserMedia&&win?.MediaRecorder);
  const audioAvailable=()=>!!(win?.AudioContext||win?.webkitAudioContext);
  function publish(next) {
    state=next;
    for(const button of buttons){button.dataset.voice=next;button.dataset.transcript='';button.dataset.levelSource='audio-rms';button.setAttribute('aria-pressed',String(next==='listening'||next==='starting'));button.title=message('Удерживайте для речи. Аудио обрабатывается только на этом компьютере.','Hold to talk. Audio is processed only on this computer.');}
    onState({state:next,locale,interim:'',final:finalText,recognitionSupported:!!capabilities.stt&&mediaAvailable(),synthesisSupported:!!capabilities.tts&&audioAvailable(),levelSource:'audio-rms',recognitionService:'local-only'});
  }
  function zero(){clearInterval(meter);meter=undefined;onLevel(0);if(analyser){analyser.disconnect();analyser=null;}}
  async function context(){if(!audio||audio.state==='closed'){const Audio=win.AudioContext||win.webkitAudioContext;audio=new Audio();}if(audio.state==='suspended')await audio.resume();return audio;}
  function measure(input,output){
    zero();analyser=audio.createAnalyser();analyser.fftSize=256;analyser.smoothingTimeConstant=.45;input.connect(analyser);if(output)analyser.connect(audio.destination);
    const samples=new Float32Array(analyser.fftSize),bins=new Uint8Array(analyser.frequencyBinCount);
    meter=setInterval(()=>{if(!analyser)return;analyser.getFloatTimeDomainData(samples);let sum=0;for(const n of samples)sum+=n*n;const rms=Math.sqrt(sum/samples.length);
      if(output){
        onLevel(Math.min(1,rms*3.5));
        analyser.getByteFrequencyData?.(bins);
        onSpectrum({bins,sampleRate:audio.sampleRate,fftSize:analyser.fftSize,rms});
      }
    },16);
  }
  function tracksOff(){if(mic){mic.getTracks().forEach(track=>track.stop());mic=null;}}
  function stop(){
    epoch++;held=false;clearTimeout(holdLimit);request?.abort();request=null;
    const active=recorder;recorder=null;
    if(active&&active.state!=='inactive'){active.onstop=null;active.ondataavailable=null;active.stop();}
    tracksOff();if(source){source.onended=null;try{source.stop();}catch{/* An already-ended source needs no further cancellation. */}source.disconnect();source=null;}zero();publish('idle');
  }
  async function setLocal(endpoint='/audio'){
    const origin=win?.location?.origin||globalThis.location?.origin;
    if(!origin)return false;
    const url=new URL(endpoint,origin);
    if(url.origin!==origin||!url.pathname.startsWith('/audio'))throw new TypeError('Speech must use this application’s local audio proxy');
    base=url.pathname.replace(/\/$/,'');
    try{const result=await fetch(base+'/status',{cache:'no-store',signal:AbortSignal.timeout(4000)});const value=await result.json();capabilities={local:value.local===true,stt:value.local===true&&value.stt===true,tts:value.local===true&&value.tts===true,ttsLocales:Array.isArray(value.ttsLocales)?value.ttsLocales:[]};}catch{capabilities={local:false,stt:false,tts:false,ttsLocales:[]};}
    publish(state);return capabilities.local;
  }
  async function start(){
    stop();unlocked=true;held=true;const token=epoch;finalText='';
    if(!capabilities.local||!capabilities.stt){held=false;publish('unsupported');onError(message('Локальное распознавание недоступно. Используйте текст.','Local speech recognition is unavailable. Use text.'));return;}
    if(!mediaAvailable()||win?.isSecureContext===false){held=false;publish('unsupported');onError(message('Микрофон требует HTTPS или localhost и поддержку записи. Используйте текст.','Microphone access requires HTTPS or localhost and recording support. Use text.'));return;}
    publish('starting');
    try{
      const stream=await nav.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      if(token!==epoch||!held){stream.getTracks().forEach(track=>track.stop());return;}
      mic=stream;const ctx=await context();if(token!==epoch||!held){tracksOff();return;}
      measure(ctx.createMediaStreamSource(stream),false);
      const type=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(t=>win.MediaRecorder.isTypeSupported(t));
      const captured=new win.MediaRecorder(stream,type?{mimeType:type}:undefined);recorder=captured;const chunks=[];
      captured.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      captured.onstop=async()=>{
        tracksOff();zero();recorder=null;
        if(token!==epoch)return;
        publish('processing');const clip=new Blob(chunks,{type:captured.mimeType});
        if(!clip.size){publish('idle');return;}
        request=new AbortController();
        try{const response=await fetch(base+'/stt',{method:'POST',headers:{'Content-Type':clip.type,'X-Speech-Locale':locale},body:clip,signal:request.signal});if(!response.ok)throw new Error('local_stt_failed');const result=await response.json();if(token!==epoch)return;finalText=typeof result.text==='string'?result.text.trim():'';publish('idle');if(finalText)onText(finalText);else onError(message('Речь не распознана. Попробуйте ещё раз или используйте текст.','No speech was recognized. Retry or use text.'));}catch(error){if(token!==epoch)return;publish('error');onError(message('Локальное распознавание не ответило. Используйте текст.','Local recognition failed. Use text.'));}
      };
      captured.onerror=()=>{if(token!==epoch)return;stop();publish('error');onError(message('Не удалось записать микрофон. Используйте текст.','Microphone recording failed. Use text.'));};
      captured.start();publish('listening');holdLimit=setTimeout(release,30000);
    }catch(error){if(token!==epoch)return;stop();publish('error');onError(error?.name==='NotAllowedError'?message('Доступ к микрофону запрещён. Разрешите его в настройках сайта.','Microphone permission was denied. Allow it in site settings.'):message('Микрофон недоступен. Проверьте устройство или используйте текст.','The microphone is unavailable. Check the device or use text.'));}
  }
  function release(){held=false;clearTimeout(holdLimit);if(recorder?.state==='recording'){publish('processing');recorder.stop();}}
  function bind(button){
    buttons.add(button);button.style.touchAction='none';publish(state);
    const down=event=>{if(event.button!==undefined&&event.button!==0)return;event.preventDefault();button.setPointerCapture?.(event.pointerId);void start();};
    const up=event=>{event.preventDefault();release();};
    const keydown=event=>{if(['Space','Enter'].includes(event.code)&&!event.repeat){event.preventDefault();void start();}};
    const keyup=event=>{if(['Space','Enter'].includes(event.code)){event.preventDefault();release();}};
    const visibility=()=>{if(document.hidden)stop();};
    const listeners=[['pointerdown',down],['pointerup',up],['pointercancel',stop],['lostpointercapture',release],['keydown',keydown],['keyup',keyup],['blur',stop]];
    listeners.forEach(([name,fn])=>button.addEventListener(name,fn));document.addEventListener('visibilitychange',visibility);win?.addEventListener('pagehide',stop);
    return ()=>{listeners.forEach(([name,fn])=>button.removeEventListener(name,fn));document.removeEventListener('visibilitychange',visibility);win?.removeEventListener('pagehide',stop);buttons.delete(button);stop();if(!buttons.size&&audio){void audio.close();audio=null;}};
  }
  async function speak(text,speaker='gm'){
    stop();const token=epoch;
    if(!capabilities.local||!capabilities.tts){onError(message('Локальный голос недоступен. Текст остаётся на экране.','Local speech is unavailable. Read the text on screen.'));return;}
    if(!audioAvailable()||(!unlocked&&!nav?.userActivation?.isActive)){onError(message('Нажмите кнопку озвучивания для включения голоса.','Press read aloud to enable speech.'));return;}
    if(capabilities.ttsLocales.length&&!capabilities.ttsLocales.includes(locale)){onError(message('Локальный голос выбранного языка не установлен.','A local voice for this language is not installed.'));return;}
    unlocked=true;const value=String(text??'').replace(/\[(?:emotion|voice|ambient):\s*[\w-]{1,50}\]/gi,'').trim();if(!value)return;
    try{
      const ctx=await context();if(token!==epoch)return;publish('processing');request=new AbortController();
      const response=await fetch(base+'/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:value.slice(0,1800),locale,speaker:speaker==='npc'?'npc':'gm'}),signal:request.signal});
      if(!response.ok)throw new Error('local_tts_failed');const buffer=await ctx.decodeAudioData(await response.arrayBuffer());if(token!==epoch)return;
      source=ctx.createBufferSource();source.buffer=buffer;measure(source,true);source.onended=()=>{if(token!==epoch)return;source=null;zero();publish('idle');};publish('speaking');source.start();
    }catch(error){if(token!==epoch)return;console.warn('Local audio playback failed:',error?.name,error?.message);zero();publish('error');onError(message('Локальное озвучивание не ответило. Текст остаётся на экране.','Local speech playback failed. Text remains on screen.'));}
  }
  if(win?.location?.origin)void setLocal('/audio');
  return {bind,speak,stop,setLocal,setLocale(next){if(!['ru-RU','en-US'].includes(next))throw new TypeError('Unsupported voice locale');stop();locale=next;publish('idle');}};
}
