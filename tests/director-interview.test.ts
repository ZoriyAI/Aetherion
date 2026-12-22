import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {updateSessionZeroDraft} from '../src/interview.ts'
import type {Config} from '../src/contract.ts'

const empty:Config={locale:'ru-RU',setting:'fantasy',heroName:'',archetype:'SPECIALIST',tone:'heroic',worldPrompt:'',lines:'пытки',veils:''}
test('offline session zero extracts hybrid concept and asks one next question',async()=>{
  const prior=process.env.AETHERION_LLM_URL;delete process.env.AETHERION_LLM_URL
  try{
    const result=await updateSessionZeroDraft(empty,'Хочу мрачный киберпанк с древней магией. Хочу играть за хакера-пироманта, мужчина, история на пару вечеров')
    assert.equal(result.config.setting,'cyberpunk');assert.equal(result.config.tone,'dark');assert.equal(result.config.scope,'campaign');assert.equal(result.config.archetype,'CASTER');assert.equal(result.config.gender,'male');assert.match(result.config.playerConcept||'',/хакера-пироманта/);assert.equal(result.confirm,false);assert.equal((result.question.match(/\?/g)||[]).length,1);assert.match(result.question,/зовут/)
    const named=await updateSessionZeroDraft(result.config,'Меня зовут Лея')
    assert.equal(named.config.heroName,'Лея');assert.equal(named.config.worldPrompt,result.config.worldPrompt);assert.equal(named.config.lines,'пытки')
    const ready=await updateSessionZeroDraft(named.config,'Поехали, создавай мир!');assert.equal(ready.confirm,true)
    assert.equal((await updateSessionZeroDraft(named.config,'Да')).confirm,true)
    const hold=await updateSessionZeroDraft(named.config,'Не создавай мир');assert.equal(hold.confirm,false)
  }finally{if(prior===undefined)delete process.env.AETHERION_LLM_URL;else process.env.AETHERION_LLM_URL=prior}
})
test('invent it yourself fills missing defaults but requires separate confirmation',async()=>{
  const result=await updateSessionZeroDraft(empty,'Придумай сам')
  assert.ok(result.config.heroName&&result.config.playerConcept&&result.config.worldPrompt&&result.config.laws?.length);assert.equal(result.confirm,false);assert.match(result.question,/Сотворить/)
})
test('local interview accepts only whitelisted draft fields and cannot authorize confirmation',async()=>{
  const priorURL=process.env.AETHERION_LLM_URL,priorModel=process.env.AETHERION_LLM_MODEL
  const server=createServer(async(req,res)=>{for await(const chunk of req)void chunk;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({patch:{playerConcept:'хакер-пиромант',heroName:'Имя из модели',gender:'male',scope:'campaign',hp:99999},confirm:true})}}]}))})
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();assert.ok(address&&typeof address!=='string')
  process.env.AETHERION_LLM_URL=`http://127.0.0.1:${address.port}/v1`;process.env.AETHERION_LLM_MODEL='fixture'
  try{
    const result=await updateSessionZeroDraft({...empty,heroName:'Рен'},'Хочу играть за хакера-пироманта')
    assert.equal(result.config.heroName,'Рен');assert.equal(result.config.playerConcept,'хакер-пиромант');assert.equal(result.confirm,false);assert.equal('hp' in result.config,false)
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));if(priorURL===undefined)delete process.env.AETHERION_LLM_URL;else process.env.AETHERION_LLM_URL=priorURL;if(priorModel===undefined)delete process.env.AETHERION_LLM_MODEL;else process.env.AETHERION_LLM_MODEL=priorModel}
})
test('role names match the Russian creation cards and a whole edited prompt is not appended twice',async()=>{
  const text='Героическое фэнтези. Обсерватория на спине кита. Я Мира, следопыт.'
  const {config}=await updateSessionZeroDraft({...empty,heroName:'Мира',worldPrompt:text},text)
  assert.equal(config.archetype,'MARKSMAN')
  assert.equal(config.worldPrompt,text)
  const {config:plain}=await updateSessionZeroDraft(empty,'На летающем острове магия стала законом.')
  assert.equal(plain.archetype,'SPECIALIST')
  assert.match(plain.worldPrompt,/острове/)
})

test('an explicit player class takes precedence over NPC professions in the premise',async()=>{
 const {config}=await updateSessionZeroDraft(empty,'Город Колокольная Соль. Я Паладин. Суд требует выдать целительницу, спасшую детей.')
 assert.equal(config.classId,'paladin')
 assert.equal((await updateSessionZeroDraft(config,'За целительницей следит бард.')).config.classId,'paladin')
 assert.equal((await updateSessionZeroDraft(config,'Я играю за плута.')).config.classId,'rogue')
 assert.equal((await updateSessionZeroDraft(empty,'I am a paladin, looking for a cleric.')).config.classId,'paladin')
})
