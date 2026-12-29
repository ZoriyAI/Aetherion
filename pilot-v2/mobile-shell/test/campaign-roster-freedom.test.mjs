import test from 'node:test';
import assert from 'node:assert/strict';
import {creationForm} from '../src/browser/campaign-forms.mjs';
import {classes,words} from '../src/browser/campaign-words.mjs';
import {rosterWords} from '../src/browser/campaign-roster-words.mjs';

class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.attributes={};this.value='';}
  append(node){this.children.push(node);node.parent=this;}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value){this.attributes[key]=value;}
  addEventListener(key,fn){(this.listeners[key]??=[]).push(fn);}
  setCustomValidity(value){this.validationMessage=value;}
  reportValidity(){return walk(this).every(node=>!node.validationMessage&&(!node.required||!!node.value));}
}
const walk=root=>[root,...root.children.flatMap(walk)];
const field=(ctx,name)=>walk(ctx.root).find(node=>node.name===name);
function change(ctx,name,value){const node=field(ctx,name);node.value=value;node.oninput?.();node.onchange?.();for(const type of ['input','change'])for(const fn of node.listeners[type]??[])fn();}
function click(ctx,key){return walk(ctx.root).find(node=>node.tagName==='button'&&node.textContent===rosterWords[ctx.state.locale][key]).onclick();}
function submit(ctx){walk(ctx.root).find(node=>node.tagName==='form').onsubmit({preventDefault(){}});}
const roles=classes.map(basis=>({basis,title:'World '+basis,path:'A freely chosen life',hook:'One possibility in this world.'}));
function context(locale,result){
  const state={locale,creation:{},edits:{}},sent=[];
  const ctx={state,sent,document:{createElement:tag=>new Element(tag)},t:key=>words[locale][key]??key,
    client:{fetcher:async()=>({ok:true,json:async()=>({mode:'model',roles,sourceStatus:'offline',...result})})},
    send:(...input)=>sent.push(input)};
  ctx.draw=()=>{ctx.root=new Element('div');creationForm(ctx.root,ctx);};ctx.draw();return ctx;
}

for(const locale of ['RU','EN']){
  test(locale+' 1–4 manual heroes begin without assigned names or classes and validate before CREATE',()=>{
    for(const count of [1,2,3,4]){
      const ctx=context(locale);change(ctx,'premise','A freely imagined world');change(ctx,'count',String(count));click(ctx,'manual');
      for(let i=1;i<=count;i++){
        const seat='p'+i;assert.equal(field(ctx,seat+'character').value,'');assert.ok(field(ctx,seat+'character').placeholder);
        assert.equal(field(ctx,seat+'basis').value,'');
        assert.deepEqual(field(ctx,seat+'basis').children.filter(node=>node.value).map(node=>node.value),classes);
      }
      submit(ctx);assert.equal(ctx.sent.length,0);
      for(let i=1;i<=count;i++){change(ctx,'p'+i+'character','Chosen hero '+i);change(ctx,'p'+i+'basis','DRUID');}
      submit(ctx);assert.equal(ctx.sent.length,1);assert.equal(ctx.sent[0][1].heroes.length,count);
      change(ctx,'p1character','   ');submit(ctx);assert.equal(ctx.sent.length,1,'whitespace is not an accepted name');
    }
  });
  test(locale+' returned roles without explicit class preferences never allocate classes by seat',async()=>{
    const ctx=context(locale);change(ctx,'premise','Any world');change(ctx,'count','4');await click(ctx,'explore');
    for(const seat of ['p1','p2','p3','p4']){
      assert.equal(field(ctx,seat+'character').value,'');assert.equal(field(ctx,seat+'basis').value,'');assert.equal(field(ctx,seat+'skin').value,'');
    }
    change(ctx,'p2basis','MONK');ctx.draw();assert.equal(field(ctx,'p2basis').value,'MONK');
  });
  test(locale+' valid Architect names and explicit class preferences survive while invalid or missing names stay empty',async()=>{
    const ctx=context(locale,{givenNames:{MALE:['One','Two','Three','Four'],FEMALE:['First','Second','Third','Fourth']},suggestedClasses:['DRUID','MONK','ROGUE','WARLOCK']});
    change(ctx,'premise','Any world');change(ctx,'count','4');await click(ctx,'explore');
    for(const [i,name] of ['One','Second','Three','Fourth'].entries()){
      assert.equal(field(ctx,'p'+(i+1)+'character').value,name);
      assert.equal(field(ctx,'p'+(i+1)+'basis').value,['DRUID','MONK','ROGUE','WARLOCK'][i]);
    }
    change(ctx,'p1character','My own name');change(ctx,'p1basis','PALADIN');await click(ctx,'retry');
    assert.equal(field(ctx,'p1character').value,'My own name');assert.equal(field(ctx,'p1basis').value,'PALADIN');
    const invalid=context(locale,{givenNames:{MALE:['123'],FEMALE:[]}});change(invalid,'premise','Any world');await click(invalid,'explore');
    assert.equal(field(invalid,'p1character').value,'');
  });
}
