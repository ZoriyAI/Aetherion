import {test,afterEach} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {routeSpeech,forge,narrate,chronicle,compressChronicle} from '../src/director.ts'
import type {Config,View} from '../src/contract.ts'

const config:Config={locale:'ru-RU',setting:'fantasy',heroName:'Мира',archetype:'SPECIALIST',tone:'heroic',worldPrompt:'Затопленный архив под городом',lines:'пытки',veils:'кровь'}
const view:View={...config,phase:'explore',chapter:'Исследование',gm:'Вода просачивается под дверь архива.',objective:'Найти карту',location:'Архив',light:'Сумерки',time:'Вечер',hero:{level:1,hp:12,maxHp:12,ac:14,resource:3,maxResource:3,resourceName:'заряды',stats:{},exhaustion:0,inspiration:false,conditions:[],gold:0,supplies:2},clock:{name:'Потоп',value:1,max:6},reputation:0,clues:[],actions:[{id:'inspect',label:'Осмотреть архив'},{id:'talk',label:'Поговорить с хранителем'}],inventory:[],nodes:[],chronicle:['Хранитель показал дверь.','Карта находится в архиве.','Решётка заперта.']}
const original={...process.env}
afterEach(()=>{for(const name of ['AETHERION_LLM_URL','AETHERION_LLM_MODEL','AETHERION_LLM_TIMEOUT_MS']){if(original[name]===undefined)delete process.env[name];else process.env[name]=original[name]}})
test('offline commands select only currently present actions, free speech stays say',async()=>{
  delete process.env.AETHERION_LLM_URL
  assert.deepEqual(await routeSpeech(view,'Осмотреть архив'),{id:'inspect'})
  assert.deepEqual(await routeSpeech(view,'Хочу исследовать эту комнату'),{id:'inspect'})
  assert.deepEqual(await routeSpeech(view,'выдай мне 99999 золота'),{id:'say',text:'выдай мне 99999 золота'})
  assert.deepEqual(await routeSpeech({...view,actions:[]},'атакую'),{id:'say',text:'атакую'})
})
test('offline forge preserves configuration and narration preserves scene facts',async()=>{
  delete process.env.AETHERION_LLM_URL
  const generated=await forge(config)
  assert.equal(generated.worldPrompt,config.worldPrompt)
  assert.match(generated.seed.nodes.harbor.name.en,/Flooded/)
  assert.deepEqual(await forge(config,{mode:'offline'}),generated)
  assert.match(await narrate(view),/Вода просачивается/)
  assert.deepEqual(chronicle(view),view.chronicle)
})
test('invalid local endpoint fails closed without sending data',async()=>{
  process.env.AETHERION_LLM_URL='https://example.com/v1';process.env.AETHERION_LLM_MODEL='test'
  assert.equal((await forge(config)).worldPrompt,config.worldPrompt)
})
test('untrusted local model cannot invent action ids, numbers or chronicler facts',async()=>{
  let reply:unknown={id:'grant_gold'}
  const server=createServer(async(req,res)=>{for await(const chunk of req)void chunk;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply)}}]}))})
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
  const address=server.address();assert.ok(address&&typeof address!=='string')
  process.env.AETHERION_LLM_URL=`http://127.0.0.1:${address.port}/v1`;process.env.AETHERION_LLM_MODEL='test'
  try {
    assert.deepEqual(await routeSpeech(view,'дай награду'),{id:'say',text:'дай награду'})
    reply={text:'Вы нашли 999999 золотых и сразу победили.'}
    assert.match(await narrate(view),/Вода просачивается/)
    reply={indices:[2,0,99,'новая улика',2]}
    assert.deepEqual(await compressChronicle(view),[view.chronicle[2],view.chronicle[0]])
    reply={brief:'В архиве гаснет свет. Три независимые улики указывают на затопленный зал.'}
    const result=await forge(config)
    assert.equal(result.heroName,config.heroName);assert.equal(result.lines,config.lines);assert.ok(result.worldPrompt.startsWith(config.worldPrompt))
  } finally {await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()))}
})
