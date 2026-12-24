import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {routeSpeech} from '../src/director.ts'
import {proposeTableAction,type TableIntentInput} from '../src/table-intent.ts'
import {tableWorldActions} from '../src/table-world.ts'
import {makeScene,createActor,sceneActions} from '../src/table-scene.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {deviceActions} from '../src/shared-device.ts'
import type {Action,View,Config} from '../src/contract.ts'

const view=(actions:Action[])=>({locale:'en-US',phase:'explore',location:'Room',actions} as View)
const table=(actions:Action[],text:string):TableIntentInput=>({locale:'en-US',scene:'A crossing',offline:true,actions,text})

test('director resolves domain verbs by canonical IDs with unrelated or adversarial UI labels',async()=>{
 const cases:[string,string][]=[['I attack','attack'],['Я осматриваю','inspect'],['I talk','talk'],['Уклоняюсь','guard'],['A short rest','short-rest'],['Длинный отдых','long-rest'],['Roll the dice','roll'],['Отступаю','flee']]
 for(const [text,id] of cases){
  const actions=cases.map(([,id])=>({id,label:'Другой текст интерфейса'}))
  assert.deepEqual(await routeSpeech(view(actions),text),{id})
  assert.deepEqual(await routeSpeech(view(actions.map(a=>({...a,label:'attack inspect talk long rest'}))),text),{id})
 }
 const text='Silver sealed chamber'
 assert.deepEqual(await routeSpeech(view([{id:'unrelated',label:text}]),text),{id:'say',text})
})

test('director preserves ambiguity, negation and affirmative alternatives after label changes',async()=>{
 const actions=[{id:'attack',label:'Inspect'},{id:'inspect',label:'Attack'}]
 for(const text of ['Do not attack','Не осматриваю','I attack and inspect','I attack or inspect','I inspect?'])assert.deepEqual(await routeSpeech(view(actions),text),{id:'say',text})
 assert.deepEqual(await routeSpeech(view(actions),"I don't attack, but inspect"),{id:'inspect'})
 const ambiguous=[{id:'inspect',label:'First'},{id:'search',label:'Second'}]
 assert.deepEqual(await routeSpeech(view(ambiguous),'I inspect'),{id:'say',text:'I inspect'})
 assert.deepEqual(await routeSpeech(view([{id:'inspect',label:'First'},{id:'inspect',label:'Second'}]),'inspect'),{id:'say',text:'inspect'})
})

for(const [locale,text,name] of [['en-US','Go to Amber Gate','Amber Gate'],['ru-RU','Иду в Янтарные ворота','Янтарные ворота']] as const)test(`travel uses destination identity and name independently of presentation: ${locale}`,async()=>{
 const action:Action={id:'travel:other-node',destinationId:'other-node',destinationName:name,label:'UI: totally unrelated'}
 const result=await proposeTableAction({...table([action],text),locale})
 assert.ok('action' in result);assert.equal(result.action,action.id)
 const renamed=await proposeTableAction({...table([{...action,label:'Attack the guard'}],text),locale})
 assert.ok('action' in renamed);assert.equal(renamed.action,result.action)
 assert.ok('clarification' in await proposeTableAction({...table([{...action,destinationName:'Changed'}],text),locale}))
 assert.ok('clarification' in await proposeTableAction({...table([{...action,destinationId:'wrong'}],text),locale}))
 assert.ok('clarification' in await proposeTableAction({...table([{id:action.id,label:'Travel: '+name}],text),locale}))
})

test('destination collisions, duplicate IDs, negation and compound attempts always clarify',async()=>{
 const route:Action={id:'travel:gate',destinationId:'gate',destinationName:'Amber Gate',label:'Shared label'}
 const actions=[route,{id:'inspect',label:'Shared label'}]
 for(const text of ["I don't go to Amber Gate",'Go to Amber Gate?', 'Go to Amber Gate and inspect'])assert.ok('clarification' in await proposeTableAction(table(actions,text)),text)
 assert.ok('clarification' in await proposeTableAction(table([route,{...route,id:'travel:second',destinationId:'second'}],'Go to Amber Gate')))
 assert.ok('clarification' in await proposeTableAction(table([route,{...route,label:'other'}],'travel:gate')))
 const different={...route,id:'travel:second',destinationId:'second',destinationName:'Violet Bridge'}
 const selected=await proposeTableAction(table([route,different],'Go to Violet Bridge'))
 assert.ok('action' in selected);assert.equal(selected.action,'travel:second')
 assert.ok('clarification' in await proposeTableAction(table([route,different],'Go to Amber Gate and Violet Bridge')))
})


test('real scene and shared-device action projections retain structured destination metadata',async()=>{
 const cfg:Config={locale:'en-US',setting:'fantasy',worldPrompt:'Amber harbor',heroName:'',archetype:'STRIKER',tone:'heroic',lines:'',veils:'',worldId:'routing-test'}
 const s=makeScene({...cfg,worldRoster:buildWorldRoster(cfg,cfg.worldId!)},1,true)
 s.actors.one=createActor(s,{heroName:'North',classId:'fighter',speciesId:'human',backgroundId:'soldier'})
 s.floor='one';s.phase='explore'
 const authored=tableWorldActions(s).filter(a=>a.id.startsWith('travel:'))
 assert.ok(authored.length>0)
 for(const route of authored){
  assert.equal(route.id,'travel:'+route.destinationId)
  const target=s.campaign!.graph.nodes.find(n=>n.id===route.destinationId)!
  assert.equal(route.destinationName,target.name.en)
 }
 for(const actions of [sceneActions(s,'one'),deviceActions(s,'one')]){
  const route=actions.find(a=>a.id===authored[0].id)!
  assert.equal(route.destinationName,authored[0].destinationName)
  const projected=actions.map(a=>({...a,label:'Presentation renamed completely'}))
  const result=await proposeTableAction(table(projected,'Go to '+route.destinationName))
  assert.ok('action' in result);assert.equal(result.action,route.id)
 }
})


test('local classifier action inputs exclude presentation labels and details in both routers',async()=>{
 const requests:unknown[]=[]
 const server=createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk
  const body=JSON.parse(raw),input=JSON.parse(body.messages[1].content)
  requests.push(input.actions)
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({id:'inspect',action:'inspect',confidence:0.95})}}]}))
 })
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
 const address=server.address();assert.ok(address&&typeof address!=='string')
 const previous={url:process.env.AETHERION_LLM_URL,model:process.env.AETHERION_LLM_MODEL}
 process.env.AETHERION_LLM_URL=`http://127.0.0.1:${address.port}/v1`;process.env.AETHERION_LLM_MODEL='isolated-test'
 try{
  for(const label of ['Presentation one','Presentation two']){
   const actions=[{id:'inspect',label,detail:'Presentation-only detail'}]
   assert.deepEqual(await routeSpeech(view(actions),'Consider the etching'),{id:'inspect'})
   // Table classification accepts only its own closed schema.
   const proposed=await proposeTableAction({...table(actions,'Consider the etching'),offline:false})
   assert.ok('clarification' in proposed,'extra model fields remain rejected')
  }
  assert.equal(requests.length,4)
  assert.deepEqual(requests[0],requests[2]);assert.deepEqual(requests[1],requests[3])
  for(const actions of requests)assert.deepEqual(actions,[{id:'inspect'}])
 }finally{
  if(previous.url===undefined)delete process.env.AETHERION_LLM_URL;else process.env.AETHERION_LLM_URL=previous.url
  if(previous.model===undefined)delete process.env.AETHERION_LLM_MODEL;else process.env.AETHERION_LLM_MODEL=previous.model
  await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()))
 }
})
