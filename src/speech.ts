import type {IncomingMessage,ServerResponse} from 'node:http'
import {isRuTtsLexicon,prepareRuTTS,type RuTtsLexicon} from './ru-tts.ts'

function backend():URL|null {
  if(!process.env.AETHERION_SPEECH_URL)return null
  const value=new URL(process.env.AETHERION_SPEECH_URL)
  if(!['http:','https:'].includes(value.protocol)||!['127.0.0.1','localhost','[::1]'].includes(value.hostname)||value.username||value.password)throw new Error('Speech backend must be credential-free loopback')
  return value
}
function reply(res:ServerResponse,status:number,value:unknown){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value))}

/** Same-origin audio proxy. Browser audio is forwarded only to configured loopback worker. */
export async function speech(req:IncomingMessage,res:ServerResponse,lexicon:RuTtsLexicon={}):Promise<void> {
  try{
    const path=new URL(req.url||'/', 'http://localhost').pathname
    if(path==='/audio/status'&&req.method==='GET'){
      const target=backend()
      if(!target){reply(res,200,{local:false,stt:false,tts:false,error:'local_speech_not_configured'});return}
      target.pathname='/health';const result=await fetch(target,{redirect:'error',signal:AbortSignal.timeout(3000)})
      if(!result.ok)throw new Error('worker_not_ready')
      reply(res,200,await result.json());return
    }
    if(!['/audio/tts','/audio/stt'].includes(path)||req.method!=='POST'){reply(res,404,{error:'audio_route_not_found'});return}
    // Reject browser cross-origin audio requests even if the game server has no CSRF middleware.
    const origin=req.headers.origin
    if(origin&&new URL(origin).host!==req.headers.host){reply(res,403,{error:'cross_origin_audio_denied'});return}
    let length=0;const chunks:Buffer[]=[]
    for await(const chunk of req){const part=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);length+=part.length;if(length>8*1024*1024){reply(res,413,{error:'audio_size_limit'});return}chunks.push(part)}
    let payload=Buffer.concat(chunks)
    if(path==='/audio/tts'){
      if(payload.length>12000){reply(res,413,{error:'speech_text_size_limit'});return}
      let parsed:Record<string,unknown>
      try{const value:unknown=JSON.parse(payload.toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError('Invalid speech object');parsed=value as Record<string,unknown>}catch{reply(res,400,{error:'invalid_speech_request'});return}
      if(typeof parsed.text!=='string'||!parsed.text.trim()||parsed.text.length>1800||(typeof parsed.locale!=='string'||!['ru-RU','en-US'].includes(parsed.locale))||!['gm','npc',undefined].includes(parsed.speaker as string|undefined)){reply(res,400,{error:'invalid_speech_request'});return}
      if(parsed.locale==='ru-RU'){
        if(parsed.ttsLexicon!==undefined&&!isRuTtsLexicon(parsed.ttsLexicon)){reply(res,400,{error:'invalid_speech_lexicon'});return}
        const prepared=prepareRuTTS(parsed.text as string,{...lexicon,...(parsed.ttsLexicon as RuTtsLexicon|undefined)})
        if(!prepared.text){reply(res,400,{error:'invalid_speech_request'});return}
        if(prepared.text.length>12000){reply(res,413,{error:'speech_text_size_limit'});return}
        payload=Buffer.from(JSON.stringify({...parsed,text:prepared.text,ttsMetadata:prepared.metadata}))
      }
    }
    const target=backend()
    if(!target){reply(res,503,{local:false,stt:false,tts:false,error:'local_speech_not_configured'});return}
    target.pathname=path.slice('/audio'.length)
    const locale=String(req.headers['x-speech-locale']||'ru-RU')
    if(!['ru-RU','en-US'].includes(locale)){reply(res,400,{error:'invalid_speech_locale'});return}
    const result=await fetch(target,{method:'POST',redirect:'error',headers:{'Content-Type':path==='/audio/tts'?'application/json':String(req.headers['content-type']||'application/octet-stream'),'X-Speech-Locale':locale},body:payload,signal:AbortSignal.timeout(90000)})
    const audio=Buffer.from(await result.arrayBuffer())
    res.writeHead(result.status,{'Content-Type':result.headers.get('content-type')||'application/octet-stream','Cache-Control':'no-store','Content-Length':audio.length});res.end(audio)
  }catch(error){console.warn(JSON.stringify({component:'speech',outcome:'error',error:error instanceof Error?error.name:'unknown'}));if(!res.headersSent&&req.url==='/audio/status')reply(res,200,{local:false,stt:false,tts:false,error:'speech_worker_offline'});else if(!res.headersSent)reply(res,503,{error:'local_speech_unavailable'});else res.end()}
}
