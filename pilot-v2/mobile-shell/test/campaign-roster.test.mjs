import test,{afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {creationForm,premiseForm} from '../src/browser/campaign-forms.mjs';
import {roleChoices,sourceLink} from '../src/browser/campaign-roster.mjs';
import {words,classes} from '../src/browser/campaign-words.mjs';
import {rosterWords} from '../src/browser/campaign-roster-words.mjs';
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.value='';this.attributes={};}
  append(node){this.children.push(node);node.parent=this;}
  set textContent(text){this.text=String(text);this.children=[];}
  get textContent(){return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value){this.attributes[key]=value;}
  addEventListener(key,listener){(this.listeners[key]??=[]).push(listener);}
  setCustomValidity(text){this.validationMessage=text;}
  reportValidity(){return walk(this).every(node=>!node.validationMessage&&(!node.required||node.value));}
}
const walk=node=>[node,...node.children.flatMap(walk)];
const named=(root,name)=>walk(root).find(node=>node.name===name);
const byClass=(root,name)=>walk(root).find(node=>node.className===name);
const button=(ctx,key)=>walk(ctx.root).find(node=>node.tagName==='button'&&node.textContent===rosterWords[ctx.state.locale][key]);
const click=(ctx,key)=>{const control=button(ctx,key);assert.ok(control,'missing button '+key);return control.onclick();};
const change=(node,value)=>{assert.ok(node,'missing editable field');node.value=value;node.oninput?.();node.onchange?.();for(const type of ['input','change'])for(const fn of node.listeners[type]??[])fn();};
const ancestors=node=>node?.parent?[node.parent,...ancestors(node.parent)]:[];
const contexts=new Set(),pendingReplies=new Set();
const deferredReply=register=>new Promise(resolve=>{
  const settle=value=>{pendingReplies.delete(settle);resolve(value);};pendingReplies.add(settle);register(settle);
});
afterEach(async()=>{
  for(const ctx of contexts)button(ctx,'cancel')?.onclick();
  contexts.clear();for(const settle of pendingReplies)settle({ok:false,status:503});await Promise.resolve();
});
function context(locale='RU',editing=false,fetcher=async()=>{throw Error('offline');}){
  const state={locale,creation:{},edits:{}};const sent=[];
  const ctx={state,document:{createElement:tag=>new Element(tag)},t:key=>{assert.ok(Object.hasOwn(words[state.locale],key),key);return words[state.locale][key];},
    client:{fetcher,view:editing?{company:{starter:'p1',premise:'A quiet valley',heroes:[
      {seat:'p1',character:'Existing Name',basis:'BARD',skin:'Singer',gender:'FEMALE'},
    ]}}:null},send:(verb,input,starter)=>sent.push({verb,input,starter}),sent};
  ctx.draw=()=>{ctx.root=new Element('div');(editing?premiseForm:creationForm)(ctx.root,ctx);};ctx.draw();contexts.add(ctx);return ctx;
}
const submit=ctx=>walk(ctx.root).find(node=>node.tagName==='form').onsubmit({preventDefault(){}});
const modelRole={basis:'WIZARD',title:'Tide Scholar',path:'Moon Archive',hook:'Studies the sea.'};
const bardRole={basis:'BARD',title:'Architect Singer',path:'New Saga',hook:'Remembers the world.'};
const fighterRole={basis:'FIGHTER',title:'Clock Guard',path:'Brass Gates',hook:'Protects the city.'};
const response=(roles=[modelRole],extra={})=>({ok:true,json:async()=>({roles,mode:'model',sourceStatus:'online',...extra})});
const givenNames={MALE:['M One','M Two','M Three','M Four'],FEMALE:['F One','F Two','F Three','F Four']};
const noPreset=ctx=>assert.doesNotMatch(ctx.root.textContent,/Богатырь|Bogatyr|Кощей|Koschei|Некромант|Necromancer|Tide Scholar|Moon Archive/);
function canonicalSelect(ctx,seat='p1',roles=[]){
  assert.equal(named(ctx.root,seat+'role'),undefined,'there is no second role selector');
  const basis=named(ctx.root,seat+'basis');assert.ok(basis);assert.equal(basis.tagName,'select');
  assert.equal(walk(ctx.root).filter(node=>node.name===seat+'basis').length,1,'exactly one class selector per seat');
  assert.equal(ancestors(basis).some(node=>node.tagName==='details'||node.hidden),false,'class select is always visible');
  assert.deepEqual(basis.children.map(option=>option.value),['',...classes]);
  assert.equal(basis.children[0].textContent,rosterWords[ctx.state.locale].chooseClass);
  for(const option of basis.children.filter(option=>option.value)){
    const role=roles.find(role=>role.basis===option.value),book=words[ctx.state.locale]['class'+option.value];
    assert.equal(option.textContent,role?book+' — '+role.title:book);
  }
  return basis;
}
function enterNames(ctx,count=1){for(let i=1;i<=count;i++)change(named(ctx.root,'p'+i+'character'),'Player Hero '+i);}

for(const locale of ['RU','EN'])test(locale+' CREATE keeps a Fighter identity separate from later sheet-style confirmation',()=>{
  const ctx=context(locale);change(named(ctx.root,'premise'),'A world of patient craftspeople');
  change(named(ctx.root,'count'),'3');click(ctx,'manual');enterNames(ctx,3);
  for(const [seat,basis]of [['p1','FIGHTER'],['p2','PALADIN'],['p3','RANGER']])change(named(ctx.root,seat+'basis'),basis);
  ctx.state.creation.p1fightingStyle='DEFENSE';
  assert.equal(named(ctx.root,'fightingStyle'),undefined);submit(ctx);
  assert.equal(ctx.sent.length,1);assert.equal(ctx.sent[0].verb,'CREATE');
  assert.deepEqual(ctx.sent[0].input.heroes.map(hero=>hero.basis),['FIGHTER','PALADIN','RANGER']);
  assert.equal(Object.hasOwn(ctx.sent[0].input,'fightingStyle'),false);
  assert.ok(ctx.sent[0].input.heroes.every(hero=>!Object.hasOwn(hero,'fightingStyle')));
});

for(const locale of ['RU','EN'])test(`${locale} manual path exposes one canonical class select and empty editable names for 1–4 seats`,()=>{
  for(const count of [1,2,3,4]){
    const ctx=context(locale);assert.equal(named(ctx.root,'p1character'),undefined);
    change(named(ctx.root,'premise'),'An original world');change(named(ctx.root,'count'),String(count));click(ctx,'manual');
    noPreset(ctx);
    for(let i=1;i<=count;i++){
      const seat='p'+i;canonicalSelect(ctx,seat);assert.equal(named(ctx.root,seat+'character').value,'');assert.equal(named(ctx.root,seat+'basis').value,'');change(named(ctx.root,seat+'basis'),'FIGHTER');
      assert.equal(named(ctx.root,seat+'skin').tagName,'textarea');assert.equal(named(ctx.root,seat+'skin').value,'');
      assert.equal(ancestors(named(ctx.root,seat+'skin')).some(node=>node.tagName==='details'),false);
      const gender=named(ctx.root,seat+'gender');assert.equal(gender.tagName,'select');assert.equal(gender.required,false);
      assert.equal(gender.value,'');assert.deepEqual(gender.children.map(option=>option.value),['','FEMALE','MALE']);
    }
    enterNames(ctx,count);change(named(ctx.root,'p1basis'),'WIZARD');submit(ctx);
    assert.equal(ctx.sent[0].verb,'CREATE');assert.equal(ctx.sent[0].input.heroes.length,count);
    assert.equal(ctx.sent[0].input.heroes[0].basis,'WIZARD');assert.ok(ctx.sent[0].input.heroes.every(hero=>!Object.hasOwn(hero,'gender')));
  }
});
for(const locale of ['RU','EN'])test(`${locale} chosen gender is optional and toggling back to unspecified omits it`,()=>{
  const ctx=context(locale);change(named(ctx.root,'premise'),'A new world');click(ctx,'manual');enterNames(ctx);change(named(ctx.root,'p1basis'),'BARD');
  change(named(ctx.root,'p1gender'),'FEMALE');submit(ctx);assert.equal(ctx.sent[0].input.heroes[0].gender,'FEMALE');
  change(named(ctx.root,'p1gender'),'MALE');submit(ctx);assert.equal(ctx.sent[1].input.heroes[0].gender,'MALE');
  change(named(ctx.root,'p1gender'),'');submit(ctx);assert.equal(Object.hasOwn(ctx.sent[2].input.heroes[0],'gender'),false);
});
for(const locale of ['RU','EN'])test(`${locale} suggested names replace untouched defaults per seat without choosing gender`,async()=>{
  const ctx=context(locale,false,async()=>response([modelRole],{givenNames}));
  change(named(ctx.root,'count'),'4');change(named(ctx.root,'premise'),'An original world');await click(ctx,'explore');
  for(const [index,expected] of ['M One','F Two','M Three','F Four'].entries()){
    assert.equal(named(ctx.root,'p'+(index+1)+'character').value,expected);
    assert.equal(named(ctx.root,'p'+(index+1)+'gender').value,'');
  }
  change(named(ctx.root,'p1gender'),'FEMALE');assert.equal(named(ctx.root,'p1character').value,'F One');
  change(named(ctx.root,'p1character'),'My edited name');change(named(ctx.root,'p1gender'),'MALE');
  assert.equal(named(ctx.root,'p1character').value,'My edited name');for(const seat of ['p1','p2','p3','p4'])change(named(ctx.root,seat+'basis'),'WIZARD');submit(ctx);
  assert.equal(ctx.sent[0].input.heroes[0].gender,'MALE');
  assert.ok(ctx.sent[0].input.heroes.slice(1).every(hero=>!Object.hasOwn(hero,'gender')));
});
test('names typed and gender chosen during the request survive generated name pools',async()=>{
  let resolve;const ctx=context('EN',false,()=>deferredReply(done=>resolve=done));
  change(named(ctx.root,'count'),'2');change(named(ctx.root,'premise'),'An original world');const pending=click(ctx,'explore');
  change(named(ctx.root,'p1gender'),'FEMALE');change(named(ctx.root,'p2character'),'My friend');
  resolve(response([modelRole],{givenNames}));await pending;
  assert.equal(named(ctx.root,'p1character').value,'F One');assert.equal(named(ctx.root,'p1gender').value,'FEMALE');
  assert.equal(named(ctx.root,'p2character').value,'My friend');assert.equal(named(ctx.root,'p2gender').value,'');
});
test('existing character name survives preview name pools even without a new name edit',async()=>{
  const ctx=context('EN',true,async()=>response([bardRole],{givenNames}));await click(ctx,'explore');
  assert.equal(named(ctx.root,'p1character').value,'Existing Name');
  change(named(ctx.root,'p1gender'),'MALE');assert.equal(named(ctx.root,'p1character').value,'Existing Name');
});
test('live role preview uses the real request contract and maps response-only titles to canonical options',async()=>{
  let request;const worldTerms={locale:'EN',names:{}};
  const ctx=context('EN',false,async(url,options)=>{request={url,...options};return response([modelRole],{worldTerms,
    sources:[{title:'Sea',url:'https://en.wikipedia.org/w/index.php?curid=42'}]});});
  change(named(ctx.root,'premise'),'A sea on the moon');await click(ctx,'explore');
  assert.equal(request.url,'/api/architect/roles');assert.equal(request.headers['X-Preview'],'1');
  const {creationId,...parameters}=JSON.parse(request.body);assert.ok(creationId);
  assert.deepEqual(parameters,{premise:'A sea on the moon',locale:'EN'});
  canonicalSelect(ctx,'p1',[modelRole]);assert.equal(named(ctx.root,'p1character').value,'');assert.equal(named(ctx.root,'p1basis').value,'');change(named(ctx.root,'p1basis'),'WIZARD');
  assert.equal(named(ctx.root,'p1basis').value,'WIZARD');assert.equal(named(ctx.root,'p1skin').value,'Tide Scholar · Moon Archive');
  assert.equal(byClass(ctx.root,'roster-hook').textContent,modelRole.hook);enterNames(ctx);submit(ctx);
  assert.deepEqual(ctx.sent[0].input.worldTerms,worldTerms);
});
for(const locale of ['RU','EN'])test(`${locale} folklore waits with bare book classes and no preset concepts; cancelled response is ignored`,async()=>{
  let resolve;const ctx=context(locale,false,()=>deferredReply(done=>resolve=done));
  change(named(ctx.root,'premise'),'Мир русских былин');const pending=click(ctx,'explore');
  canonicalSelect(ctx);noPreset(ctx);assert.equal(named(ctx.root,'p1skin').value,'');assert.equal(named(ctx.root,'p1character').value,'');
  assert.equal(ctx.state.creation.worldTerms,undefined);click(ctx,'cancel');
  resolve(response());await pending;canonicalSelect(ctx);noPreset(ctx);assert.equal(ctx.state.creation.worldTerms,undefined);
});
test('changed premise rejects late preview without losing the player name',async()=>{
  let resolve;const ctx=context('EN',false,()=>deferredReply(done=>resolve=done));
  change(named(ctx.root,'premise'),'Old world');const pending=click(ctx,'explore');
  change(named(ctx.root,'p1character'),'My Name');change(named(ctx.root,'premise'),'New world');
  resolve(response());await pending;assert.equal(ctx.state.creation.p1character,'My Name');noPreset(ctx);canonicalSelect(ctx);
});
test('edit and undo preserve seats, names, gender and concept while failure keeps explicit manual choice',async()=>{
  const ctx=context('EN',true);canonicalSelect(ctx);assert.equal(named(ctx.root,'p1gender').value,'FEMALE');
  change(named(ctx.root,'p1character'),'Changed');change(named(ctx.root,'p1gender'),'MALE');await click(ctx,'explore');
  assert.match(ctx.root.textContent,/unavailable/);click(ctx,'undo');assert.equal(named(ctx.root,'p1character').value,'Existing Name');
  assert.equal(named(ctx.root,'p1gender').value,'FEMALE');assert.equal(named(ctx.root,'p1basis').value,'BARD');
  change(named(ctx.root,'p1skin'),'Travelling Singer');submit(ctx);assert.equal(ctx.sent[0].verb,'EDIT');
  assert.deepEqual(ctx.sent[0].input.heroes,[{seat:'p1',character:'Existing Name',basis:'BARD',skin:'Travelling Singer',gender:'FEMALE'}]);
});
test('role choices contain response roles only for all premises and filter unknown classes and duplicates',()=>{
  for(const premise of ['Мир русских былин','Necromancer world','Мир без былин','An original world']){
    assert.deepEqual(roleChoices(premise,'RU'),[]);assert.deepEqual(roleChoices(premise,'EN'),[]);
    assert.deepEqual(roleChoices(premise,'EN',[modelRole,{...modelRole},{...modelRole,basis:'INVALID'}]),[modelRole]);
  }
  for(const url of ['https://evil.example/w/index.php?curid=1','javascript:alert(1)','https://en.wikipedia.org/wiki/Foo',
    'https://en.wikipedia.org/w/index.php?curid=3&evil=1','https://ru.wikipedia.org:444/?curid=77513'])assert.equal(sourceLink(url),null);
  assert.ok(sourceLink('https://ru.wikipedia.org/w/index.php?curid=12'));assert.ok(sourceLink('https://ru.wikipedia.org/?curid=77513'));
});
for(const locale of ['RU','EN'])test(`${locale} folklore model result exposes exactly response concepts without reference additions`,async()=>{
  const ctx=context(locale,false,async()=>response([modelRole,bardRole]));
  change(named(ctx.root,'count'),'2');change(named(ctx.root,'premise'),'Мир русских былин');await click(ctx,'explore');
  assert.deepEqual(ctx.state.creation.rosterRoles,[modelRole,bardRole]);
  for(const seat of ['p1','p2']){canonicalSelect(ctx,seat,[modelRole,bardRole]);assert.equal(named(ctx.root,seat+'basis').value,'');}
  change(named(ctx.root,'p1basis'),'WIZARD');change(named(ctx.root,'p2basis'),'BARD');
  assert.equal(named(ctx.root,'p1skin').value,'Tide Scholar · Moon Archive');assert.equal(named(ctx.root,'p2skin').value,'Architect Singer · New Saga');
  assert.equal(named(ctx.root,'p1character').value,'');assert.equal(named(ctx.root,'p2character').value,'');
  assert.doesNotMatch(ctx.root.textContent,/Кощей|Koschei|Некромант|Necromancer/);
});
test('changed premise blocks stale submit and discards old automatic skin before manual reuse',async()=>{
  const ctx=context('EN',false,async()=>response());
  change(named(ctx.root,'premise'),'First\nworld');await click(ctx,'explore');enterNames(ctx);change(named(ctx.root,'p1basis'),'WIZARD');
  assert.equal(ctx.state.creation.rosterPremise,'First world');change(named(ctx.root,'premise'),'Second\r\nworld');submit(ctx);assert.equal(ctx.sent.length,0);
  click(ctx,'manual');canonicalSelect(ctx);assert.equal(named(ctx.root,'p1skin').value,'');noPreset(ctx);submit(ctx);
  assert.equal(ctx.sent[0].input.premise,'Second  world');assert.equal(ctx.sent[0].input.worldTerms,undefined);
});
test('class changes select matching generated skin and preserve custom textarea edits',async()=>{
  const ctx=context('EN',false,async()=>response([modelRole,bardRole]));change(named(ctx.root,'premise'),'Moon ocean');await click(ctx,'explore');
  change(named(ctx.root,'p1basis'),'BARD');assert.equal(named(ctx.root,'p1skin').value,'Architect Singer · New Saga');
  change(named(ctx.root,'p1basis'),'MONK');assert.equal(named(ctx.root,'p1skin').value,'');
  change(named(ctx.root,'p1skin'),'My personal concept');change(named(ctx.root,'p1basis'),'WIZARD');
  assert.equal(named(ctx.root,'p1skin').value,'My personal concept');
});
test('retry waiting and failure remove a previous automatic role title even for the same world',async()=>{
  let resolve;const ctx=context('EN',false,async()=>response());change(named(ctx.root,'premise'),'Moon ocean');await click(ctx,'explore');change(named(ctx.root,'p1basis'),'WIZARD');
  ctx.client.fetcher=()=>deferredReply(done=>resolve=done);const pending=click(ctx,'retry');
  canonicalSelect(ctx);noPreset(ctx);assert.equal(named(ctx.root,'p1skin').value,'');
  resolve({ok:false,status:503});await pending;canonicalSelect(ctx);noPreset(ctx);assert.equal(named(ctx.root,'p1skin').value,'');
});
for(const custom of [false,true])test('world change removes old automatic titles but preserves names and custom skin '+custom,async()=>{
  let calls=0,resolve;const ctx=context('EN',false,()=>calls++?deferredReply(done=>resolve=done):Promise.resolve(response()));
  change(named(ctx.root,'premise'),'Moon ocean');await click(ctx,'explore');change(named(ctx.root,'p1character'),'My Name');
  if(custom)change(named(ctx.root,'p1skin'),'My private concept');
  change(named(ctx.root,'premise'),'Clockwork city');const pending=click(ctx,'retry');noPreset(ctx);canonicalSelect(ctx);
  assert.equal(named(ctx.root,'p1character').value,'My Name');assert.equal(named(ctx.root,'p1skin').value,custom?'My private concept':'');
  resolve(response([fighterRole]));await pending;canonicalSelect(ctx,'p1',[fighterRole]);
  assert.equal(named(ctx.root,'p1character').value,'My Name');assert.equal(named(ctx.root,'p1skin').value,custom?'My private concept':'');change(named(ctx.root,'p1basis'),'FIGHTER');
  assert.equal(named(ctx.root,'p1skin').value,custom?'My private concept':'Clock Guard · Brass Gates');
});
for(const custom of [false,true])test('manual basis selected while waiting survives reply and gains matching skin unless custom '+custom,async()=>{
  let resolve;const ctx=context('EN',false,()=>deferredReply(done=>resolve=done));change(named(ctx.root,'premise'),'Moon ocean');const pending=click(ctx,'explore');
  change(named(ctx.root,'p1basis'),'BARD');change(named(ctx.root,'p1character'),'My Name');
  if(custom)change(named(ctx.root,'p1skin'),'My own bard');resolve(response([modelRole,bardRole]));await pending;
  canonicalSelect(ctx,'p1',[modelRole,bardRole]);assert.equal(named(ctx.root,'p1basis').value,'BARD');
  assert.equal(named(ctx.root,'p1skin').value,custom?'My own bard':'Architect Singer · New Saga');assert.equal(named(ctx.root,'p1character').value,'My Name');
});
test('manual basis absent from a partial response is retained with bare book option',async()=>{
  let resolve;const ctx=context('EN',false,()=>deferredReply(done=>resolve=done));change(named(ctx.root,'premise'),'Moon ocean');const pending=click(ctx,'explore');
  change(named(ctx.root,'p1basis'),'MONK');resolve(response());await pending;canonicalSelect(ctx,'p1',[modelRole]);
  assert.equal(named(ctx.root,'p1basis').value,'MONK');assert.equal(named(ctx.root,'p1skin').value,'');
});
test('reveal scroll occurs once for an explicit first choice without repeated redraw jumps',()=>{
  const ctx=context('EN');let scrolls=0;const frames=[];
  ctx.document.defaultView={innerHeight:844,requestAnimationFrame:fn=>frames.push(fn)};
  const create=ctx.document.createElement;ctx.document.createElement=tag=>{const node=create(tag);node.getBoundingClientRect=()=>({top:1000});node.scrollIntoView=()=>scrolls++;return node;};
  change(named(ctx.root,'premise'),'A new world');click(ctx,'manual');frames.splice(0).forEach(fn=>fn());assert.equal(scrolls,1);
  ctx.draw();frames.splice(0).forEach(fn=>fn());assert.equal(scrolls,1);
});
test('custom concept survives reply and failed retry with an explicit manual fallback',async()=>{
  let resolve;const ctx=context('RU',false,()=>deferredReply(done=>resolve=done));change(named(ctx.root,'premise'),'Мир русских былин');let pending=click(ctx,'explore');
  enterNames(ctx);change(named(ctx.root,'p1basis'),'MONK');change(named(ctx.root,'p1skin'),'Мой собственный образ');const originalBasis=named(ctx.root,'p1basis').value;
  resolve(response());await pending;assert.equal(named(ctx.root,'p1skin').value,'Мой собственный образ');assert.equal(named(ctx.root,'p1basis').value,originalBasis);
  pending=click(ctx,'retry');noPreset(ctx);resolve({ok:false,status:503});await pending;
  assert.equal(named(ctx.root,'p1skin').value,'Мой собственный образ');submit(ctx);assert.equal(ctx.sent.length,0);
  click(ctx,'manual');submit(ctx);assert.equal(ctx.sent[0].input.heroes[0].skin,'Мой собственный образ');
});
for(const outcome of ['503','cancel','local'])test(`folklore ${outcome} has no preset answer and requires manual confirmation`,async()=>{
  let resolve;const ctx=context('RU',false,()=>deferredReply(done=>resolve=done));change(named(ctx.root,'premise'),'Мир русских былин');const pending=click(ctx,'explore');
  noPreset(ctx);enterNames(ctx);change(named(ctx.root,'p1basis'),'RANGER');if(outcome==='cancel')click(ctx,'cancel');
  resolve(outcome==='503'?{ok:false,status:503}:response([modelRole],{mode:outcome==='local'?'local':'model'}));await pending;
  noPreset(ctx);canonicalSelect(ctx);submit(ctx);assert.equal(ctx.sent.length,0);click(ctx,'manual');submit(ctx);assert.equal(ctx.sent.length,1);
});
for(const when of ['after','during'])test('new seats '+when+' generation keep names and classes unassigned without explicit suggestions',async()=>{
  let resolve;const ctx=context('RU',false,()=>deferredReply(done=>resolve=done));change(named(ctx.root,'premise'),'Мир русских былин');const pending=click(ctx,'explore');
  if(when==='during')change(named(ctx.root,'count'),'4');resolve(response());await pending;if(when==='after')change(named(ctx.root,'count'),'4');
  for(const seat of ['p1','p2','p3','p4']){canonicalSelect(ctx,seat,[modelRole]);assert.equal(named(ctx.root,seat+'skin').value,'');assert.equal(named(ctx.root,seat+'character').value,'');assert.equal(named(ctx.root,seat+'basis').value,'');}
});
for(const locale of ['RU','EN'])test(`${locale} heading, book class, hook and guide follow the single basis selector`,async()=>{
  const ctx=context(locale,false,async()=>response([modelRole,bardRole]));change(named(ctx.root,'premise'),'An original world');await click(ctx,'explore');
  assert.equal(named(ctx.root,'p1basis').value,'');change(named(ctx.root,'p1basis'),'WIZARD');
  const heading=()=>byClass(ctx.root,'roster-role-title'),classLabel=()=>byClass(ctx.root,'roster-role-class');
  assert.equal(heading().textContent,'Tide Scholar · Moon Archive');
  assert.equal(classLabel().textContent,rosterWords[locale].canonicalClass+': '+words[locale].classWIZARD);
  change(named(ctx.root,'p1basis'),'BARD');assert.equal(heading().textContent,'Architect Singer · New Saga');
  assert.equal(classLabel().textContent,rosterWords[locale].canonicalClass+': '+words[locale].classBARD);
  assert.equal(byClass(ctx.root,'roster-hook').textContent,bardRole.hook);
  const skin=named(ctx.root,'p1skin');assert.equal(skin.tagName,'textarea');assert.equal(skin.maxLength,80);
  change(skin,'My personal concept');assert.equal(heading().textContent,'My personal concept');change(named(ctx.root,'p1basis'),'MONK');
  assert.equal(heading().textContent,'My personal concept');assert.equal(classLabel().textContent,rosterWords[locale].canonicalClass+': '+words[locale].classMONK);
  assert.equal(byClass(ctx.root,'roster-hook').textContent,'');
  assert.ok(named(ctx.root,'p1style'),'class guide stays present');
});
for(const from of ['RU','EN'])test(from+' locale switch invalidates old preview and late reply without inventing replacement names',async()=>{
  let resolve;const ctx=context(from,false,async()=>response());change(named(ctx.root,'premise'),'An original world');await click(ctx,'explore');enterNames(ctx);change(named(ctx.root,'p1basis'),'WIZARD');
  ctx.client.fetcher=()=>deferredReply(done=>resolve=done);const pending=click(ctx,'retry');
  ctx.state.locale=from==='RU'?'EN':'RU';ctx.draw();canonicalSelect(ctx);noPreset(ctx);
  assert.equal(named(ctx.root,'p1character').value,'Player Hero 1');assert.equal(named(ctx.root,'p1skin').value,'');
  resolve(response([bardRole]));await pending;canonicalSelect(ctx);assert.equal(named(ctx.root,'p1skin').value,'');
  submit(ctx);assert.equal(ctx.sent.length,0);click(ctx,'manual');submit(ctx);assert.equal(ctx.sent[0].input.worldTerms,undefined);
});

test('medium is sent only on request, and changing it fences a late book proposal',async()=>{
  const calls=[];let settle;
  const ctx=context('RU',false,(_url,init)=>{
    calls.push({body:JSON.parse(init.body),signal:init.signal,accept:init.headers.Accept});
    if(calls.length===1)return deferredReply(resolve=>settle=resolve);
    return response([bardRole]);
  });
  change(named(ctx.root,'premise'),'Город на острове');
  change(named(ctx.root,'sourceKind'),'BOOK');
  const pending=click(ctx,'explore');
  assert.equal(calls[0].body.sourceKind,'BOOK');
  assert.equal(calls[0].accept,'application/x-ndjson');
  change(named(ctx.root,'sourceKind'),'GAME');
  assert.equal(calls[0].signal.aborted,true);settle(response());await pending;
  assert.equal(ctx.state.creation.rosterModelReady,false);
  assert.equal(named(ctx.root,'p1basis'),undefined);
  await click(ctx,'explore');
  assert.equal(calls[1].body.sourceKind,'GAME');
  assert.equal(named(ctx.root,'p1basis').value,'');change(named(ctx.root,'p1basis'),'BARD');assert.equal(named(ctx.root,'p1skin').value,'Architect Singer · New Saga');
  assert.equal(ctx.sent.length,0);
});
test('unresolved source is not a confirmed campaign and explicit original is a fresh request',async()=>{
  const calls=[];
  const ctx=context('EN',false,async(url,init)=>{
    calls.push(JSON.parse(init.body));
    return calls.length===1?response([],{mode:'clarify',sourceStatus:'unresolved',alternatives:[{title:'Moon Archive',kind:'BOOK'}]}):response();
  });
  change(named(ctx.root,'premise'),'A city of ships');await click(ctx,'explore');
  const {creationId,...parameters}=calls[0];assert.ok(creationId);
  assert.deepEqual(parameters,{premise:'A city of ships',locale:'EN'});
  submit(ctx);assert.equal(ctx.sent.length,0);
  assert.equal(named(ctx.root,'p1basis'),undefined);await click(ctx,'original');
  assert.notEqual(calls[1].creationId,creationId);assert.equal(calls[1].original,true);assert.equal(named(ctx.root,'p1basis').value,'');change(named(ctx.root,'p1basis'),'WIZARD');assert.equal(named(ctx.root,'p1skin').value,'Tide Scholar · Moon Archive');
});

for(const finalStage of [false,true])test('phone deadline after '+(finalStage?'description work':'a stalled opening'),async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let signal,body;
  const ctx=context('EN',false,async(_url,options)=>{
    signal=options.signal;
    return new Response(new ReadableStream({start(out){body=out;}}),{headers:{'Content-Type':'application/x-ndjson'}});
  });
  change(named(ctx.root,'premise'),'The clouds carry a city');
  const pending=click(ctx,'explore');
  const frame=stage=>body.enqueue(new TextEncoder().encode(JSON.stringify({stage})+'\n'));
  frame('HEROES');
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(200000);
  if(finalStage)frame('APPEARANCES');
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(25000);
  assert.equal(signal.aborted,!finalStage);
  if(finalStage) {
    frame('APPEARANCES');
    await new Promise(resolve=>setImmediate(resolve));
    t.mock.timers.tick(120000);
    assert.ok(signal.aborted,'a repeated progress frame must never extend the total budget');
  }
  body.close();
  await pending;
  assert.equal(ctx.state.creation.worldTerms,undefined);
});

test('only a failed preview keeps its creationId, identical new worlds start independently',async()=>{
  const requests=[];
  const ctx=context('EN',false,async(_url,options)=>{
    requests.push(JSON.parse(options.body));
    return requests.length===1?{ok:false,status:503}:response([modelRole]);
  });
  change(named(ctx.root,'premise'),'A sea on the moon');
  await click(ctx,'explore');await click(ctx,'retry');await click(ctx,'retry');
  assert.equal(requests.length,3);
  assert.match(requests[0].creationId,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.deepEqual(requests[0],requests[1]);
  assert.notEqual(requests[1].creationId,requests[2].creationId);
  assert.equal(requests[1].premise,requests[2].premise);
});
