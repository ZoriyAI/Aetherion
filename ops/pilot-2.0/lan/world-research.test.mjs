import test from 'node:test';
import assert from 'node:assert/strict';
import {interpretPlan,research,fillResearchGaps,sourceKinds,sourceLabel} from './world-research.mjs';
import {groundWorld} from './world-setting.mjs';

const signal=new AbortController().signal;
const subject='Свет двух морей';
const book={ns:0,pageid:1,title:subject,extract:'«Свет двух морей» (англ. Light of Two Seas) — роман о рыбаках. Через век снят фильм.'};
const game={ns:0,pageid:2,title:subject+' (игра)',extract:'Компьютерная игра по мотивам одноимённой книги о рыбаках.'};
const screen={ns:0,pageid:3,title:subject+' (фильм)',extract:'Фильм по мотивам книги. Действие перенесено в столицу.'};
const original={mode:'WORK',kind:'GAME',subject,topics:[game.title,screen.title,'Морской порт']};
const pages=async()=>Response.json({query:{pages:[screen,game,book]}});
const request=(kind,premise='Мир «'+subject+'».')=>interpretPlan(original,premise,'RU',kind);
for(const [kind,page] of [[undefined,book],['BOOK',book],['GAME',game],['SCREEN',screen]]) {
  test('requested version wins regardless of model hint or search order '+(kind??'AUTO'),async()=>{
    const plan=request(kind);
    const r=await research(plan,'RU',pages,signal);
    assert.equal(r.status,'online');assert.deepEqual(r.evidence.map(x=>x.pageId),[page.pageid]);
    const second=await fillResearchGaps({plan,premise:subject,locale:'RU',first:r,signal,fetcher:pages,
      ask:async()=>({topics:[book.title,screen.title,game.title,'Другое имя']})});
    assert.deepEqual(second.evidence.map(x=>x.pageId),[page.pageid]);
  });
}
test('automatic medium recognizes explicit traditions, no prescribed worlds, no negated game',()=>{
  for(const [text,kind] of [['Мир былин','EPIC'],['Мир сказки','FAIRY_TALE'],['Сказание','LEGEND'],['Притча','PARABLE'],
    ['Мир игры «Новые герои»','GAME'],['По сериалу «Новые герои»','SCREEN'],['Книжный мир, без видеоигр','BOOK']])
    assert.equal(request(undefined,text).kind,kind);
  for(const kind of sourceKinds){
    assert.equal(request(kind).kind,kind);assert.ok(sourceLabel(kind,'RU'));assert.ok(sourceLabel(kind,'EN'));
  }
});
test('an explicit game title survives a wrong guess of original by the planner',async()=>{
  const plan=interpretPlan({mode:'ORIGINAL',subject:'Кузница',topics:['Уголь']},'Мир игры «'+subject+'»','RU');
  assert.equal(plan.mode,'WORK');assert.equal(plan.kind,'GAME');assert.deepEqual(plan.titles,[subject]);
  assert.equal((await research(plan,'RU',pages,signal)).evidence[0].pageId,2);
});
test('one book can never be silently replaced with its film',async()=>{
  const r=await research(request('BOOK'),'RU',async()=>Response.json({query:{pages:[screen]}}),signal);
  assert.equal(r.status,'unresolved');assert.deepEqual(r.evidence,[]);
  assert.deepEqual(r.alternatives,[{title:screen.title,kind:'SCREEN'}]);
});
test('missing original title uses search and distinguishes a partial title from unrelated topics',async()=>{
  const plan=interpretPlan({mode:'UNCERTAIN',subject:'Двух морей',topics:[]},'Мир книги «Двух морей»','RU');
  const r=await research(plan,'RU',pages,signal);
  assert.deepEqual(r.evidence.map(p=>p.pageId),[1]);
  const another=interpretPlan({mode:'WORK',subject:'Неизвестный маяк',topics:[]},'Мир «Неизвестный маяк»','RU');
  assert.equal((await research(another,'RU',pages,signal)).status,'unresolved');
});
test('unconfirmed works never pass because of a matching minor article',async()=>{
  const r=await groundWorld({premise:subject,mode:'WORK',sourceKind:'BOOK',locale:'RU',
    evidence:[{title:subject,note:'Роман'},{title:subject+' и рыбаки',note:'Упоминание'}],status:'online'},
    async()=>({sources:['A2'],setting:{world:subject,era:'Ранняя эпоха',principles:['Лодочники торгуют солью.'],peoples:[]}}));
  assert.equal(r.status,'unresolved');assert.equal(r.evidence.length,0);
});
test('no address, credentials, player names or unrestricted text in public topics',()=>{
  const t=interpretPlan({mode:'TRADITION',subject:'Народные сказки',topics:[
    'Меня зовут Тихон','Тихон','https://untrusted.invalid/','Файл: Секрет','Секретный токен','Северное сияние']},
    'Меня зовут Тихон. Мы хотим северное сияние.','RU');
  assert.deepEqual(t.titles,['Народные сказки','Северное сияние']);
});
test('offline planner never substitutes a list of example settings',async()=>{
  const plan=interpretPlan(undefined,'Торговый город на речной дельте','RU');
  let calls=0;const r=await research(plan,'RU',async()=>{calls++},signal);
  assert.equal(calls,0);assert.equal(r.status,'unresolved');
});
