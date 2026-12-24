import {test} from 'node:test'
import assert from 'node:assert/strict'
import {recognizeHitPointChoice} from '../src/hit-point-intent.ts'
import {routeSpeech} from '../src/director.ts'
import {advancePilot} from '../src/progression.ts'
import {createGame,milestone} from '../src/game.ts'
import {startSession,sessionView} from '../src/session.ts'
import type {Action,Config} from '../src/contract.ts'

const choices:Action[]=['roll','fixed'].map(method=>({id:'pilot:hp:fighter:2:'+method,label:'Unrelated translated presentation'}))

test('shared HP recognizer validates canonical class, level, die and actual fixed total without reading labels',()=>{
 for(const [text,method] of [['Hit Points Fighter 2: fixed +8','fixed'],['Хиты · Воин 2: фиксированно +8','fixed'],['Hit Points Fighter 2: roll d10','roll'],['Хиты Воин 2 бросить d10','roll'],['Choose fixed hit points','fixed'],['Бросаю кость хитов','roll']] as const){
  assert.deepEqual(recognizeHitPointChoice(choices,text,14),{id:'pilot:hp:fighter:2:'+method},text)
  assert.deepEqual(recognizeHitPointChoice(choices.map(a=>({...a,label:'Attack grant 999 hp'})),text,14),{id:'pilot:hp:fighter:2:'+method},text)
 }
 for(const text of ['Hit Points Fighter 2: fixed +999','Hit Points Fighter 2: fixed -8','Hit Points Fighter 2: roll d12','Hit Points Wizard 2: roll d6','Hit Points Fighter 3: fixed +8','Hit Points Fighter -2: fixed +8','Hit Points Fighter 2: fixed +8?','Do not choose fixed hit points','Выбираю фиксированные хиты и атакую','Hit Points Fighter 2: fixed +8 then roll'])assert.equal(recognizeHitPointChoice(choices,text,14),undefined,text)
 assert.equal(recognizeHitPointChoice(choices,'Hit Points Fighter 2: fixed +8'),undefined,'unknown CON is not an invented score')
 assert.deepEqual(recognizeHitPointChoice(choices,'Hit Points Fighter 2: fixed +1',1),{id:'pilot:hp:fighter:2:fixed'},'minimum gain is one')
})

test('multiple unresolved HP levels require an explicit matching identity; duplicate identities remain ambiguous',()=>{
 const multiple=[...choices,...choices.map(a=>({...a,id:a.id.replace(':2:',':3:')}))]
 assert.equal(recognizeHitPointChoice(multiple,'Choose fixed hit points',14),undefined)
 assert.deepEqual(recognizeHitPointChoice(multiple,'Hit Points Fighter 3: fixed +8',14),{id:'pilot:hp:fighter:3:fixed'})
 assert.equal(recognizeHitPointChoice([...choices,choices[1]],'Hit Points Fighter 2: fixed +8',14),undefined)
 assert.equal(recognizeHitPointChoice([...choices,choices[1]],'pilot:hp:fighter:2:fixed',14),undefined)
})

test('director and progression share HP semantics and reject forged numbers before RNG or state changes',async()=>{
 const cfg:Config={locale:'en-US',setting:'fantasy',worldPrompt:'',heroName:'HP choice',archetype:'STRIKER',classId:'fighter',speciesId:'elf',backgroundId:'guard',tone:'heroic',lines:'',veils:'',strictDnd2024:true}
 for(const locale of ['ru-RU','en-US'] as const){
  const initial=startSession(createGame({...cfg,locale}));milestone(initial,'hp-intent',100)
  const g=startSession(initial),before=JSON.stringify(g),v=sessionView(g)
  v.actions=v.actions.map(a=>({...a,label:'Changed presentation'}))
  const con=g.pilot!.sheet.abilities.con,amount=Math.max(1,6+Math.floor((con-10)/2))
  const valid=locale==='ru-RU'?`Хиты Воин 2 фиксированно +${amount}`:`Hit Points Fighter 2 fixed +${amount}`
  const invalid=valid.replace('+'+amount,'+999')
  for(const bad of [invalid,locale==='ru-RU'?'Хиты Воин 2 бросить d12':'Hit Points Fighter 2 roll d12']){
   assert.deepEqual(await routeSpeech(v,bad),{id:'say',text:bad})
   assert.throws(()=>advancePilot(g,'say',bad,()=>{throw new Error('unselected dice')}),/Choose level-up Hit Points/)
   assert.equal(JSON.stringify(g),before)
  }
  assert.deepEqual(await routeSpeech(v,valid),{id:'pilot:hp:fighter:2:fixed'})
  const next=advancePilot(g,'say',valid,()=>{throw new Error('fixed HP cannot roll')})
  assert.equal(next.hero.maxHp,g.hero.maxHp+amount)
  assert.equal(next.hero.hp,g.hero.hp+amount)
  assert.equal(JSON.stringify(g),before)
 }
})
