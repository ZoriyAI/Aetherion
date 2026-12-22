import test from 'node:test';
import assert from 'node:assert/strict';
import {pickSpokenClass,analyzeSpokenClass} from '../web/spoken-class.js';
import {buildWorldRoster} from '../src/world-roster.ts';
import {CLASS_CATALOG} from '../src/classes.ts';
import type {Config} from '../src/contract.ts';

const roster=(locale:Config['locale'])=>buildWorldRoster({locale,worldPrompt:locale==='ru-RU'?'Инженерная станция без магии и без космоса':'Engineering station without magic and without space',setting:'fantasy',heroName:'Лира',archetype:'CASTER',tone:'mystery',lines:'',veils:''},'spoken-class-proof').classes;
const worldRu=roster('ru-RU'),worldEn=roster('en-US');
// Same id/name projection as table-store.ts ROOM_SYNC; no replacement game or roster logic.
const phone=worldRu.map(card=>({id:card.canonicalId.split(':')[1]!,name:card.diegeticName}));
const selectedId=(text:string,classes=phone)=>pickSpokenClass(text,classes)?.id;

test('architect 03d voice testset RU/EN negation and positive alternative choose wizard with real diegetic roster',()=>{
 const cases=[
  'Не хочу быть колдуном, хочу играть волшебницей',
  "I don't want to be a warlock, I want to play a wizard",
  'Не хочу быть колдуном но хочу играть волшебницей',
  'Я не хочу быть колдуном, чародеем и бардом, хочу быть волшебницей',
  'I do not want a warlock, sorcerer or bard; I want a wizard',
 ];
 for(const text of cases.filter(text=>!text.includes(' or ')))assert.equal(selectedId(text),'wizard',text);
 // Even an alternative inside a negative list is kept conservative when syntax is unclear.
 assert.equal(selectedId(cases.at(-1)!),undefined);
 for(const classes of [worldRu,worldEn]){
  for(const text of cases.slice(0,2))assert.strictEqual(pickSpokenClass(text,classes),classes.find(card=>card.canonicalId==='class:wizard'));
 }
});

const forms:Record<string,string[]>={
 barbarian:['варвар','варваром','варварка','варваркой'],bard:['бард','бардом','бардесса','бардессой'],
 cleric:['жрец','жрецом','жрица','жрицей','клириком'],druid:['друид','друидом','друидка','друидкой'],
 fighter:['воин','воином','воитель','воителем','воительница','воительницей'],monk:['монах','монахом','монахиня','монахиней'],
 paladin:['паладин','паладином','паладинка','паладинкой'],ranger:['следопыт','следопытом','следопытка','следопыткой','рейнджером'],
 rogue:['плут','плутом','плутовка','плутовкой','вором','воровкой','разбойницей'],sorcerer:['чародей','чародеем','чародейка','чародейкой'],
 warlock:['колдун','колдуном','колдунья','колдуньей','чернокнижником','чернокнижницей'],
 wizard:['волшебник','волшебником','волшебница','волшебницей'],
};
for(const [id,variants] of Object.entries(forms))test(`PHB spoken identity ${id}: Russian gender/case, English and canonical id`,()=>{
 for(const word of variants){assert.equal(selectedId(`Хочу играть ${word}`),id,word);assert.equal(selectedId(word),id,word);}
 for(const word of [id,`class:${id}`])assert.equal(selectedId(`I want to play ${word}`),id,word);
 assert.equal(pickSpokenClass(`Выбираю ${CLASS_CATALOG.find(card=>card.id===id)!.name.ru}`,CLASS_CATALOG)?.id,id);
});

test('real world class labels in both locales and phone projection retain exact offered object identity',()=>{
 for(const classes of [worldRu,worldEn])for(const card of classes){
  for(const name of [card.diegeticName,card.diegeticName.split(' · ')[0]!]){
   assert.strictEqual(pickSpokenClass(name,classes),card,name);
   assert.strictEqual(pickSpokenClass(`Выбираю ${name}`,classes),card,name);
  }
 }
 for(const card of phone)assert.strictEqual(pickSpokenClass(`I choose ${card.name}`,phone),card);
});

test('negative-only, coordinated negative lists, repeated/conflicting choices and alternatives never choose',()=>{
 const cases=[
  'Не хочу быть колдуном','Не волшебник','Не хочу быть колдуном, волшебником',
  'Не хочу быть колдуном, бардом, ни волшебником','Не хочу быть колдуном. Волшебник',
  'Колдуном быть не хочу','Не выбираю волшебницу','Ни колдуном ни волшебником',
  "I don't want a warlock, wizard",'Neither warlock nor wizard','No warlock, wizard',
  'Without a warlock and a wizard','I want a wizard or a warlock','волшебник или колдун',
  'Хочу быть волшебником и колдуном','wizard / warlock','Выбираю волшебника, не выбираю волшебника',
  'I choose wizard, but I do not choose wizard','Не только волшебник, но и бард',
  'Может волшебник','Если я выберу волшебника','Should I choose wizard?',
 ];
 for(const text of cases){assert.equal(selectedId(text),undefined,text);assert.equal(analyzeSpokenClass(text,phone).status,'clarify',text);}
 assert.equal(selectedId('Не хочу колдуна, но выбираю барда'),'bard');
 assert.equal(selectedId('I will play wizard; I do not want warlock'),'wizard');
});

test('quoted, reported, hypothetical and descriptive speech cannot become another holder class choice',()=>{
 for(const text of [
  'Он сказал: хочу играть волшебником','Она сказала выбираю колдуна, хочу волшебника',
  'Повтори: выбираю волшебника','«Не хочу колдуна», хочу волшебницу',
  'Он говорит «выбираю волшебника»','He said I want to play a wizard',
  'Repeat "I choose wizard"',"She told me 'choose warlock', I want wizard",
  'Расскажи про волшебника','Покажи способности волшебника','У нас есть волшебник',
  'Меня зовут Бард','My name is Wizard','My friend plays wizard','Я вижу волшебника',
  'Он будет играть волшебником','Она хочет играть волшебницей','He wants me to play wizard',
  'Мастер предложил играть волшебником','Мой друг будет играть волшебником',
  'My friend will play wizard','Tom will play wizard','Торин будет играть волшебником',
 ]){assert.equal(selectedId(text),undefined,text);assert.equal(analyzeSpokenClass(text,phone).status,'clarify',text);}
});

test('whole-token aliases avoid substring collisions and distinguish no mention from clarification',()=>{
 for(const text of ['бардак','варварство','друидический','монастырь','волшебнический','bombardment','warlocked','wizardry','fighterjet','Я Анна, героя зовут Лира','Не трачу ячейку','Я передумала, не атакую','']){
  assert.equal(selectedId(text),undefined,text);assert.deepEqual(analyzeSpokenClass(text,phone),{status:'none'},text);
 }
 assert.equal(selectedId('Я волшебник'),'wizard');
 assert.equal(selectedId('I am a wizard'),'wizard');
 assert.equal(selectedId('МОЙ КЛАСС ВОЛШЕБНИК'),'wizard');
 assert.equal(selectedId('Выбираю волшебника. Выбираю волшебника'),'wizard');
});

test('late cancellation without another class never revives the earlier positive choice',()=>{
 for(const text of ['Выбираю волшебника, нет, передумала','Я буду колдуном, отмена','I choose wizard, cancel','I choose warlock, I changed my mind']){
  assert.equal(pickSpokenClass(text,phone),undefined,text);
  assert.deepEqual(analyzeSpokenClass(text,phone),{status:'clarify',reason:'withdrawn'},text);
 }
});

test('offered roster is authoritative: absent or colliding identities clarify without mutating classes',()=>{
 const missing=phone.filter(card=>card.id!=='wizard'),before=structuredClone(phone);
 assert.equal(pickSpokenClass('I choose wizard',missing),undefined);
 assert.equal(pickSpokenClass('I choose warlock and wizard',missing),undefined);
 assert.equal(pickSpokenClass('I choose wizard',[]),undefined);
 const collision=[{id:'wizard',name:'Общий путь'},{id:'warlock',name:'Общий путь'}];
 assert.deepEqual(analyzeSpokenClass('Выбираю Общий путь',collision),{status:'clarify',reason:'alias_collision'});
 assert.equal(pickSpokenClass('wizard',[phone.find(card=>card.id==='wizard')!,phone.find(card=>card.id==='wizard')!]),undefined);
 assert.deepEqual(phone,before);
 const result=analyzeSpokenClass('Выбираю волшебницу',phone);
 assert.equal(result.status,'selected');if(result.status==='selected')assert.strictEqual(result.class,phone.find(card=>card.id==='wizard'));
});
