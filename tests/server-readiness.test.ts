import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {monitorServer} from '../scripts/server-readiness.mjs'

function child(code:string){
 const process=spawn(globalThis.process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','pipe']})
 return monitorServer(process)
}
const healthServer=`import http from 'node:http'; const server=http.createServer((req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({version:'verified'}))});server.listen(0,'127.0.0.1',()=>{const url='http://127.0.0.1:'+server.address().port+'/health';process.stdout.write('initializing\\nAETHER');setTimeout(()=>process.stdout.write('ION http: '+url+'\\n'),40)})`

test('readiness buffers fragments and retains a marker emitted before ready is called',async()=>{
 const monitor=child(healthServer)
 try{
  // Obtain the server-selected port only from this retained child's output.
  let url:string|undefined
  for(let i=0;i<100&&!url;i++){
   url=monitor.diagnostics().match(/http:\/\/127\.0\.0\.1:\d+\/health/)?.[0]
   if(!url)await new Promise(r=>setTimeout(r,10))
  }
  assert.ok(url)
  assert.equal((await monitor.ready(url,{timeoutMs:1_000,validate:health=>assert.equal(health.version,'verified')})).version,'verified')
 }finally{await monitor.stop()}
})

test('readiness reports early exit and stderr instead of navigating',async()=>{
 const monitor=child(`process.stderr.write('startup rejected');process.exit(7)`)
 try{await assert.rejects(monitor.ready('http://127.0.0.1:1/health',{timeoutMs:1_000}),/exit=7.*startup rejected/)}finally{await monitor.stop()}
})

test('readiness handles spawn failure without an unhandled error',async()=>{
 const monitor=monitorServer(spawn('/nonexistent/aetherion-test-executable',[],{stdio:['ignore','pipe','pipe']}))
 try{await assert.rejects(monitor.ready('http://127.0.0.1:1/health',{timeoutMs:1_000}),/ENOENT/)}finally{await monitor.stop()}
})

test('initialization without a readiness marker has a deadline and bounded shutdown',async()=>{
 const monitor=child(`process.on('SIGTERM',()=>{});setInterval(()=>{},1000)`)
 try{await assert.rejects(monitor.ready('http://127.0.0.1:1/health',{timeoutMs:100}),/deadline exceeded/)}finally{await monitor.stop({timeoutMs:50})}
})

test('a hung health response cannot outlive the overall readiness deadline',async()=>{
 const monitor=child(`import http from 'node:http';http.createServer(()=>{}).listen(0,'127.0.0.1',function(){console.log('AETHERION http://127.0.0.1:'+this.address().port+'/health')})`)
 try{
  let url:string|undefined
  for(let i=0;i<100&&!url;i++){url=monitor.diagnostics().match(/http:\/\/127\.0\.0\.1:\d+\/health/)?.[0];if(!url)await new Promise(r=>setTimeout(r,10))}
  assert.ok(url)
  await assert.rejects(monitor.ready(url,{timeoutMs:120,requestTimeoutMs:50}),/deadline exceeded/)
 }finally{await monitor.stop()}
})

test('an already aborted readiness signal fails immediately',async()=>{
 const monitor=child('setInterval(()=>{},1000)')
 try{await assert.rejects(monitor.ready('http://127.0.0.1:1/health',{signal:AbortSignal.abort(new Error('owner cancellation'))}),/owner cancellation/)}finally{await monitor.stop()}
})

test('a responding health endpoint with the wrong version never counts as ready',async()=>{
 const monitor=child(healthServer)
 try{
  let url:string|undefined
  for(let i=0;i<100&&!url;i++){url=monitor.diagnostics().match(/http:\/\/127\.0\.0\.1:\d+\/health/)?.[0];if(!url)await new Promise(r=>setTimeout(r,10))}
  assert.ok(url)
  let validated=false
  await assert.rejects(monitor.ready(url,{timeoutMs:500,validate:health=>{validated=true;assert.equal(health.version,'required')}}),/deadline exceeded/)
  assert.ok(validated,'The real health response must have been rejected by version validation')
 }finally{await monitor.stop()}
})
