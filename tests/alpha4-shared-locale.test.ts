import test from 'node:test';
import assert from 'node:assert/strict';
import {TABLE_TEXT_CATALOG,TABLE_TEXT_KEYS,tableText} from '../web/shared-locale.js';

const locales=['ru-RU','en-US'] as const;
const counts=[0,1,2,4,5,11,21];
const allCounts=[...counts,14,22,25,101,111,1.5];
const sampleArgs=(Count:number)=>({Count,Event:'Всё спокойно',Day:8,Span:8,Height:20,Run:10,Hours:1,Minutes:30,Elapsed:90,Hp:10,Running:16,Standing:8,Dice:3,Total:4,PlayerName:'Анна',HeroName:'Лира',DiegeticClass:'Шлюзовый лазутчик',TriggerActor:'Дозорный',SeatIndex:2,Value:15,Current:9,Max:12,Round:3,Level:5,Action:'Атака',Status:'Доступно',Feet:30,Radius:20,Range:150,Targets:'Лира · Страж',Time:'18:30',ClassName:'Резонансный бард',LocationName:'Плотина',StatusText:'Готов',Gravity:1,Progress:5,Ability:'Сила',Opponent:'Страж',X:20,Y:5,Z:0,Bonus:2,Damage:14,ReducedDamage:14,TargetName:'Страж',FocusCost:1,Name:'Торн',Die:'1d10',Gain:6,Min:1,From:4,To:5});
const patterns=(entry:string|{forms:Record<string,string>})=>typeof entry==='string'?[entry]:Object.values(entry.forms);
const names=(entry:string|{forms:Record<string,string>})=>[...new Set(patterns(entry).flatMap(pattern=>[...pattern.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map(match=>match[1])))].sort();

test('all static keys exist in both cultures, use matching named parameters and render at every requested count',()=>{
 assert.ok(TABLE_TEXT_KEYS.length>=100);
 assert.equal(new Set(TABLE_TEXT_KEYS).size,TABLE_TEXT_KEYS.length);
 assert.deepEqual(Object.keys(TABLE_TEXT_CATALOG['ru-RU']),[...TABLE_TEXT_KEYS]);
 assert.deepEqual(Object.keys(TABLE_TEXT_CATALOG['en-US']),[...TABLE_TEXT_KEYS]);
 for(const key of TABLE_TEXT_KEYS){
  assert.deepEqual(names(TABLE_TEXT_CATALOG['ru-RU'][key]),names(TABLE_TEXT_CATALOG['en-US'][key]),key);
  for(const locale of locales){
   for(const Count of allCounts){
    const actual=tableText(locale,key,sampleArgs(Count));
    assert.equal(typeof actual,'string',`${locale}/${key}/${Count}`);
    assert.ok(actual.trim().length>0,`${locale}/${key}/${Count}`);
    assert.doesNotMatch(actual,/\{[A-Za-z][A-Za-z0-9]*\}/,`${locale}/${key}/${Count}`);
   }
  }
 }
});

test('SpellSlotsRemaining has independently specified Russian and English forms at 0/1/2/4/5/11/21',()=>{
 const ru=['0 ячеек','1 ячейка','2 ячейки','4 ячейки','5 ячеек','11 ячеек','21 ячейка'];
 const en=['0 slots','1 slot','2 slots','4 slots','5 slots','11 slots','21 slots'];
 assert.deepEqual(counts.map(Count=>tableText('ru-RU','SpellSlotsRemaining',{Count})),ru);
 assert.deepEqual(counts.map(Count=>tableText('en-US','SpellSlotsRemaining',{Count})),en);
});

test('all plural counters select correct forms at 1/2/5/11/21 without English Russian plural rules leakage',()=>{
 const expected:Record<string,{ru:string[];en:string[]}>={
  PartyPlayerCount:{ru:['1 игрок','2 игрока','5 игроков','11 игроков','21 игрок'],en:['1 player','2 players','5 players','11 players','21 players']},
  PartySeatCount:{ru:['1 игрок из 4','2 игрока из 4','5 игроков из 4','11 игроков из 4','21 игрок из 4'],en:['1 player out of 4','2 players out of 4','5 players out of 4','11 players out of 4','21 players out of 4']},
  PlayersCount:{ru:['1 игрок','2 игрока','5 игроков','11 игроков','21 игрок'],en:['1 player','2 players','5 players','11 players','21 players']},
  PrivateNotesCount:{ru:['1 личное сообщение','2 личных сообщения','5 личных сообщений','11 личных сообщений','21 личное сообщение'],en:['1 private note','2 private notes','5 private notes','11 private notes','21 private notes']},
  SecondsCount:{ru:['1 секунда','2 секунды','5 секунд','11 секунд','21 секунда'],en:['1 second','2 seconds','5 seconds','11 seconds','21 seconds']},
  OptionsCount:{ru:['1 вариант','2 варианта','5 вариантов','11 вариантов','21 вариант'],en:['1 option','2 options','5 options','11 options','21 options']},
  ReadyCount:{ru:['1 герой готов из 4','2 героя готовы из 4','5 героев готовы из 4','11 героев готовы из 4','21 герой готов из 4'],en:['1 hero ready out of 4','2 heroes ready out of 4','5 heroes ready out of 4','11 heroes ready out of 4','21 heroes ready out of 4']},
  MovementAvailable:{ru:['Можно пройти ещё 1 фут.','Можно пройти ещё 2 фута.','Можно пройти ещё 5 футов.','Можно пройти ещё 11 футов.','Можно пройти ещё 21 фут.'],en:['You can move 1 more foot.','You can move 2 more feet.','You can move 5 more feet.','You can move 11 more feet.','You can move 21 more feet.']},
 };
 const pluralKeys=TABLE_TEXT_KEYS.filter(key=>typeof TABLE_TEXT_CATALOG['ru-RU'][key]!=='string');
 assert.deepEqual(new Set(pluralKeys),new Set(['SpellSlotsRemaining',...Object.keys(expected)]));
 for(const [key,forms] of Object.entries(expected)){
  assert.deepEqual([1,2,5,11,21].map(Count=>tableText('ru-RU',key,{Count,Total:4})),forms.ru,key);
  assert.deepEqual([1,2,5,11,21].map(Count=>tableText('en-US',key,{Count,Total:4})),forms.en,key);
 }
});

test('guide and live screen labels format named fields while leaving diegetic data unchanged',()=>{
 const args={PlayerName:'Анна',HeroName:'Лира',DiegeticClass:'Резонансный бард'};
 assert.equal(tableText('ru-RU','TurnBanner',args),'Ход: Анна · Лира (Резонансный бард)');
 assert.equal(tableText('en-US','TurnBanner',args),'Turn: Анна · Лира (Резонансный бард)');
 assert.equal(tableText('ru-RU','TurnSeat',{SeatIndex:2,HeroName:'Лира'}),'Ход → Место 2 · Лира');
 assert.equal(tableText('en-US','SpeakingSeat',{SeatIndex:2,HeroName:'Lira'}),'Speaking → Seat 2 · Lira');
 assert.equal(tableText('ru-RU','TurnSpoken',{HeroName:'Лира'}),'Сейчас ходит Лира.');
 assert.equal(tableText('ru-RU','RemainingMovement',{Count:30}),'30 фт');
 assert.equal(tableText('en-US','ArmorClassShort',{Value:15}),'AC 15');
 assert.equal(tableText('ru-RU','HitPointsShort',{Current:9,Max:12}),'ХП 9/12');
 assert.equal(tableText('en-US','PttHoldPrompt',{SeatIndex:4}),'Hold to speak · Seat 4');
 assert.equal(tableText('ru-RU','PrivateCurtainHandover',{PlayerName:'Анна'}),'Передайте телефон. Игрок — Анна');
 assert.equal(tableText('en-US','ReactionWindowTitle',{TriggerActor:'Warden'}),'Reaction window: Warden');
});

test('every required named argument fails explicitly when missing, with no prototype inheritance fallback',()=>{
 for(const key of TABLE_TEXT_KEYS){
  for(const locale of locales){
   for(const name of names(TABLE_TEXT_CATALOG[locale][key])){
    const args:Record<string,string|number>={...sampleArgs(2)};
    delete args[name];assert.throws(()=>tableText(locale,key,args),TypeError,`${locale}/${key}/${name}`);
   }
  }
 }
 assert.throws(()=>tableText('ru-RU','SeatNumber',Object.create({SeatIndex:2})),/SeatIndex/);
});

test('unsupported keys/cultures and malformed counts/arguments are explicit errors',()=>{
 for(const key of ['UnknownKey','__proto__','toString'])assert.throws(()=>tableText('ru-RU',key),RangeError);
 assert.throws(()=>tableText('fr-FR','EndTurn'),RangeError);
 for(const Count of ['2',NaN,Infinity,-1,null])assert.throws(()=>tableText('ru-RU','SpellSlotsRemaining',{Count}),TypeError);
 for(const Value of [null,undefined,{},NaN,Infinity])assert.throws(()=>tableText('en-US','ArmorClassShort',{Value}),TypeError);
 // @ts-expect-error Runtime must reject null argument bags.
 assert.throws(()=>tableText('ru-RU','EndTurn',null),TypeError);
 assert.throws(()=>tableText('ru-RU','EndTurn',[]),TypeError);
});

test('catalog is immutable, and dynamic argument text is never recursively formatted',()=>{
 assert.ok(Object.isFrozen(TABLE_TEXT_KEYS));assert.ok(Object.isFrozen(TABLE_TEXT_CATALOG));
 for(const locale of locales){
  assert.ok(Object.isFrozen(TABLE_TEXT_CATALOG[locale]));
  const plural=TABLE_TEXT_CATALOG[locale].SpellSlotsRemaining;
  assert.ok(Object.isFrozen(plural));assert.ok(Object.isFrozen(plural.forms));
 }
 assert.equal(tableText('ru-RU','Close'),'Закрыть');assert.equal(tableText('en-US','Close'),'Close');
 assert.equal(tableText('ru-RU','PrivateCurtainTitle',{HeroName:'<Имя> {Count}'}),'Личное сообщение · <Имя> {Count}');
});


test('Deflect decision keys preserve exact resources and readable RU/EN terminology',()=>{
 assert.equal(tableText('ru-RU','DeflectAttacksReaction',{Damage:14}),'Отражение атак · 14 урона · реакция, без Фокуса');
 assert.equal(tableText('en-US','DeflectRedirectTarget',{TargetName:'Gate guard',FocusCost:1}),'Redirect: Gate guard · 1 Focus');
 assert.equal(tableText('ru-RU','DeflectKeepFocus'),'Сохранить Фокус');
 for(const locale of locales)for(const key of ['DeflectAttacksReaction','DeflectAttacksReduction','DeflectRedirectTarget','DeflectKeepFocus','DeflectAttacksDecisionTitle','DeflectRedirectDecisionTitle'])assert.ok(TABLE_TEXT_KEYS.includes(key));
});
