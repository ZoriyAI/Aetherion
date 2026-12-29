import test from 'node:test';
import assert from 'node:assert/strict';
import {ideaTools} from '../src/browser/campaign-world-idea.mjs';

class Control extends EventTarget {
  children=[];
  attributes={};
  append(node){this.children.push(node);node.parentElement=this;}
  prepend(node){this.children.unshift(node);node.parentElement=this;}
  setAttribute(key,value){this.attributes[key]=value;}
}
const ok=premise=>({ok:true,json:async()=>({mode:'idea',premise})});
function setup(text='',locale='RU',count=2){
  const controls={},sent=[],started=[],values={premise:text,count:String(count),sourceKind:text?'BOOK':''};
  const premise=new Control(),actions=new Control(),form=new Control(),state={locale,creation:values};
  premise.value=text;
  premise.addEventListener('input',()=>values.premise=premise.value);
  const runtime={form,page:'world',exploreButton:new Control()};
  const add=(parent,tag,content,style)=>{
    const element=new Control();element.textContent=content;parent.append(element);controls[style??tag]=element;return element;
  };
  const client={respond:async input=>ok([input.premise,'Из-за туч выходит город '+sent.length+'.'].filter(Boolean).join(' ')),
    fetcher(url,options){
      const body=JSON.parse(options.body);
      sent.push({url,body,options});
      return client.respond(body);
    }};
  ideaTools(form,{add,premise,form,values,state,locale,runtime,client,actions,draw(){},explore:original=>started.push(original)});
  return {values,runtime,state,client,premise,actions,sent,started,
    button:controls.button,status:controls['idea-status'],undo:controls['idea-undo'],
    edit(value){premise.value=value;premise.dispatchEvent(new Event('input'));}};
}
for(const seats of [1,2,3,4])test('a blank premise creates one editable original preview for '+seats+' seats',async()=>{
  const f=setup('','RU',seats);
  assert.equal(f.button.parentElement,f.actions);assert.equal(f.button.textContent,'Придумать мир');
  await f.button.onclick();
  assert.deepEqual(f.started,[true]);assert.equal(f.sent.length,1);
  assert.equal(f.values.sourceKind,'');
  assert.deepEqual(f.runtime.originalIdea,{premise:f.values.premise,sourceKind:''});
  assert.equal(Object.hasOwn(f.values,'originalIdea'),false);
  const {url,body,options}=f.sent[0];
  assert.equal(url,'/api/architect/roles');assert.equal(options.headers['X-Preview'],'1');
  assert.deepEqual(body,{inspire:true,premise:'',locale:'RU',seats});
  assert.equal(f.values.premise,f.values.generatedPremise);assert.equal(f.button.textContent,'Другой вариант');
  await f.button.onclick();
  assert.equal(f.sent[1].body.premise,'');assert.equal(f.sent[1].body.sourceKind,undefined);
  f.undo.onclick();assert.equal(f.premise.value,'');assert.equal(f.values.rosterReady,false);
  assert.equal(f.runtime.originalIdea,null);assert.equal(f.values.sourceKind,'');
});
test('manual input remains playable, expansion preserves the seed, another version never accumulates suggestions',async()=>{
  const f=setup('','EN',3);
  const text='  A moving island.\nNo wars.  ';
  f.edit(text);f.values.sourceKind='BOOK';
  assert.equal(f.runtime.exploreButton.hidden,false);assert.equal(f.button.textContent,'Expand my idea');
  assert.equal(f.sent.length,0);
  await f.button.onclick();const first=f.premise.value;
  await f.button.onclick();
  assert.deepEqual(f.started,[false,false]);assert.notEqual(first,f.premise.value);
  assert.deepEqual(f.sent.map(s=>s.body),[1,2].map(()=>({inspire:true,premise:'A moving island. No wars.',sourceKind:'BOOK',locale:'EN',seats:3})));
  f.undo.onclick();assert.equal(f.values.premise,text);assert.equal(f.values.sourceKind,'BOOK');
});
test('editing a variant makes it a new personal seed',async()=>{
  const f=setup('Лес.');await f.button.onclick();
  f.edit('Дворец на Колыме.');await f.button.onclick();
  assert.equal(f.sent[1].body.premise,'Дворец на Колыме.');
  f.undo.onclick();assert.equal(f.premise.value,'Дворец на Колыме.');
});
for(const change of ['cancel','type','switch form','switch locale','switch count'])test('late replies cannot replace a premise after '+change,async()=>{
  const f=setup('Артель.');let resolve;
  f.client.respond=()=>new Promise(done=>{resolve=done;});
  const work=f.button.onclick();
  if(change==='cancel')await f.button.onclick();
  if(change==='type')f.edit('Редакция игрока.');
  if(change==='switch form')f.runtime.form=new Control();
  if(change==='switch locale')f.state.locale='EN';
  if(change==='switch count')f.values.count='4';
  resolve(ok('Артель. Город выходит из тумана.'));await work;
  assert.deepEqual(f.started,[]);assert.equal(f.sent.length,1);
  assert.equal(f.values.premise,change==='type'?'Редакция игрока.':'Артель.');
  if(['cancel','type'].includes(change)){assert.ok(f.sent[0].options.signal.aborted);assert.equal(f.actions.inert,false);}
});
test('invalid or failed replies never overwrite the player, retry is possible, long text remains manual',async()=>{
  const f=setup('Свет.');
  for(const invalid of [{ok:false},ok('Без исходника.'),ok('Свет.'),ok('Свет. '+'я'.repeat(1000))]){
    f.client.respond=async()=>invalid;await f.button.onclick();
    assert.equal(f.values.premise,'Свет.');assert.match(f.status.textContent,/сохранён/);
    assert.equal(f.actions.inert,false);
  }
  f.edit('А'.repeat(839));await f.button.onclick();
  assert.equal(f.sent.length,4);assert.equal(f.values.premise.length,839);assert.match(f.status.textContent,/838/);
  assert.equal(f.runtime.exploreButton.hidden,false);assert.deepEqual(f.started,[]);
});

test('the latest explicit source selection applies to another variant and survives restoring a personal seed',async()=>{
  const f=setup('Героини в саду.');await f.button.onclick();
  f.values.sourceKind='MYTH';await f.button.onclick();
  assert.equal(f.sent[1].body.sourceKind,'MYTH');f.undo.onclick();
  assert.equal(f.values.sourceKind,'MYTH');
});

test('blank generation and undo preserve the latest manual source instead of restoring a stale source',async()=>{
  const f=setup();f.values.sourceKind='BOOK';await f.button.onclick();
  assert.equal(f.values.sourceKind,'BOOK');assert.equal(f.runtime.originalIdea.sourceKind,'BOOK');
  f.values.sourceKind='ORIGINAL';await f.button.onclick();
  assert.equal(f.values.sourceKind,'ORIGINAL');assert.equal(f.runtime.originalIdea.sourceKind,'ORIGINAL');
  f.undo.onclick();assert.equal(f.values.sourceKind,'ORIGINAL');assert.equal(f.runtime.originalIdea,null);
});

test('manual text invalidates automatic original identity even if the generated text is pasted back',async()=>{
  const f=setup();await f.button.onclick();const generated=f.values.premise;
  f.edit('An explicitly named literary setting.');
  assert.equal(f.runtime.originalIdea,null);assert.equal(f.values.sourceKind,'');
  f.edit(generated);assert.equal(f.runtime.originalIdea,null);
  f.edit('A different setting.');f.values.sourceKind='BOOK';await f.button.onclick();
  assert.equal(f.sent.at(-1).body.sourceKind,'BOOK');assert.equal(f.runtime.originalIdea,null);
  f.undo.onclick();assert.equal(f.values.sourceKind,'BOOK');assert.equal(f.premise.value,'A different setting.');
});
