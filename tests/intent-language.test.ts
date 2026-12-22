import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {affirmativeIntentText,hasIntentNegation} from '../src/intent-language.ts'
import {routeSpeech} from '../src/director.ts'
import type {View} from '../src/contract.ts'

const view={locale:'ru-RU',phase:'explore',location:'Архив',actions:[
 {id:'attack',label:'Атаковать стража'},
 {id:'inspect',label:'Осмотреть архив'},
 {id:'talk',label:'Поговорить с хранителем'},
 {id:'short_rest',label:'Короткий отдых'},
 {id:'long_rest',label:'Длинный отдых'},
 {id:'roll',label:'Бросить кубик'},
 {id:'flee',label:'Отступить'}
]} as View

test('negated Russian and English action families stay speech instead of executing commands',async()=>{
 for(const text of [
  'Я не атакую стража','Не осматривать архив','Я не исследую руины и не атакую: хочу услышать ответ',
  'Я не хочу поговорить с хранителем','Без короткого отдыха','Не нужен длинный отдых','Не бросай кубик','Я не отступаю',
  "I don't attack the guard","I don’t search the archive",'I do not inspect','Never talk to the keeper',
  "I won't take a short rest",'No long rest','Do not roll the dice',"I can't flee",'Without attacking or searching',"I do not attack, inspect or flee",'Не атакую, осматриваю или отступаю','Do not: attack the guard'
 ]){
  assert.ok(hasIntentNegation(text),text)
  assert.deepEqual(await routeSpeech(view,text),{id:'say',text},text)
 }
})

test('explicit affirmative alternatives survive negative clauses without reactivating rejected actions',async()=>{
 for(const [text,id] of [
  ['Не атакую, а хочу исследовать комнату','inspect'],
  ['Я не исследую руины. Хочу поговорить с хранителем','talk'],
  ["I don't attack, but inspect the archive",'inspect'],
  ['Do not search; instead talk to the keeper','talk'],
  ["I don't attack, I inspect the archive",'inspect'],
  ['Не разговариваю, вместо этого атакую стража','attack']
 ])assert.deepEqual(await routeSpeech(view,text),{id},text)
})

test('affirmative commands and words merely containing negator letters remain unchanged',async()=>{
 assert.equal(affirmativeIntentText('Исследую неизвестный небосвод'), 'Исследую неизвестный небосвод')
 assert.equal(hasIntentNegation('Небо над неизвестным кораблём'),false)
 assert.equal(hasIntentNegation('Notebook beside the northern door'),false)
 assert.deepEqual(await routeSpeech(view,'Осмотреть архив'),{id:'inspect'})
 assert.deepEqual(await routeSpeech(view,'I inspect the archive'),{id:'inspect'})
 assert.deepEqual(await routeSpeech(view,'Атакую стража'),{id:'attack'})
})

test('model inference cannot override an unresolved negative clause with a mechanical action',async()=>{
 let requests=0
 const server=createServer(async(req,res)=>{requests++;for await(const chunk of req)void chunk;res.end(JSON.stringify({choices:[{message:{content:'{"id":"inspect"}'}}]}))})
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
 const address=server.address();assert.ok(address&&typeof address!=='string')
 const original={url:process.env.AETHERION_LLM_URL,model:process.env.AETHERION_LLM_MODEL}
 process.env.AETHERION_LLM_URL=`http://127.0.0.1:${address.port}/v1`;process.env.AETHERION_LLM_MODEL='test'
 try {
  const text='Я не исследую руины, хочу услышать его ответ'
  assert.deepEqual(await routeSpeech(view,text),{id:'say',text})
  assert.equal(requests,0)
 } finally {
  if(original.url===undefined)delete process.env.AETHERION_LLM_URL;else process.env.AETHERION_LLM_URL=original.url
  if(original.model===undefined)delete process.env.AETHERION_LLM_MODEL;else process.env.AETHERION_LLM_MODEL=original.model
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
 }
})
