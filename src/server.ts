import {CLASS_CATALOG,SPECIES,BACKGROUNDS,ORIGIN_FEATS} from './classes.ts'
const catalog={classId:CLASS_CATALOG.map(({id,name,archetype,subclasses,defaultStats})=>({id,name,archetype,subclasses,defaultStats})),speciesId:SPECIES,backgroundId:BACKGROUNDS,feats:ORIGIN_FEATS}
import { createServer, type RequestListener } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { resolve, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'
import { isPartyPacket } from './table-store.ts'
import { speech } from './speech.ts'
import { openStore, Fault, sceneVoice } from './store.ts'
import {projectSoloPlayerView,playerVisibleText} from './player-visibility.ts'
import {createAccess,listenerConfig,wifiTransport,type ListenerConfig} from './lan.ts'
import {initializeCatalogV2,closeCatalogV2} from './catalog-v2/runtime.ts'
import {CampaignCatalogPinError} from './catalog-v2/campaign-pins.ts'
import {initializeSrdCatalog,srdSnapshot,closeSrdCatalog} from './srd-catalog/runtime.ts'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const {version}=JSON.parse(readFileSync(resolve(root,'package.json'),'utf8')) as {version:string}
const listener=listenerConfig()
const wifi=wifiTransport(listener)
initializeSrdCatalog()
initializeCatalogV2()
const srdNotice=readFileSync(resolve(root,'LICENSE-SRD-5.2.1-CC-BY-4.0.txt'),'utf8')
const sockets=new WebSocketServer({noServer:true,maxPayload:16384})
const db=openStore(process.env.AETHERION_DB||resolve(root,'.local/data/aetherion.sqlite'))
const mime:Record<string,string>={'.mjs':'text/javascript','.js':'text/javascript;charset=utf-8','.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.svg':'image/svg+xml','.glb':'model/gltf-binary','.woff2':'font/woff2','.png':'image/png','.webmanifest':'application/manifest+json','.webp':'image/webp','.jpg':'image/jpeg'}
const localAI=!!(process.env.AETHERION_LLM_URL&&process.env.AETHERION_LLM_MODEL)
// Both transports use the same store, seat subscriptions and reaction deadlines.
// The loopback authorization policy is never applied to a LAN request.
function transport(config:ListenerConfig,allow?:(ip:string|undefined)=>boolean){
 const access=createAccess(config)
 const serve:RequestListener=async(req,res)=>{
  if(allow&&!allow(req.socket.remoteAddress)){res.writeHead(403).end();return}
  if(!await access.guard(req,res))return
  if(req.url?.startsWith('/audio/')){void speech(req,res).catch(()=>res.destroy());return}
  if(!['GET','HEAD'].includes(req.method||'')){res.writeHead(403).end();return}
  const url=(req.url||'/').split('?')[0]
  if(url==='/licenses/srd'){
   res.writeHead(200,{'Content-Type':'text/plain;charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'}).end(req.method==='HEAD'?undefined:srdNotice)
   return
  }
  if(url==='/health'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({ok:true,version,localAI,srd:srdSnapshot()??null}));return}
  let path=url==='/'?'index.html':url.slice(1),dir='web'
  if(path.startsWith('vendor/')) {dir='node_modules';path=path.slice(7)
    if(path!=='@dimforge/rapier3d-compat/dist/rapier.mjs'&&!/^(three\/(build|examples\/jsm)\/.+\.js|@fontsource\/[a-z-]+\/files\/[\w-]+\.woff2)$/.test(path)){res.writeHead(404).end();return}}
  const file=resolve(root,dir,path)
  const type=mime[extname(file)]
  if(!file.startsWith(resolve(root,dir)+'/')||path.includes('..')||!type||!statSync(file,{throwIfNoEntry:false})?.isFile()){res.writeHead(404).end();return}
  res.writeHead(200,{'Content-Type':type,'Cache-Control':config.lan?'private, no-store':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'})
  if(req.method==='HEAD'){res.end();return}
  createReadStream(file).on('error',()=>res.destroy()).pipe(res)
 }
 const server=config.lan?createHttpsServer({cert:config.cert,key:config.key,minVersion:'TLSv1.2'},serve):createServer(serve)
 server.on('upgrade',(req,socket,head)=>{
  if((allow&&!allow(req.socket.remoteAddress))||!access.admitted(req,true)||req.url!=='/play'){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');return}
  sockets.handleUpgrade(req,socket,head,ws=>sockets.emit('connection',ws,req))
 })
 return server
}
// A socket joins broadcasts only after the store authenticated the seat.
const subscriptions=new WeakMap<WebSocket,{room:string,player:string}>()
// Deadlines are persisted. A connected table should advance even when nobody clicks.
// The first authenticated resume also resolves overdue windows after a server restart.
const timers=new Map<string,{id:string,timer:NodeJS.Timeout}>()
function watchDeadline(room:string){
  const window=db.table.deadline(room),old=timers.get(room)
  if(window&&old?.id===window.id)return
  if(old){clearTimeout(old.timer);timers.delete(room)}
  if(!window)return
  const timer=setTimeout(()=>{
    timers.delete(room)
    try{
      if(db.table.expire(room,window.id)){
        for(const client of sockets.clients){
          const sub=subscriptions.get(client)
          if(sub?.room===room&&client.readyState===WebSocket.OPEN)client.send(JSON.stringify(db.table.project(room,sub.player)))
        }
      }
      watchDeadline(room)
    }catch{console.error('Table reaction timeout failed. Pending state retained for resume.')}
  },Math.max(1,window.at-Date.now()))
  timers.set(room,{id:window.id,timer:timer.unref()})
}
sockets.on('connection',ws=>{
  const send=(obj:unknown)=>{if(ws.readyState===1)ws.send(JSON.stringify(obj))}
  send({type:'HELLO',localAI,catalog})
  let active=0
  ws.on('message',async raw=>{
    let turn_id:string|undefined
    try{
      active++
      if(active>2)throw new Fault('busy')
      const msg=JSON.parse(raw.toString())
      turn_id=msg.turn_id
      if(isPartyPacket(msg)){
        const previous=subscriptions.get(ws)
        if(previous&&(previous.room!==msg.campaign_id||previous.player!==msg.player_id))throw new Fault('seat_denied')
        const created=msg.type==='SESSION_CREATE'?await db.draft(msg):undefined
        const outcome=created?{result:'ok',audience:'self',whisper:undefined,seat_token:undefined}:await db.table.handle(msg)
        subscriptions.set(ws,{room:msg.campaign_id,player:msg.player_id})
        watchDeadline(msg.campaign_id)
        if(created)send(created)
        if('privateInfo' in outcome&&outcome.privateInfo){
          send({...outcome.privateInfo,campaign_id:msg.campaign_id,turn_id:msg.turn_id})
          return
        }
        for(const client of sockets.clients){
          const sub=subscriptions.get(client)
          if(!sub||sub.room!==msg.campaign_id||client.readyState!==WebSocket.OPEN)continue
          const own=client===ws
          if(outcome.audience==='self'&&!own)continue
          const note=outcome.whisper
          if(note){
            if(sub.player!==note.from&&sub.player!==note.recipient_id)continue
            client.send(JSON.stringify({type:'PRIVATE_WHISPER',campaign_id:sub.room,...note}))
          }
          const snapshot=db.table.project(sub.room,sub.player)
          const ack=own?{turn_id:msg.turn_id,result:outcome.result,seat_token:outcome.seat_token}:{}
          client.send(JSON.stringify({...snapshot,...ack}))
        }
        return
      }
      if(['SESSION_CREATE','DRAFT_ANSWER','RESUME_DRAFT','PREPARE_WORLD','EDIT_WORLD'].includes(msg.type)){send(await db.draft(msg));return}
      let playerView:ReturnType<typeof projectSoloPlayerView>|undefined
      const reply=await db.handle(msg,progress=>send({type:'FORGE_PROGRESS',turn_id,progress}),(visible,source)=>{
        playerView=projectSoloPlayerView(visible,source)
      })
      if(!playerView)throw new Fault('projection_missing')
      send({...reply,view:playerView})
      const v=reply.view
      // A generated paraphrase must not override a ruling, risk or reaction window.
      if(localAI && reply.adjudication?.verdict!=='REFERENCE' && reply.result==='ok' && !v.pendingRoll && v.phase!=='combat' && v.phase!=='death' && (msg.type==='CREATE'||msg.type==='FORGE'||msg.action==='say'||v.phase==='epilogue'||msg.action?.startsWith('travel:'))){
        const version=reply.state_version
        const scene=v.nodes.find(n=>n.current)?.id
        const started=performance.now()
        // The optional paraphraser receives player-safe prose. Internal roll
        // thresholds and enemy health must never become narration input.
        const narrationView=v.strictDnd2024?{...v,gm:playerView.gm,chronicle:playerView.chronicle,actions:playerView.actions,enemy:undefined,pendingRoll:undefined,lastRoll:undefined}:v
        if(scene)void sceneVoice(narrationView).then(line=>{
          const text=db.currentVoice(reply.campaign_id,version,scene,line)
          if(text)send({type:'NARRATION',campaign_id:reply.campaign_id,scene_id:scene,state_version:version,text:v.strictDnd2024?playerVisibleText(text,v.locale):text,latency_ms:Math.round(performance.now()-started)})
        }).catch(()=>{})
      }
    }catch(e){send({type:'ERROR',code:e instanceof CampaignCatalogPinError?e.code:e instanceof Fault?e.message:e instanceof Error&&e.message==='srd_snapshot_mismatch'?'srd_snapshot_mismatch':'invalid',turn_id})}
    finally{active--}
  })
})
const bindings=[{config:listener,server:transport(listener)}]
if(wifi)bindings.push({config:wifi.config,server:transport(wifi.config,wifi.allow)})
for(const {config,server} of bindings){
  if(config===wifi?.config)server.on('error',()=>console.error('Wi-Fi transport unavailable. Desktop access is unchanged.'))
  server.listen(config.port,config.host,()=>console.log(config.lan
    ?'AETHERION '+config.origin+'/pair (HTTPS; game access secret required)'
    :'AETHERION http://'+(config.host==='::1'?'[::1]':config.host)+':'+config.port))
}
process.once('SIGTERM',async()=>{
  for(const ws of sockets.clients)ws.terminate()
  await Promise.all(bindings.map(({server})=>new Promise<void>(done=>server.close(()=>done()))))
  closeCatalogV2();closeSrdCatalog();db.close();process.exit(0)
})
