import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,execFileSync,type ChildProcess} from 'node:child_process'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs'
import {request as httpsRequest,type RequestOptions} from 'node:https'
import {request as httpRequest,type IncomingHttpHeaders} from 'node:http'
import {createServer} from 'node:net'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {WebSocket} from 'ws'
import {listenerConfig,wifiTransport} from '../src/lan.ts'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const pause=(ms:number)=>new Promise(r=>setTimeout(r,ms))
async function until<T>(fn:()=>T|undefined,label:string):Promise<T>{
  const deadline=Date.now()+15000
  while(Date.now()<deadline){const value=fn();if(value!==undefined)return value;await pause(20)}
  throw new Error('Timed out: '+label)
}
async function port(){const s=createServer();await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));const p=(s.address() as {port:number}).port;await new Promise<void>(r=>s.close(()=>r()));return p}
async function stop(child:ChildProcess){
  const exited=()=>child.exitCode!==null||child.signalCode!==null
  if(exited())return
  child.kill('SIGTERM')
  await until(()=>exited()?true:undefined,'owned server shutdown')
}

test('LAN configuration fails closed before opening a listener',()=>{
  assert.deepEqual(listenerConfig({},[]),{lan:false,host:'127.0.0.1',port:4387})
  assert.throws(()=>listenerConfig({AETHERION_HOST:'0.0.0.0'},[]),/explicit/)
  assert.throws(()=>listenerConfig({AETHERION_LAN:'1'},[]),/requires/)
  assert.throws(()=>listenerConfig({},['--lan']),/requires/)
  assert.throws(()=>listenerConfig({PORT:'0'},[]),/PORT/)
  assert.throws(()=>listenerConfig({AETHERION_LAN:'yes'},[]),/0 or 1/)
  for(const origin of ['http://localhost:443','https://user:pass@localhost','https://localhost/path','https://localhost?secret=x','https://localhost#secret','https://localhost/']){
    assert.throws(()=>listenerConfig({AETHERION_LAN:'1',PORT:'443',AETHERION_ORIGIN:origin,AETHERION_TLS_CERT:'unused',AETHERION_TLS_KEY:'unused',AETHERION_ACCESS_SECRET_FILE:'unused'},[]),/canonical HTTPS/)
  }
})

test('isolated HTTPS: gated assets/audio/WSS, exact Host/Origin, real shared creation and default loopback',async t=>{
  const base=resolve(root,'.local/alpha4/lan-tests');mkdirSync(base,{recursive:true,mode:0o700})
  const out=mkdtempSync(resolve(base,'run-'))
  const key=resolve(out,'key.pem'),cert=resolve(out,'cert.pem'),secretFile=resolve(out,'access-secret')
  // Retained test-only key and secret. Never trusted or installed on the host.
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1,DNS:localhost'],{stdio:'ignore'})
  const secret=randomBytes(32).toString('base64url');writeFileSync(secretFile,secret+'\n',{mode:0o600})
  const ca=readFileSync(cert),tlsPort=await port(),origin=`https://127.0.0.1:${tlsPort}`
  let desktopPort=await port()
  while(desktopPort===tlsPort)desktopPort=await port()
  const children:ChildProcess[]=[],clients:WebSocket[]=[],evidence:string[]=[];let logs=''
  async function start(port:number,lan:boolean,dual=false){
    const env={...process.env,AETHERION_WIFI_HOST:dual?'127.0.0.1':'',AETHERION_WIFI_PORT:String(tlsPort),PORT:String(dual?desktopPort:port),AETHERION_DB:resolve(out,lan?'lan.sqlite':'loopback.sqlite'),AETHERION_LAN:lan&&!dual?'1':'0',AETHERION_HOST:'127.0.0.1',AETHERION_ORIGIN:origin,AETHERION_TLS_CERT:cert,AETHERION_TLS_KEY:key,AETHERION_ACCESS_SECRET_FILE:secretFile,AETHERION_LLM_URL:'',AETHERION_LLM_MODEL:'',AETHERION_SPEECH_URL:''}
    const child=spawn(process.execPath,['src/server.ts'],{cwd:root,env,stdio:['ignore','pipe','pipe']});children.push(child)
    let own='';for(const stream of [child.stdout,child.stderr])stream!.on('data',b=>{own+=String(b);logs+=String(b)})
    await until(()=>{if(child.exitCode!==null)throw new Error('Owned listener exited before ready');return (dual?own.includes(origin+'/pair')&&own.includes('http://127.0.0.1:'+desktopPort):own.includes('AETHERION '))?true:undefined},'isolated listener ready')
    return child
  }
  function request(path:string,{headers={},method='GET',body='',plainPort}: {headers?:Record<string,string>,method?:string,body?:string,plainPort?:number}={}):Promise<{status:number,headers:IncomingHttpHeaders,body:string}>{
    return new Promise((resolve,reject)=>{
      const options:RequestOptions={hostname:'127.0.0.1',servername:'localhost',port:plainPort||tlsPort,path,method,ca,headers}
      const req=(plainPort?httpRequest:httpsRequest)(options,res=>{let text='';res.setEncoding('utf8');res.on('data',s=>text+=s);res.on('end',()=>resolve({status:res.statusCode!,headers:res.headers,body:text}))})
      req.on('error',reject);req.end(body)
    })
  }
  async function rejectedWS(headers:Record<string,string>){
    const code=await new Promise<number>((resolve,reject)=>{
      const options={ca,servername:'localhost',headers}
      const ws=new WebSocket(origin.replace('https:','wss:')+'/play',options);clients.push(ws)
      ws.on('unexpected-response',(_req,res)=>{res.resume();resolve(res.statusCode!);ws.terminate()})
      ws.on('open',()=>reject(new Error('Unadmitted WSS unexpectedly opened')));ws.on('error',()=>{})
      const timer=setTimeout(()=>reject(new Error('WSS denial timed out')),6000);timer.unref();ws.on('close',()=>clearTimeout(timer))
    });assert.equal(code,403)
  }
  try{
    const dual=wifiTransport(listenerConfig({},[]),{AETHERION_WIFI_HOST:'127.0.0.1',AETHERION_WIFI_PORT:String(tlsPort),AETHERION_ORIGIN:origin,AETHERION_TLS_CERT:cert,AETHERION_TLS_KEY:key,AETHERION_ACCESS_SECRET_FILE:secretFile})
    assert.ok(dual?.allow('127.0.0.1'))
    assert.equal(dual?.allow('192.0.2.13'),false)
    assert.equal(dual?.allow(undefined),false)
    assert.throws(()=>wifiTransport(listenerConfig({},[]),{AETHERION_WIFI_HOST:'0.0.0.0'}))
    const firstServer=await start(tlsPort,true,true)
    assert.equal((await request('/health',{plainPort:desktopPort})).status,200)
    for(const path of ['/','/shared.html','/shared.js','/vendor/three/build/three.module.js','/health','/audio/status'])assert.equal((await request(path)).status,401,path+' without cookie')
    assert.equal((await request('/audio/stt',{method:'POST',headers:{Origin:origin},body:'test'})).status,401)
    assert.equal((await request('/shared.html?token='+secret)).status,401,'query token never authenticates')
    assert.equal((await request('/pair?secret='+secret)).status,401,'pair query never authenticates')
    const form=await request('/pair');assert.equal(form.status,200);assert.match(form.body,/method="post"/);assert.ok(!form.body.includes(secret));assert.equal(form.headers['cache-control'],'no-store')
    evidence.push('Unauthenticated game, JS, vendor, health, GET/POST audio and query token denied; only minimal pairing form public')
    for(const Origin of ['https://evil.invalid','null','http://127.0.0.1:'+tlsPort])assert.equal((await request('/pair',{headers:{Origin}})).status,403)
    assert.equal((await request('/pair',{headers:{Host:'evil.invalid:'+tlsPort,'X-Forwarded-Host':'127.0.0.1:'+tlsPort,'X-Forwarded-Proto':'https'}})).status,403)
    const pairHeaders={Origin:origin,'Content-Type':'application/x-www-form-urlencoded'}
    assert.equal((await request('/pair',{method:'POST',headers:pairHeaders,body:'secret=incorrect'})).status,403)
    assert.equal((await request('/pair',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'secret='+secret})).status,403)
    assert.equal((await request('/pair',{method:'POST',headers:pairHeaders,body:'secret='+secret+'&secret='+secret})).status,403)
    assert.equal((await request('/pair',{method:'POST',headers:pairHeaders,body:'secret='+secret+'&extra='+'x'.repeat(1100)})).status,413)
    const paired=await request('/pair',{method:'POST',headers:pairHeaders,body:'secret='+secret})
    assert.equal(paired.status,303);assert.equal(paired.headers.location,'/shared.html')
    const setCookie=paired.headers['set-cookie']![0];assert.match(setCookie,/Secure; HttpOnly; SameSite=Strict/);assert.ok(!setCookie.includes(secret));const Cookie=setCookie.split(';')[0]
    for(const path of ['/shared.html','/shared.js','/health','/audio/status'])assert.equal((await request(path,{headers:{Cookie}})).status,200,path+' with cookie')
    assert.equal((await request('/shared.html',{headers:{Cookie}})).headers['cache-control'],'private, no-store')
    assert.equal((await request('/shared.html',{headers:{Cookie:Cookie+'; '+Cookie}})).status,401)
    assert.equal((await request('/health',{headers:{Cookie,Host:'evil.invalid:'+tlsPort}})).status,403)
    assert.equal((await request('/health',{headers:{Cookie,Origin:'https://evil.invalid'}})).status,403)
    assert.equal((await request('/audio/tts',{method:'POST',headers:{Cookie},body:'{}'})).status,403,'audio POST needs exact Origin')
    assert.equal((await request('/audio/tts',{method:'POST',headers:{Cookie,Origin:'http://127.0.0.1:'+tlsPort},body:'{}'})).status,403)
    const audio=await request('/audio/tts',{method:'POST',headers:{Cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({text:'Проверка доступа',locale:'ru-RU'})})
    assert.equal(audio.status,503);assert.equal(JSON.parse(audio.body).error,'local_speech_not_configured','authenticated audio reaches the actual unconfigured speech adapter')
    evidence.push('Exact Host and HTTPS Origin enforced including authenticated requests and audio POST; no forwarded header authority')
    await rejectedWS({Origin:origin});await rejectedWS({Cookie:'__Host-aetherion=invalid',Origin:origin});await rejectedWS({Cookie});await rejectedWS({Cookie,Origin:'https://evil.invalid'});await rejectedWS({Cookie,Origin:origin,Host:'evil.invalid:'+tlsPort})
    evidence.push('WSS rejects absent/bad cookie, absent/bad Origin and foreign Host before HELLO')
    const frames:Record<string,any>[]=[]
    const ws=new WebSocket(origin.replace('https:','wss:')+'/play',{ca,headers:{Cookie,Origin:origin}});clients.push(ws)
    ws.on('message',raw=>frames.push(JSON.parse(String(raw))));let error:Error|undefined;ws.on('error',e=>error=e)
    await until(()=>{if(error)throw error;return frames.find(x=>x.type==='HELLO')},'authenticated WSS HELLO')
    const campaign=randomUUID(),player=randomUUID(),turn=randomUUID()
    ws.send(JSON.stringify({type:'SESSION_CREATE',campaign_id:campaign,player_id:player,turn_id:turn,state_version:0,table_mode:'shared_device',player_count:4,offline:true,config:{worldFirst:true,locale:'ru-RU',setting:'noir',worldPrompt:'Тестовый детективный город и тайная библиотека.',tone:'mystery',scope:'campaign',lines:'',veils:'',strictDnd2024:true,startLevel:5}}))
    const draft=await until(()=>frames.find(x=>x.turn_id===turn&&(x.type==='DRAFT_UPDATED'||x.type==='ERROR')),'shared creation through real WSS')
    assert.equal(draft.type,'DRAFT_UPDATED');assert.ok(draft.seat_token)
    const room=await until(()=>frames.find(x=>x.type==='ROOM_SYNC'),'shared room projection')
    assert.equal(room.seats.length,4);assert.equal(room.table_mode,'shared_device');assert.equal(room.strictDnd2024,true)
    ws.send(JSON.stringify({type:'SEAT_RESUME',campaign_id:campaign,player_id:player,turn_id:randomUUID(),state_version:room.state_version,seat_token:'invalid'}))
    const denial=await until(()=>frames.find(x=>x.type==='ERROR'),'seat denial independent from LAN cookie');assert.equal(denial.code,'seat_denied')
    evidence.push('Authenticated actual WSS creates persisted four-seat shared-device room; wrong seat token still rejected')
    ws.terminate()
    const sameTable:Record<string,any>[]=[]
    const desktop=new WebSocket(`ws://127.0.0.1:${desktopPort}/play`)
    clients.push(desktop)
    desktop.on('message',raw=>sameTable.push(JSON.parse(String(raw))))
    await until(()=>sameTable.find(x=>x.type==='HELLO'),'same-process desktop HELLO')
    desktop.send(JSON.stringify({type:'SEAT_RESUME',campaign_id:campaign,player_id:player,turn_id:randomUUID(),state_version:room.state_version,seat_token:draft.seat_token}))
    const joined=await until(()=>sameTable.find(x=>x.type==='ROOM_SYNC'||x.type==='ERROR'),'desktop resumes the HTTPS seat')
    assert.equal(joined.type,'ROOM_SYNC')
    assert.equal(joined.campaign_id,campaign)
    assert.equal(joined.seats.length,4)
    desktop.terminate()
    evidence.push('One process and one store: desktop resumes a named four-player Wi-Fi seat with the original credential')
    await stop(firstServer);await start(tlsPort,true)
    assert.equal((await request('/shared.html',{headers:{Cookie}})).status,401,'restart revokes old browser session')
    const rePair=await request('/pair',{method:'POST',headers:pairHeaders,body:'secret='+secret});assert.equal(rePair.status,303)
    const nextCookie=rePair.headers['set-cookie']![0].split(';')[0];assert.notEqual(nextCookie,Cookie)
    const resumedFrames:Record<string,any>[]=[]
    const resumed=new WebSocket(origin.replace('https:','wss:')+'/play',{ca,headers:{Cookie:nextCookie,Origin:origin}});clients.push(resumed)
    resumed.on('message',b=>resumedFrames.push(JSON.parse(String(b))));resumed.on('error',()=>{})
    await until(()=>resumedFrames.find(x=>x.type==='HELLO'),'re-paired WSS after restart')
    const resumeTurn=randomUUID();resumed.send(JSON.stringify({type:'SEAT_RESUME',campaign_id:campaign,player_id:player,turn_id:resumeTurn,state_version:room.state_version,seat_token:draft.seat_token}))
    const restored=await until(()=>resumedFrames.find(x=>x.turn_id===resumeTurn),'persisted shared room readback after restart');assert.equal(restored.type,'ROOM_SYNC');assert.equal(restored.seats.length,4);assert.equal(restored.campaign_id,campaign)
    resumed.terminate();evidence.push('Actual process restart revokes cookie; re-pair plus original seat credential resumes persisted four-seat room')
    const plain=await port();await start(plain,false)
    assert.equal((await request('/health',{plainPort:plain})).status,200)
    assert.equal((await request('/shared.html',{plainPort:plain})).status,200)
    assert.equal((await request('/health',{plainPort:plain,headers:{Host:'evil.invalid:'+plain}})).status,403)
    const localFrames:Record<string,any>[]=[];const localWs=new WebSocket(`ws://127.0.0.1:${plain}/play`);clients.push(localWs);localWs.on('message',b=>localFrames.push(JSON.parse(String(b))));localWs.on('error',()=>{})
    await until(()=>localFrames.find(x=>x.type==='HELLO'),'unchanged default WS')
    localWs.terminate();evidence.push('Default loopback HTTP assets and unauthenticated local WS HELLO preserved; bad Host rejected')
    assert.ok(!logs.includes(secret));assert.ok(!logs.includes(Cookie));assert.ok(!logs.includes(draft.seat_token))
    evidence.push('Server stdout/stderr contains no game secret, cookie or seat token')
    writeFileSync(resolve(out,'report.json'),JSON.stringify({status:'pass',listener:'127.0.0.1 only',evidence,boundaries:['No physical phone, microphone, real LAN, trust installation, firewall change or deployment performed.','Self-signed test TLS certificate accepted only via isolated client ca option.']},null,2)+'\n',{mode:0o600})
    t.diagnostic('Retained evidence: '+resolve(out,'report.json'))
  }finally{
    for(const ws of clients)ws.terminate()
    for(const child of children)await stop(child)
    // Preserve logs and all artifacts; no test cleanup or deletion.
    writeFileSync(resolve(out,'server.log'),logs.replaceAll(secret,'[redacted]'),{mode:0o600})
  }
})
