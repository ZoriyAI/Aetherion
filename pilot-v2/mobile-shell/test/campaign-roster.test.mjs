import test from 'node:test';
import assert from 'node:assert/strict';
import {creationForm,premiseForm} from '../src/browser/campaign-forms.mjs';
import {roleChoices,sourceLink} from '../src/browser/campaign-roster.mjs';
import {words,classes} from '../src/browser/campaign-words.mjs';
import {rosterWords} from '../src/browser/campaign-roster-words.mjs';
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.value='';}
  append(node){this.children.push(node);node.parent=this;}
  set textContent(text){this.text=String(text);this.children=[];}
  get textContent(){return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(){}
  addEventListener(key,listener){(this.listeners[key]??=[]).push(listener);}
  setCustomValidity(text){this.validationMessage=text;}
  reportValidity(){return walk(this).every(node=>!node.validationMessage&&(!node.required||node.value));}
}
const walk=node=>[node,...node.children.flatMap(walk)];
const named=(root,name)=>walk(root).find(node=>node.name===name);
const click=(ctx,key)=>walk(ctx.root).find(node=>node.tagName==='button'&&node.textContent===rosterWords[ctx.state.locale][key]).onclick();
const change=(node,value)=>{node.value=value;node.oninput?.();node.onchange?.();for(const fn of node.listeners.change??[])fn();};
function context(locale='RU',editing=false,fetcher=async()=>{throw Error('offline');}){
  const state={locale,creation:{},edits:{}}; const sent=[];
  const ctx={state,document:{createElement:tag=>new Element(tag)},t:key=>{assert.ok(Object.hasOwn(words[locale],key),key);return words[locale][key];},
    client:{fetcher,view:editing?{company:{starter:'p1',premise:'A quiet valley',heroes:[{seat:'p1',character:'Existing Name',basis:'BARD',skin:'Singer'}]}}:null},
    send:(verb,input,starter)=>sent.push({verb,input,starter}),sent};
  ctx.draw=()=>{ctx.root=new Element('div');(editing?premiseForm:creationForm)(ctx.root,ctx);};ctx.draw();return ctx;
}
const submit=ctx=>walk(ctx.root).find(node=>node.tagName==='form').onsubmit({preventDefault(){}});
const modelRole={basis:'WIZARD',title:'Tide Scholar',path:'Moon Archive',hook:'Studies the sea.'};
for(const locale of ['RU','EN'])test(`${locale} world-first manual path creates 1–4 editable named heroes`,()=>{
  const ctx=context(locale);assert.equal(named(ctx.root,'p1character'),undefined);
  change(named(ctx.root,'premise'),'An original world');change(named(ctx.root,'count'),'4');click(ctx,'manual');
  for(const seat of ['p1','p2','p3','p4']){
    assert.ok(named(ctx.root,seat+'character').value);assert.equal(named(ctx.root,seat+'basis').children.length,12);
  }
  change(named(ctx.root,'p2basis'),'WIZARD');change(named(ctx.root,'p2character'),locale==='RU'?'Вера':'Vera');submit(ctx);
  assert.equal(ctx.sent[0].verb,'CREATE');assert.equal(ctx.sent[0].input.heroes.length,4);assert.equal(ctx.sent[0].input.heroes[1].basis,'WIZARD');
});
test('live model roles are requested as previews and auto-fill the actual generated concept',async()=>{
  let request;
  const ctx=context('EN',false,async(url,options)=>{request={url,...options};return {ok:true,json:async()=>({roles:[modelRole],mode:'model',sourceStatus:'online',sources:[{title:'Sea',url:'https://en.wikipedia.org/w/index.php?curid=42'}],worldTerms:{locale:'EN',names:{}}})};});
  change(named(ctx.root,'premise'),'A sea on the moon');await click(ctx,'explore');
  assert.equal(request.url,'/api/architect/roles');assert.equal(request.headers['X-Preview'],'1');assert.deepEqual(JSON.parse(request.body),{premise:'A sea on the moon',locale:'EN'});
  assert.equal(named(ctx.root,'p1basis').value,'WIZARD');assert.equal(named(ctx.root,'p1role').value,'0');assert.match(named(ctx.root,'p1skin').value,/Tide Scholar/);submit(ctx);
  assert.deepEqual(ctx.sent[0].input.worldTerms,{locale:'EN',names:{}});
});
test('bylina roles and terms appear immediately while model request is pending; cancel ignores late reply',async()=>{
  let resolve;const ctx=context('RU',false,()=>new Promise(done=>resolve=done));
  change(named(ctx.root,'premise'),'Мир русских былин');const pending=click(ctx,'explore');
  assert.match(ctx.root.textContent,/Богатырь/);assert.match(ctx.root.textContent,/Кощей Бессмертный/);assert.match(ctx.root.textContent,/Некромант/);
  click(ctx,'cancel');resolve({ok:true,json:async()=>({roles:[modelRole],mode:'model',sourceStatus:'online'})});await pending;
  assert.doesNotMatch(ctx.root.textContent,/Tide Scholar/);assert.ok(ctx.state.creation.worldTerms.names.classFIGHTER);
});
test('changed premise discards a stale model response and retains editable names',async()=>{
  let resolve;const ctx=context('EN',false,()=>new Promise(done=>resolve=done));change(named(ctx.root,'premise'),'Old world');const pending=click(ctx,'explore');
  change(named(ctx.root,'p1character'),'My Name');change(named(ctx.root,'premise'),'New world');
  resolve({ok:true,json:async()=>({roles:[modelRole],mode:'model',sourceStatus:'online'})});await pending;
  assert.equal(ctx.state.creation.p1character,'My Name');assert.doesNotMatch(ctx.root.textContent,/Tide Scholar/);
});
test('failure keeps an explicit manual path; group edit preserves identity and supports undo',async()=>{
  const ctx=context('EN',true);change(named(ctx.root,'p1character'),'Changed');await click(ctx,'explore');assert.match(ctx.root.textContent,/unavailable/);
  click(ctx,'undo');assert.equal(named(ctx.root,'p1character').value,'Existing Name');
  change(named(ctx.root,'p1skin'),'Travelling Singer');submit(ctx);assert.equal(ctx.sent[0].verb,'EDIT');
  assert.deepEqual(ctx.sent[0].input.heroes,[{seat:'p1',character:'Existing Name',basis:'BARD',skin:'Travelling Singer'}]);
});
test('source links only permit direct Wikipedia article IDs, roles retain valid mechanical classes',()=>{
  for(const url of ['https://evil.example/w/index.php?curid=1','javascript:alert(1)','https://en.wikipedia.org/wiki/Foo','https://en.wikipedia.org/w/index.php?curid=3&evil=1'])assert.equal(sourceLink(url),null);
  assert.ok(sourceLink('https://ru.wikipedia.org/w/index.php?curid=12'));
  const roles=roleChoices('Некромант в мире без былин','RU',[{...modelRole,basis:'INVALID'}]);assert.ok(roles.every(role=>classes.includes(role.basis)));
  assert.ok(roleChoices('An original necromancer world','EN').some(role=>role.title==='Necromancer'&&role.basis==='WIZARD'));
});
test('two instant folklore defaults use different classes and locale changes preserve their identity',async()=>{
  const ctx=context('RU');change(named(ctx.root,'count'),'2');change(named(ctx.root,'premise'),'Мир русских былин');await click(ctx,'explore');
  assert.notEqual(named(ctx.root,'p1basis').value,named(ctx.root,'p2basis').value);
  ctx.state.locale='EN';ctx.t=key=>words.EN[key];ctx.draw();assert.match(ctx.root.textContent,/Bogatyr/);assert.doesNotMatch(ctx.root.textContent,/Кощей/);
});
test('new premise blocks stale submit until explicit manual choice; normalizes controls',async()=>{
  const ctx=context('EN',false,async()=>({ok:true,json:async()=>({roles:[modelRole],mode:'model',sourceStatus:'offline'})}));
  change(named(ctx.root,'premise'),'First\nworld');await click(ctx,'explore');assert.equal(ctx.state.creation.rosterPremise,'First world');
  change(named(ctx.root,'premise'),'Second\r\nworld');submit(ctx);assert.equal(ctx.sent.length,0);click(ctx,'manual');submit(ctx);
  assert.equal(ctx.sent[0].input.premise,'Second  world');assert.equal(ctx.sent[0].input.worldTerms,undefined);
});
test('manual class reset clears only the previous automatic skin; root curid and negation remain safe',async()=>{
  const ctx=context('EN',false,async()=>({ok:true,json:async()=>({roles:[modelRole],mode:'model',sourceStatus:'offline'})}));
  change(named(ctx.root,'premise'),'Moon ocean');await click(ctx,'explore');change(named(ctx.root,'p1basis'),'BARD');assert.equal(named(ctx.root,'p1skin').value,'');
  change(named(ctx.root,'p1skin'),'My personal concept');change(named(ctx.root,'p1basis'),'MONK');assert.equal(named(ctx.root,'p1skin').value,'My personal concept');
  assert.equal(roleChoices('Мир без былин','RU').length,0);
  assert.ok(sourceLink('https://ru.wikipedia.org/?curid=77513'));assert.equal(sourceLink('https://ru.wikipedia.org:444/?curid=77513'),null);
});
test('changing worlds replaces automatic class and concept but preserves the edited name',async()=>{
  const second={basis:'FIGHTER',title:'Clock Guard',path:'Brass Gates',hook:'Protects the city.'};let calls=0;
  const ctx=context('EN',false,async()=>({ok:true,json:async()=>({roles:[calls++?second:modelRole],mode:'model',sourceStatus:'offline'})}));
  change(named(ctx.root,'premise'),'Moon ocean');await click(ctx,'explore');change(named(ctx.root,'p1character'),'My Name');
  change(named(ctx.root,'premise'),'Clockwork city');await click(ctx,'retry');
  assert.equal(named(ctx.root,'p1basis').value,'FIGHTER');assert.equal(named(ctx.root,'p1skin').value,'Clock Guard · Brass Gates');assert.equal(named(ctx.root,'p1character').value,'My Name');
});
for(const title of ['Кощей Бессмертный','Некромант'])test(`late model result preserves the explicitly selected ${title}`,async()=>{
  let resolve;const ctx=context('RU',false,()=>new Promise(done=>resolve=done));change(named(ctx.root,'premise'),'Мир русских былин');const pending=click(ctx,'explore');
  const roles=ctx.state.creation.rosterRoles,index=roles.findIndex(role=>role.title===title);change(named(ctx.root,'p1role'),String(index));
  const expected=named(ctx.root,'p1skin').value;resolve({ok:true,json:async()=>({roles:[modelRole],mode:'model',sourceStatus:'offline'})});await pending;
  assert.equal(named(ctx.root,'p1basis').value,'WIZARD');assert.equal(named(ctx.root,'p1skin').value,expected);
  assert.match(named(ctx.root,'p1role').children.find(option=>option.value===named(ctx.root,'p1role').value).textContent,new RegExp(title));
});
test('reveal scroll is requested only for a first explicit choice and is cancelled by manual edits',async()=>{
  const ctx=context('EN');let scrolls=0;const frames=[];
  ctx.document.defaultView={innerHeight:844,requestAnimationFrame:fn=>frames.push(fn)};
  const create=ctx.document.createElement;ctx.document.createElement=tag=>{const node=create(tag);node.getBoundingClientRect=()=>({top:1000});node.scrollIntoView=()=>scrolls++;return node;};
  change(named(ctx.root,'premise'),'A new world');click(ctx,'manual');frames.splice(0).forEach(fn=>fn());assert.equal(scrolls,1);
  ctx.draw();frames.splice(0).forEach(fn=>fn());assert.equal(scrolls,1);
});

for(const locale of ['RU','EN'])test(`${locale} Architect roles precede reference roles and replace untouched folklore defaults`,async()=>{
  let resolve;const ctx=context(locale,false,()=>new Promise(done=>resolve=done));
  change(named(ctx.root,'count'),'2');change(named(ctx.root,'premise'),'Мир русских былин');const pending=click(ctx,'explore');
  submit(ctx);assert.equal(ctx.sent.length,0);
  const second={basis:'BARD',title:'Architect Singer',path:'New Saga',hook:'Remembers the world.'};
  resolve({ok:true,json:async()=>({roles:[modelRole,second],mode:'model',sourceStatus:'online'})});await pending;
  assert.deepEqual(ctx.state.creation.rosterRoles.slice(0,2),[modelRole,second]);
  assert.equal(named(ctx.root,'p1skin').value,'Tide Scholar · Moon Archive');assert.equal(named(ctx.root,'p2skin').value,'Architect Singer · New Saga');
  assert.ok(ctx.state.creation.rosterRoles.some(role=>/Кощей|Koschei/.test(role.title)));
  submit(ctx);assert.equal(ctx.sent.length,1);
});
test('custom concept and mechanic survive model reply and retry; own field is visible',async()=>{
  let resolve;const ctx=context('RU',false,()=>new Promise(done=>resolve=done));
  change(named(ctx.root,'premise'),'Мир русских былин');let pending=click(ctx,'explore');
  change(named(ctx.root,'p1role'),'');const skin=named(ctx.root,'p1skin');assert.notEqual(skin.parent.parent.tagName,'details');
  skin.value='Мой собственный образ';skin.oninput();for(const fn of skin.listeners.input??[])fn();
  const originalBasis=named(ctx.root,'p1basis').value;
  resolve({ok:true,json:async()=>({roles:[modelRole],mode:'model'})});await pending;
  assert.equal(named(ctx.root,'p1skin').value,'Мой собственный образ');assert.equal(named(ctx.root,'p1basis').value,originalBasis);assert.equal(named(ctx.root,'p1role').value,'');
  pending=click(ctx,'retry');resolve({ok:false,status:503});await pending;
  assert.equal(named(ctx.root,'p1skin').value,'Мой собственный образ');submit(ctx);assert.equal(ctx.sent.length,0);
  click(ctx,'manual');submit(ctx);assert.equal(ctx.sent[0].input.heroes[0].skin,'Мой собственный образ');
});
for(const outcome of ['503','cancel','local'])test(`folklore ${outcome} requires explicit manual selection before submit`,async()=>{
  let resolve;const ctx=context('RU',false,()=>new Promise(done=>resolve=done));change(named(ctx.root,'premise'),'Мир русских былин');const pending=click(ctx,'explore');
  if(outcome==='cancel')click(ctx,'cancel');
  resolve(outcome==='503'?{ok:false,status:503}:{ok:true,json:async()=>({roles:[modelRole],mode:outcome==='local'?'local':'model'})});await pending;
  submit(ctx);assert.equal(ctx.sent.length,0);click(ctx,'manual');submit(ctx);assert.equal(ctx.sent.length,1);
});

test('new seats added after generation use Architect defaults rather than reference roles',async()=>{
  const ctx=context('RU',false,async()=>({ok:true,json:async()=>({roles:[modelRole],mode:'model'})}));
  change(named(ctx.root,'premise'),'Мир русских былин');await click(ctx,'explore');change(named(ctx.root,'count'),'4');
  for(const seat of ['p1','p2','p3','p4'])assert.equal(named(ctx.root,seat+'skin').value,'Tide Scholar · Moon Archive');
});

test('new seats added while waiting receive Architect defaults on completion',async()=>{
  let resolve;const ctx=context('RU',false,()=>new Promise(done=>resolve=done));change(named(ctx.root,'premise'),'Мир русских былин');const pending=click(ctx,'explore');
  change(named(ctx.root,'count'),'4');resolve({ok:true,json:async()=>({roles:[modelRole],mode:'model'})});await pending;
  for(const seat of ['p1','p2','p3','p4'])assert.equal(named(ctx.root,seat+'skin').value,'Tide Scholar · Moon Archive');
});

for(const locale of ['RU','EN'])test(`${locale} full concept heading and canonical class update without stale titles`,async()=>{
  const ctx=context(locale);change(named(ctx.root,'premise'),'Мир русских былин');await click(ctx,'explore');
  const heading=()=>walk(ctx.root).find(node=>node.className==='roster-role-title');
  const classLabel=()=>walk(ctx.root).find(node=>node.className==='roster-role-class');
  const select=named(ctx.root,'p1role');const roles=ctx.state.creation.rosterRoles;
  const index=roles.findIndex(role=>/Кощей|Koschei/.test(role.title));change(select,String(index));
  assert.equal(heading().textContent,roles[index].title+' · '+roles[index].path);
  assert.equal(classLabel().textContent,rosterWords[locale].canonicalClass+': '+words[locale].classWIZARD);
  const skin=named(ctx.root,'p1skin');assert.equal(skin.tagName,'textarea');assert.equal(skin.maxLength,80);
  skin.value='Мой собственный образ';skin.oninput();for(const fn of skin.listeners.input??[])fn();
  assert.equal(heading().textContent,'Мой собственный образ');change(select,'');
  assert.equal(skin.value,'Мой собственный образ');assert.equal(heading().textContent,'Мой собственный образ');
  change(named(ctx.root,'p1basis'),'BARD');assert.equal(heading().textContent,'Мой собственный образ');
  assert.equal(classLabel().textContent,rosterWords[locale].canonicalClass+': '+words[locale].classBARD);
});
