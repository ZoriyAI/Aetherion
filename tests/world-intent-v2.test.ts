import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveWorldCommand} from '../src/world-intent.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import type {Action,Config} from '../src/contract.ts'
import type {WorldRoster} from '../src/world-contract.ts'
import type {DiegeticEntry} from '../engine/diegetic_world_metamorphosis_v15.ts'

const config:Config={locale:'ru-RU',setting:'fantasy',heroName:'Resolver',archetype:'CASTER',tone:'mystery',worldPrompt:'',lines:'',veils:''}
const base=buildWorldRoster(config,'world-intent-v2')
const world=(lexicon:DiegeticEntry[]):WorldRoster=>({...base,lexicon})
const entry=(canonicalId:string,diegeticName:string,aliases:string[]=[],physicalForm?:DiegeticEntry['physicalForm']):DiegeticEntry=>({canonicalId,diegeticName,description:'',aliases,physicalForm})
const actions:Action[]=[{id:'cast:nova',spellId:'nova',label:'Spell'},{id:'potion',label:'Dose'},{id:'attack',label:'Weapon',weaponId:'quarterstaff'},{id:'class:fighter:second-wind',label:'Feature'}]

test('positive RU/EN verbs constrain identical world names before name resolution',()=>{
 for(const name of ['Серебряный узел','Amber lattice'])for(const reversed of [false,true]){
  const entries=[entry('spell:nova',name),entry('item:potion',name,[],'consumable_external'),entry('item:quarterstaff',name),entry('feat:second-wind',name)]
  const roster=world(reversed?entries.toReversed():entries)
  for(const verb of ['Cast','casting','Кастую','Колдую','Сотворяю','Накладываю','Хочу кастовать'])assert.deepEqual(resolveWorldCommand(`${verb} ${name}`,roster,actions),{id:'cast:nova'},verb)
  for(const verb of ['Drink','quaff','sip','drinking','Выпиваю','Выпей','Пью','Пей','Хочу выпить'])assert.deepEqual(resolveWorldCommand(`${verb} ${name}`,roster,actions),{id:'potion'},verb)
  for(const verb of ['Attack','strike','hit','shoot','Бью','Ударяю','Атакую','Стреляю','Хочу атаковать'])assert.deepEqual(resolveWorldCommand(`${verb} ${name}`,roster,actions),{id:'attack'},verb)
  for(const verb of ['Use','Apply','Activate','Использую','Применяю','Активирую'])assert.deepEqual(resolveWorldCommand(`${verb} ${name}`,roster,actions),{error:'clarification'},verb)
 }
})

test('a longer incompatible name cannot spend a shorter embedded resource',()=>{
 for(const reversed of [false,true]){
  const entries=[entry('spell:nova','Красный узел',['red knot']),entry('item:potion','Красный узел восстановления',['red knot draught'],'consumable_external')]
  const roster=world(reversed?entries.toReversed():entries)
  for(const text of ['Cast red knot draught','Кастую Красный узел восстановления','Drink red knot','Выпиваю Красный узел'])assert.ok('error' in (resolveWorldCommand(text,roster,actions)??{}),text)
  assert.deepEqual(resolveWorldCommand('Use red knot draught',roster,actions),{id:'potion'})
  assert.deepEqual(resolveWorldCommand('Drink red knot draught',roster,actions),{id:'potion'})
  assert.deepEqual(resolveWorldCommand('Cast red knot',roster,actions),{id:'cast:nova'})
 }
})

test('wrong domains and observation commands never activate an available item or feature',()=>{
 const roster=world([entry('item:relic','Реликвия',['relic'],'worn_accessory'),entry('feat:second-wind','Breath',['дыхание'])])
 const available=[...actions,{id:'item:relic',label:'Relic'}]
 for(const text of ['Cast relic','Кастую Реликвия','Drink relic','Выпиваю дыхание','Attack relic','Атакую Breath'])assert.ok('error' in (resolveWorldCommand(text,roster,available)??{}),text)
 for(const verb of ['Inspect','Study','Investigate','Choose','Осматриваю','Изучаю','Исследую','Выбираю'])assert.equal(resolveWorldCommand(`${verb} relic`,roster,available),undefined,verb)
 assert.deepEqual(resolveWorldCommand('Activate relic',roster,available),{id:'item:relic'})
})

test('negation, narration and corrections preserve explicit action domains',()=>{
 const roster=world([entry('spell:nova','Узел',['knot']),entry('item:potion','Доза',['dose'],'consumable_external')])
 for(const text of ['Не кастую Узел','Не выпиваю Доза','Do not cast knot','Don’t drink dose','Never quaff dose','Я не кастую Узел','I do not cast knot'])assert.equal('id' in (resolveWorldCommand(text,roster,actions)??{}),false,text)
 for(const text of ['NPC says: "Cast knot"','НПС говорит: «Выпиваю Доза»','Could I cast knot?','Что значит выпиваю Доза?'])assert.equal(resolveWorldCommand(text,roster,actions),undefined,text)
 assert.deepEqual(resolveWorldCommand('Не кастую Узел, а выпиваю Доза',roster,actions),{id:'potion'})
 assert.deepEqual(resolveWorldCommand('Do not drink dose, but cast knot',roster,actions),{id:'cast:nova'})
 assert.equal(resolveWorldCommand('Drink not dose',roster,actions),undefined)
})

test('named targets do not become extra spell or item choices and input remains intact',()=>{
 const roster=world([entry('spell:nova','Связь на камне',['bond on stone']),entry('spell:ward','Доза',['dose']),entry('item:potion','Доза',['dose'],'consumable_external')])
 for(const text of ['Cast bond on stone at dose','Кастую Связь на камне на Доза']){
  const original=text
  assert.deepEqual(resolveWorldCommand(text,roster,actions),{id:'cast:nova'})
  assert.equal(text,original)
 }
 assert.deepEqual(resolveWorldCommand('Use bond on stone and dose',roster,actions),{error:'clarification'})
})

test('availability never silently selects a source, variant, charge count or missing object',()=>{
 const roster=world([entry('spell:nova','Узел',['knot']),entry('spell:ward','Барьер',['ward']),entry('item:relic','Реликвия',['relic']),entry('item:potion','Доза',['dose'],'consumable_external')])
 const variants=[{id:'cast:source-one',spellId:'nova',label:'One'},{id:'cast:source-two',spellId:'nova',label:'Two'}]
 assert.deepEqual(resolveWorldCommand('Cast knot',roster,variants),{error:'clarification'})
 assert.deepEqual(resolveWorldCommand('Cast knot',roster,[]),{error:'unavailable_spell'})
 assert.deepEqual(resolveWorldCommand('Cast unknown',roster,actions),{error:'unavailable_spell'})
 assert.deepEqual(resolveWorldCommand('Drink unknown',roster,actions),{error:'clarification'})
 assert.deepEqual(resolveWorldCommand('Cast knot and ward',roster,actions),{error:'clarification'})
 assert.deepEqual(resolveWorldCommand('Cast knot, drink unknown',roster,actions),{error:'clarification'})
 for(const text of ['Cast knot and drink dose','Кастую Узел и выпиваю Доза','Cast knot and I drink dose','Кастую Узел и я выпиваю Доза'])assert.deepEqual(resolveWorldCommand(text,roster,actions),{error:'clarification'},text)
 assert.deepEqual(resolveWorldCommand('Use relic',roster,[{id:'pilot:cast:relic:1',label:'One charge'},{id:'pilot:cast:relic:2',label:'Two charges'}]),{error:'clarification'})
 // A different mechanically possible identity is still ambiguous even if unavailable.
 const collision=world([...roster.lexicon,entry('spell:other','Узел',['knot'])])
 assert.deepEqual(resolveWorldCommand('Cast knot',collision,actions),{error:'clarification'})
})
