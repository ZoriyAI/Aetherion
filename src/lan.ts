import type {IncomingMessage,ServerResponse} from 'node:http'
import {readFileSync} from 'node:fs'
import {isIP} from 'node:net'
import {randomBytes,timingSafeEqual} from 'node:crypto'

const cookieName='__Host-aetherion'
const loopback=new Set(['127.0.0.1','::1','localhost'])
export type ListenerConfig={lan:false,host:string,port:number}|{lan:true,host:string,port:number,origin:string,authority:string,cert:Buffer,key:Buffer,secret:string}

/** Listener policy is checked before the store opens or any socket is bound. */
export function listenerConfig(env:NodeJS.ProcessEnv=process.env,args:readonly string[]=process.argv.slice(2)):ListenerConfig {
  const port=Number(env.PORT||4387)
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('PORT must be an integer from 1 to 65535')
  if(env.AETHERION_LAN!==undefined&&!['0','1'].includes(env.AETHERION_LAN))throw new Error('AETHERION_LAN must be 0 or 1')
  const lan=args.includes('--lan')||env.AETHERION_LAN==='1'
  const host=env.AETHERION_HOST||(lan?'0.0.0.0':'127.0.0.1')
  if(!lan){
    if(!loopback.has(host))throw new Error('Non-loopback binding requires explicit --lan or AETHERION_LAN=1')
    return {lan:false,host,port}
  }
  if(!isIP(host))throw new Error('LAN bind host must be an explicit IP address')
  if(!env.AETHERION_ORIGIN||!env.AETHERION_TLS_CERT||!env.AETHERION_TLS_KEY||!env.AETHERION_ACCESS_SECRET_FILE)throw new Error('LAN requires AETHERION_ORIGIN, AETHERION_TLS_CERT, AETHERION_TLS_KEY and AETHERION_ACCESS_SECRET_FILE')
  let url:URL
  try{url=new URL(env.AETHERION_ORIGIN)}catch{throw new Error('AETHERION_ORIGIN must be one HTTPS origin')}
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||url.origin!==env.AETHERION_ORIGIN||Number(url.port||443)!==port)throw new Error('AETHERION_ORIGIN must be one canonical HTTPS origin matching PORT, without path or credentials')
  const secret=readFileSync(env.AETHERION_ACCESS_SECRET_FILE,'utf8').trim()
  if(!/^[A-Za-z0-9_-]{43,128}$/.test(secret))throw new Error('Access secret file must contain 43 to 128 base64url characters (at least 32 random bytes)')
  return {lan:true,host,port,origin:url.origin,authority:url.host,cert:readFileSync(env.AETHERION_TLS_CERT),key:readFileSync(env.AETHERION_TLS_KEY),secret}
}

function equal(actual:string,expected:string):boolean {
  const a=Buffer.from(actual),b=Buffer.from(expected)
  return a.length===b.length&&timingSafeEqual(a,b)
}
function headerCount(req:IncomingMessage,name:string):number {
  let count=0
  for(let i=0;i<req.rawHeaders.length;i+=2)if(req.rawHeaders[i].toLowerCase()===name)count++
  return count
}

/** Shared admission boundary for static assets, speech, health and WebSocket upgrades. */
export function createAccess(config:ListenerConfig){
  // A separate process-lifetime credential prevents the game secret entering browser cookies.
  const session=randomBytes(32).toString('base64url')
  const validHost=(req:IncomingMessage)=>headerCount(req,'host')===1&&(config.lan?req.headers.host===config.authority:[`127.0.0.1:${config.port}`,`localhost:${config.port}`,`[::1]:${config.port}`].includes(req.headers.host||''))
  const validOrigin=(req:IncomingMessage,required=false)=>{
    if(headerCount(req,'origin')>1)return false
    const origin=req.headers.origin
    if(!origin)return !required
    return origin===(config.lan?config.origin:'http://'+req.headers.host)
  }
  const authenticated=(req:IncomingMessage)=>{
    if(!config.lan)return true
    const matches=(req.headers.cookie||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(cookieName+'='))
    return matches.length===1&&equal(matches[0].slice(cookieName.length+1),session)
  }
  const validRequest=(req:IncomingMessage,upgrade=false)=>validHost(req)&&!!req.url?.startsWith('/')&&!req.url.startsWith('//')&&validOrigin(req,config.lan&&(upgrade||!['GET','HEAD'].includes(req.method||'')))
  const deny=(res:ServerResponse,status:number)=>{res.writeHead(status,{'Cache-Control':'no-store','Content-Type':'text/plain;charset=utf-8','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}).end(status===401?'Для подключения откройте /pair и введите секрет игры.':'Доступ запрещён.')}
  async function pair(req:IncomingMessage,res:ServerResponse):Promise<void>{
    const headers={'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}
    if(req.method==='GET'){
      res.writeHead(200,headers).end('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Подключение к Этериону</title><style>body{font:18px/1.5 system-ui,sans-serif;max-width:32rem;margin:8vh auto;padding:1.25rem;color:#222;background:#faf8f3}h1{font-size:1.8rem}label,input,button{display:block}input,button{box-sizing:border-box;width:100%;min-height:48px;font:inherit;margin-top:.6rem;padding:.65rem;border:1px solid #666;border-radius:.35rem}button{margin-top:1.25rem;background:#242d34;color:white}input:focus,button:focus{outline:3px solid #8d5e1a;outline-offset:3px}</style><h1>Подключиться к игре</h1><p>Введите секрет, полученный от ведущего. Он передаётся только в защищённом теле формы.</p><form method="post" action="/pair"><label>Секрет игры <input name="secret" type="password" required minlength="43" maxlength="128" autocomplete="off" autocapitalize="none" spellcheck="false"></label><button type="submit">Открыть общий стол</button></form></html>')
      return
    }
    if(req.method!=='POST'||req.headers['content-type']!=='application/x-www-form-urlencoded'){deny(res,403);return}
    let size=0;const chunks:Buffer[]=[]
    for await(const chunk of req){
      const part=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=part.length
      if(size>1024){deny(res,413);return}
      chunks.push(part)
    }
    const body=new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
    if(!config.lan||body.size!==1||body.getAll('secret').length!==1||!equal(body.get('secret')||'',config.secret)){deny(res,403);return}
    res.writeHead(303,{...headers,'Set-Cookie':`${cookieName}=${session}; Path=/; Secure; HttpOnly; SameSite=Strict`,'Location':'/shared.html'}).end()
  }
  return {
    admitted:(req:IncomingMessage,upgrade=false)=>validRequest(req,upgrade)&&authenticated(req),
    async guard(req:IncomingMessage,res:ServerResponse):Promise<boolean>{
      if(!validRequest(req)){deny(res,403);return false}
      if(config.lan&&req.url==='/pair'){
        try{await pair(req,res)}catch{if(!res.headersSent)deny(res,400);else res.destroy()}
        return false
      }
      if(!authenticated(req)){deny(res,401);return false}
      return true
    }
  }
}
