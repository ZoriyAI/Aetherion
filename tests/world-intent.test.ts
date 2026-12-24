import test from 'node:test'
import assert from 'node:assert/strict'
import {buildWorldRoster} from '../src/world-roster.ts'
import {resolveWorldCommand,resolveWorldSelection} from '../src/world-intent.ts'
import type {Action,Config} from '../src/contract.ts'
const config:Config={locale:'ru-RU',setting:'cyberpunk',heroName:'Test',archetype:'CASTER',tone:'mystery',worldPrompt:'Станция без космоса и без магии',lines:'',veils:''}
const roster=buildWorldRoster(config,'intent')
const available:Action[]=[{id:'class:spell:wizard:fireball',label:'Тепловой выброс'},{id:'class:spell:wizard:ray-of-frost',label:'Охлаждающий луч'},{id:'attack',label:'Атака',weaponId:'quarterstaff'},{id:'potion',label:'Доза'},{id:'class:fighter:second-wind',label:'Второе дыхание'}]
const resolve=(input:string)=>resolveWorldCommand(input,roster,available)
test('authorize canonical RU/EN commands by exact current available action',()=>{
 assert.deepEqual(resolve('Кастую огненный шар'),{id:'class:spell:wizard:fireball'})
 assert.deepEqual(resolve('Cast fireball'),{id:'class:spell:wizard:fireball'})
 assert.deepEqual(resolve('Применяю луч холода'),{id:'class:spell:wizard:ray-of-frost'})
 assert.deepEqual(resolve('Активирую второе дыхание'),{id:'class:fighter:second-wind'})
 assert.deepEqual(resolve('Выпиваю эликсиром'),{id:'potion'})
 assert.deepEqual(resolve('Бью посохом'),{id:'attack'})
 const e=roster.lexicon.find(e=>e.canonicalId==='spell:fireball')!
 assert.deepEqual(resolve(`Применяю ${e.diegeticName}`),{id:'class:spell:wizard:fireball'})
})
test('negations never issue actions and positive correction is handled separately',()=>{
 assert.deepEqual(resolve('Не атакую'),{error:'clarification'})
 assert.deepEqual(resolve('Не кастую огненный шар'),{error:'clarification'})
 assert.deepEqual(resolve('Do not cast fireball'),{error:'clarification'})
 assert.equal(resolve('Не атакую, а исследую'),undefined)
 assert.deepEqual(resolve('Не кастую огненный шар, а кастую луч холода'),{id:'class:spell:wizard:ray-of-frost'})
 assert.equal(resolve('Применяю не огненный шар'),undefined)
})
test('mentions, quoted NPC speech, questions and substrings are not commands',()=>{
 for(const text of ['Что такое огненный шар?','Огненный шар','Мне нравится огненный шар','Я рассказываю, что кастую огненный шар','НПС говорит: "Кастую огненный шар"','NPC says: "Cast fireball"','Использую fireballish','Как использовать огненный шар?'])assert.equal(resolve(text),undefined,text)
})
test('unavailable and unknown explicit casts never reach improvisation',()=>{
 assert.deepEqual(resolve('Кастую Малую иллюзию'),{error:'unavailable_spell'})
 assert.deepEqual(resolve('Cast minor illusion'),{error:'unavailable_spell'})
 assert.deepEqual(resolve('Кастую вымышленный луч'),{error:'unavailable_spell'})
 assert.deepEqual(resolveWorldCommand('Применяю огненный шар',roster,[]),{error:'unavailable_spell'})
})
test('conflicting identities and multiple available class/charge choices require clarification',()=>{
 assert.deepEqual(resolve('Кастую fireball и ray of frost'),{error:'clarification'})
 assert.deepEqual(resolveWorldCommand('Cast fireball',roster,[...available,{id:'class:spell:sorcerer:fireball',label:'Другой источник'}]),{error:'clarification'})
 const e=roster.lexicon.find(e=>e.canonicalId==='item:pilot-staff')!
 assert.deepEqual(resolveWorldCommand(`Применяю ${e.diegeticName}`,roster,[{id:'pilot:cast:pilot-staff:1',label:'1'},{id:'pilot:cast:pilot-staff:2',label:'2'}]),{error:'clarification'})
})
test('canonical and world-card explicit personal selections are bilingual',()=>{
 assert.deepEqual(resolveWorldSelection('Я выбираю Барда',roster),{classId:'bard'})
 assert.deepEqual(resolveWorldSelection('I choose wizard and human',roster),{classId:'wizard',speciesId:'human'})
 assert.deepEqual(resolveWorldSelection('Мой класс — Волшебник',roster),{classId:'wizard'})
 const c=roster.classes.find(c=>c.canonicalId==='class:monk')!,s=roster.species.find(c=>c.canonicalId==='species:goliath')!,b=roster.backgrounds.find(c=>c.canonicalId==='background:guard')!
 assert.deepEqual(resolveWorldSelection(`Выбираю ${c.diegeticName} и ${s.diegeticName} и ${b.diegeticName}`,roster),{classId:'monk',speciesId:'goliath',backgroundId:'guard'})
})
test('selection conflicts, negations and NPC narration never change the character',()=>{
 for(const text of ['НПС выбирает Волшебника','NPC says: "I choose wizard"','Волшебник рассказал историю','Я думаю о Барде','Я выбираю Барда или Волшебника','Не выбираю Барда'])assert.deepEqual(resolveWorldSelection(text,roster),{},text)
 assert.deepEqual(resolveWorldSelection('Не выбираю Барда, а выбираю Волшебника',roster),{classId:'wizard'})
})
test('specific names own their spans while separate conflicting names remain ambiguous',()=>{
 const actions=[{id:'class:spell:cleric:shield-of-faith',label:'faith'},{id:'class:spell:wizard:shield',label:'shield'}]
 assert.deepEqual(resolveWorldCommand('Use shield of faith',roster,actions),{id:'class:spell:cleric:shield-of-faith'})
 assert.deepEqual(resolveWorldCommand('Use shield and shield of faith',roster,actions),{error:'clarification'})
})
test('full world weapon names preserve attacks and honor current availability',()=>{
 for(const id of ['item:quarterstaff','item:starterWeapon','item:greatsword']){
  const item=roster.lexicon.find(e=>e.canonicalId===id)!
  assert.deepEqual(resolveWorldCommand(`Атакую ${item.diegeticName}`,roster,[{id:'attack',label:'Атака',weaponId:id.slice(5) as Action['weaponId']}]),{id:'attack'})
  assert.deepEqual(resolveWorldCommand(`Атакую ${item.diegeticName}`,roster,[]),{error:'clarification'})
 }
})
test('class correction after negation chooses only the explicit positive alternative',()=>{
 assert.deepEqual(resolveWorldSelection('Выбираю не Варвара, а Паладина',roster),{classId:'paladin'})
 assert.deepEqual(resolveWorldSelection('Мой класс — не Бард, а Волшебник',roster),{classId:'wizard'})
 assert.deepEqual(resolveWorldSelection('Я выбираю не Барда',roster),{})
 assert.deepEqual(resolveWorldSelection('Не выбираю Барда',roster),{})
})
test('available canonical out-of-combat cast is admitted without granting unavailable illusions',()=>{
 assert.deepEqual(resolveWorldCommand('Кастую Малую иллюзию',roster,[{id:'cast:minor-illusion',label:'Малая иллюзия'}]),{id:'cast:minor-illusion'})
 assert.deepEqual(resolveWorldCommand('Кастую Малую иллюзию',roster,[]),{error:'unavailable_spell'})
})
