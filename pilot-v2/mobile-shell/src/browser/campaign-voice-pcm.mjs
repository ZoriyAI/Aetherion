// WebKit builds without MediaRecorder can still feed the same local recognizer.
const modules=new WeakMap();
export function pcmWave(chunks, rate) {
  const count=chunks.reduce((n,a)=>n+a.length,0);
  if (!count || count>rate*30 || count*2+44>8*1024*1024) return null;
  const bytes=new Uint8Array(count*2+44), fmt=new DataView(bytes.buffer);
  function tag(pos,text) { for (const c of text) bytes[pos++]=c.charCodeAt(0); }
  tag(0,'RIFF');
  fmt.setUint32(4,bytes.length-8,true);
  tag(8,'WAVEfmt ');
  fmt.setUint32(16,16,true);
  fmt.setUint16(20,1,true);
  fmt.setUint16(22,1,true);
  fmt.setUint32(24,rate,true);
  fmt.setUint32(28,rate*2,true);
  fmt.setUint16(32,2,true);
  fmt.setUint16(34,16,true);
  tag(36,'data');
  fmt.setUint32(40,count*2,true);
  let pos=44;
  for (const chunk of chunks) for (const sample of chunk) {
    const v=Math.min(1,Math.max(-1,sample));
    fmt.setInt16(pos,Math.round(v*(v<0?32768:32767)),true);
    pos+=2;
  }
  return bytes;
}

export async function pcmRecorder(host,context,stream,signal) {
  if (!modules.has(context)) {
    const url=new URL('./campaign-voice-worklet.mjs',import.meta.url);
    const ready=context.audioWorklet.addModule(url).catch(e=>{modules.delete(context);throw e;});
    modules.set(context,ready);
  }
  await modules.get(context);
  if (signal.aborted) return null;
  const source=context.createMediaStreamSource(stream);
  const node=new host.AudioWorkletNode(context,'table-input',{channelCount:1,channelCountMode:'explicit'});
  let samples=0;
  const chunks=[];
  const dispose=()=>{
    source.disconnect(); node.disconnect(); node.port.onmessage=null; node.port.close();
    chunks.length=0;
  };
  const capture={
    mimeType:'audio/wav',state:'inactive',
    start() {
      node.port.onmessage=({data})=>{
        if (signal.aborted) return;
        if (data!==null) {
          samples+=data.length;
          if (samples>context.sampleRate*30 || samples*2+44>8*1024*1024) return capture.onerror();
          chunks.push(data);
          return;
        }
        const bytes=pcmWave(chunks,context.sampleRate);
        if (bytes) capture.ondataavailable({data:new host.Blob([bytes],{type:capture.mimeType})});
        signal.removeEventListener('abort',dispose);
        dispose();
        capture.onstop();
      };
      node.onprocessorerror=()=>capture.onerror();
      source.connect(node);
      node.connect(context.destination);
      capture.state='recording';
    },
    stop() {
      capture.state='inactive';
      if (!signal.aborted) node.port.postMessage('stop');
    },
  };
  signal.addEventListener('abort',dispose,{once:true});
  return capture;
}
