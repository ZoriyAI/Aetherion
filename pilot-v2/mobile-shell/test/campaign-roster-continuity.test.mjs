import test from 'node:test';
import assert from 'node:assert/strict';
import {creationForm,premiseForm} from '../src/browser/campaign-forms.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {rosterWords} from '../src/browser/campaign-roster-words.mjs';
import {speciesKeys} from '../src/browser/campaign-species.mjs';
import {heroGenderInput,worldLoreInput} from '../src/browser/campaign-validation.mjs';

class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.attributes={};this.value='';}
  append(node){this.children.push(node);node.parent=this;}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value){this.attributes[key]=value;}
  addEventListener(key,fn){(this.listeners[key]??=[]).push(fn);}
  setCustomValidity(value){this.validationMessage=value;}
  reportValidity(){
    const nodes=walk(this);
    return nodes.every(node=>!node.validationMessage && (!node.required || (node.type==='radio'
      ?nodes.some(other=>other.type==='radio' && other.name===node.name && other.checked):!!node.value)));
  }
}
const walk=root=>[root,...root.children.flatMap(walk)];
const named=(ctx,name)=>walk(ctx.root).find(node=>node.name===name);
const byClass=(ctx,name)=>walk(ctx.root).find(node=>node.className===name);
function change(ctx,name,value){
  const node=named(ctx,name);assert.ok(node,name);node.value=value;
  node.oninput?.();node.onchange?.();
  for(const type of ['input','change'])for(const fn of node.listeners[type]??[])fn();
}
function choose(ctx,name,value){
  const inputs=walk(ctx.root).filter(node=>node.name===name),selected=inputs.find(node=>node.value===value);
  assert.ok(selected,name+'='+value);for(const input of inputs)input.checked=input===selected;selected.onchange();
}
function click(ctx,key){
  const button=walk(ctx.root).find(node=>node.tagName==='button' && node.textContent===rosterWords[ctx.state.locale][key]);
  assert.ok(button,key);return button.onclick();
}
function origin(ctx,id){
  const button=walk(ctx.root).find(node=>node.attributes['data-origin-option']===id);
  assert.ok(button,id);button.onclick();
}
function submit(ctx){
  const before=ctx.sent.length;walk(ctx.root).find(node=>node.tagName==='form').onsubmit({preventDefault(){}});
  assert.equal(ctx.sent.length,before+1,'the form sends one command');
  const command=ctx.sent.at(-1);
  assert.equal(heroGenderInput(command.verb,command.input),true);
  assert.equal(worldLoreInput(command.verb,command.input),true);return command.input;
}
const premise='A quiet valley';
const role={basis:'BARD',title:'Valley singer',path:'Keeper of tales',hook:'Remembers the valley.'};
function terms(locale,people='Hill folk'){
  return {locale,names:{classBARD:role.title},portraits:{BARD:{path:role.path,hook:role.hook}},
    setting:{world:'Quiet valley',era:'Open age',principles:['Free choices'],peoples:[people],
      origins:[{id:'origin-1',life:'Studies the valley',example:'Recalls its history',background:'SAGE'}]},
    species:Object.fromEntries(speciesKeys.map(key=>[key,{title:key,description:'A world species'}]))};
}
function company(locale,identity={species:'ELF',elvenLineage:'WOOD',originId:'origin-1',heritage:'Hill folk'}){
  return {premise,starter:'p1',worldTerms:terms(locale),heroes:[{seat:'p1',character:'Existing hero',basis:'BARD',
    skin:role.title+' · '+role.path,...identity}]};
}
function context(locale,editing=false,saved=undefined){
  const state={locale,creation:{},edits:{}},sent=[];
  const ctx={state,sent,document:{createElement:tag=>new Element(tag)},t:key=>words[state.locale][key]??key,
    client:{view:editing?{company:saved??company(locale)}:null},send:(verb,input)=>sent.push({verb,input})};
  ctx.client.fetcher=async()=>({ok:true,json:async()=>({mode:'model',sourceStatus:'online',roles:[role],worldTerms:terms(state.locale)})});
  ctx.draw=()=>{ctx.root=new Element('div');(editing?premiseForm:creationForm)(ctx.root,ctx);};
  ctx.draw();return ctx;
}
async function generated(ctx){change(ctx,'premise',premise);await click(ctx,'explore');change(ctx,'p1character','Chosen hero');change(ctx,'p1basis','BARD');}

for(const locale of ['RU','EN']){
  test(locale+' manual CREATE has an explicit editable Human choice without world prototypes',()=>{
    const ctx=context(locale);change(ctx,'premise',premise);click(ctx,'manual');change(ctx,'p1character','Chosen hero');change(ctx,'p1basis','FIGHTER');
    assert.equal(ctx.state.creation.p1species,'HUMAN');
    assert.equal(submit(ctx).heroes[0].species,'HUMAN');
    choose(ctx,'p1species','ELF');choose(ctx,'p1elvenLineage','WOOD');
    assert.deepEqual(submit(ctx).heroes[0],{seat:'p1',character:ctx.state.creation.p1character,basis:'FIGHTER',skin:null,
      species:'ELF',elvenLineage:'WOOD'});
    assert.equal(ctx.sent.at(-1).input.worldTerms,undefined);
  });
  test(locale+' legacy EDIT does not assign a species until the player chooses one',()=>{
    const ctx=context(locale,true,{premise,starter:'p1',heroes:[{seat:'p1',character:'Legacy hero',basis:'BARD',skin:null}]});
    assert.equal(submit(ctx).heroes[0].species,undefined);
    choose(ctx,'p1species','GOLIATH');assert.equal(submit(ctx).heroes[0].species,'GOLIATH');
    choose(ctx,'p1species','');assert.equal(submit(ctx).heroes[0].species,undefined);
  });
  for(const editing of [false,true])test(locale+' '+(editing?'EDIT':'CREATE')+' retains typed identity across retry and locale changes',async()=>{
    const ctx=context(locale,editing);if(!editing)await generated(ctx);
    choose(ctx,'p1species','ELF');choose(ctx,'p1elvenLineage','WOOD');origin(ctx,'origin-1');
    await click(ctx,editing?'explore':'retry');
    let input=submit(ctx);assert.equal(input.heroes[0].species,'ELF');assert.equal(input.heroes[0].elvenLineage,'WOOD');
    assert.equal(input.heroes[0].originId,'origin-1');
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();
    click(ctx,'manual');
    input=submit(ctx);assert.equal(input.heroes[0].species,'ELF');assert.equal(input.heroes[0].elvenLineage,'WOOD');
    assert.equal(input.heroes[0].originId,'origin-1');assert.equal(input.heroes[0].heritage,'Hill folk');
  });
  test(locale+' saved origin survives a direct locale switch before any preview',()=>{
    const ctx=context(locale,true);ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();
    const input=submit(ctx);assert.equal(input.heroes[0].originId,'origin-1');assert.equal(input.worldTerms,undefined);
  });
  for(const editing of [false,true])test(locale+' '+(editing?'EDIT':'CREATE')+' detaches old origins when the actual premise changes',async()=>{
    const ctx=context(locale,editing);if(!editing)await generated(ctx);
    choose(ctx,'p1species','ELF');choose(ctx,'p1elvenLineage','WOOD');origin(ctx,'origin-1');
    change(ctx,'premise','A different ocean');
    if(!editing)click(ctx,'manual');
    let input=submit(ctx);assert.equal(input.heroes[0].originId,undefined);assert.equal(input.heroes[0].heritage,undefined);
    assert.equal(input.heroes[0].species,'ELF');assert.equal(input.heroes[0].elvenLineage,'WOOD');
    assert.equal(input.worldTerms,editing?null:undefined);
    ctx.client.fetcher=async()=>({ok:true,json:async()=>({mode:'model',sourceStatus:'online',roles:[role],worldTerms:terms(locale,'Ocean folk')})});
    await click(ctx,editing?'explore':'retry');input=submit(ctx);
    assert.equal(input.heroes[0].heritage,'Ocean folk');assert.equal(input.heroes[0].originId,'origin-1');
  });
  test(locale+' EDIT restores species, origin and portrait-only hook after discarding a changed draft',async()=>{
    const ctx=context(locale,true);assert.equal(byClass(ctx,'roster-hook').textContent,role.hook);
    assert.equal(ctx.state.edits.p1skinEdited,false);
    change(ctx,'p1skin','My own singer');assert.equal(byClass(ctx,'roster-hook').textContent,'');
    choose(ctx,'p1species','GOLIATH');origin(ctx,'custom');change(ctx,'p1heritage','My homeland');
    change(ctx,'premise','Another world');ctx.client.fetcher=async()=>{throw Error('offline');};await click(ctx,'explore');
    click(ctx,'undo');assert.equal(byClass(ctx,'roster-hook').textContent,role.hook);
    const input=submit(ctx);assert.deepEqual(input.heroes[0],company(locale).heroes[0]);
    assert.equal(input.worldTerms,undefined);
  });
  test(locale+' EDIT keeps a genuinely custom saved concept separate from prototype narration',()=>{
    const saved=company(locale);saved.heroes[0].skin='My personal singer';
    const ctx=context(locale,true,saved);assert.equal(byClass(ctx,'roster-hook').textContent,'');
    click(ctx,'undo');assert.equal(byClass(ctx,'roster-hook').textContent,'');
    assert.equal(submit(ctx).heroes[0].skin,'My personal singer');
  });
}
