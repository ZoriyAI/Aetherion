import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSpeciesPicker,speciesSummary,speciesBaseSpeed,speciesKeys,speciesWords} from '../src/browser/campaign-species.mjs';
import {formKit} from '../src/browser/campaign-forms.mjs';
import {activity,rally} from '../src/browser/campaign-combat.mjs';
import {characterSheet} from '../src/browser/campaign-sheet.mjs';
import {words} from '../src/browser/campaign-words.mjs';

class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.value='';this.attributes={};this.listeners={};}
  append(node){this.children.push(node);node.parent=this;}
  set textContent(value){this.children=[];this.text=String(value);}
  get textContent(){return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value){this.attributes[key]=value;}
  addEventListener(key,fn){(this.listeners[key]??=[]).push(fn);}
  setCustomValidity(value){this.validationMessage=value;}
  reportValidity(){
    const all=walk(this);
    return all.every(node=>!node.validationMessage && (!node.required ||
      (node.type==='radio'?all.some(other=>other.type==='radio'&&other.name===node.name&&other.checked):!!node.value)));
  }
}
const walk=node=>[node,...node.children.flatMap(walk)];
const controls=(node,name)=>walk(node).filter(child=>child.name===name);
const choose=(root,name,value)=>{
  const inputs=controls(root,name),selected=inputs.find(node=>node.value===value);assert.ok(selected,name+' '+value);
  for(const input of inputs)input.checked=input===selected;selected.onchange();return selected;
};
function picker(locale='RU',editing=false,extra={},withTerms=true){
  const root=new Element('form'),values={p1character:'Elf Wood',p1basis:'WIZARD',p1heritage:'Dwarf',...extra};
  const t=key=>words[locale][key]??key,kit=formKit({createElement:tag=>new Element(tag)},t,values);
  const terms=withTerms?{locale,species:Object.fromEntries(speciesKeys.map((id,i)=>[id,{title:'World '+i,description:'Life '+i}]))}:undefined;
  let edits=0;const component=buildSpeciesPicker(root,{kit,values,seat:'p1',locale,terms,editing,edited:()=>edits++});
  return {root,values,terms,kit,component,get edits(){return edits;}};
}
for(const locale of ['RU','EN']){
  test(locale+' one compact picker has intelligible typed species with an editable default and no name inference',()=>{
    const ctx=picker(locale),copy=speciesWords[locale];
    assert.equal(ctx.values.p1species,'HUMAN');assert.equal(ctx.values.p1elvenLineage,undefined);
    assert.equal(ctx.edits,0);assert.ok(ctx.root.reportValidity());
    assert.deepEqual(controls(ctx.root,'p1species').map(input=>input.value),speciesKeys);
    assert.equal(walk(ctx.root).filter(node=>node.tagName==='input'&&node.type!=='radio').length,0);
    assert.equal(walk(ctx.root).filter(node=>node.tagName==='details').length,1);
    assert.equal(walk(ctx.root).find(node=>node.className==='species-current').parent,ctx.component.panel);
    for(const id of speciesKeys){
      assert.ok(ctx.root.textContent.includes(copy.names[id]));assert.ok(ctx.root.textContent.includes(ctx.terms.species[id].title));
      assert.ok(ctx.root.textContent.includes(ctx.terms.species[id].description));
      const control=choose(ctx.root,'p1species',id);assert.equal(control.parent.tagName,'label');
      assert.equal(ctx.values.p1species,id);assert.ok(ctx.root.reportValidity());
      if(id==='ELF')assert.equal(ctx.values.p1elvenLineage,'HIGH');else assert.equal(ctx.values.p1elvenLineage,undefined);
    }
    assert.equal(ctx.edits,speciesKeys.length);assert.equal(ctx.values.p1character,'Elf Wood');assert.equal(ctx.values.p1heritage,'Dwarf');
    assert.equal(ctx.values.p1basis,'WIZARD');assert.ok(ctx.root.textContent.includes(copy.boundary));
  });
  test(locale+' elven lineage updates Speed and disappears cleanly for other species',()=>{
    const ctx=picker(locale),copy=speciesWords[locale];choose(ctx.root,'p1species','ELF');
    assert.deepEqual(controls(ctx.root,'p1elvenLineage').map(input=>input.value),['DROW','HIGH','WOOD']);
    for(const id of ['DROW','HIGH','WOOD']){
      choose(ctx.root,'p1elvenLineage',id);assert.equal(ctx.values.p1elvenLineage,id);assert.ok(ctx.root.reportValidity());
      assert.equal(speciesBaseSpeed({species:'ELF',elvenLineage:id}),id==='WOOD'?35:30);
      assert.ok(walk(ctx.root).find(node=>node.className==='species-impact').textContent.includes(id==='WOOD'?'35':'30'));
      assert.ok(speciesSummary({species:'ELF',elvenLineage:id},ctx.terms,locale).includes(copy.lineages[id]));
    }
    choose(ctx.root,'p1species','DWARF');assert.equal(ctx.values.p1elvenLineage,undefined);
    assert.equal(controls(ctx.root,'p1elvenLineage').length,0);assert.ok(ctx.root.textContent.includes(copy.dwarfHp));
  });
  test(locale+' legacy edit remains opt-in and returning to no species keeps the sheet valid',()=>{
    const ctx=picker(locale,true);assert.equal(ctx.values.p1species,undefined);assert.ok(ctx.root.reportValidity());
    assert.equal(speciesSummary({},ctx.terms,locale),'');assert.equal(speciesBaseSpeed({}),null);
    choose(ctx.root,'p1species','ELF');choose(ctx.root,'p1elvenLineage','WOOD');
    choose(ctx.root,'p1species','');assert.ok(ctx.root.reportValidity());assert.equal(ctx.values.p1elvenLineage,undefined);
    assert.equal(controls(ctx.root,'p1species').filter(node=>node.checked).length,1);
    assert.equal(controls(ctx.root,'p1species').find(node=>node.checked).value,'');
  });
  test(locale+' local descriptions and names are presentation only; stale locales use the book label',()=>{
    const ctx=picker(locale),hero={species:'GOLIATH',character:'Human'};
    assert.equal(speciesBaseSpeed(hero),35);
    assert.equal(speciesSummary(hero,{...ctx.terms,locale:locale==='RU'?'EN':'RU'},locale),speciesWords[locale].names.GOLIATH);
    assert.equal(speciesBaseSpeed({species:'HUMAN',character:'Goliath Wood Elf',heritage:'GOLIATH'}),30);
    const second=buildSpeciesPicker(ctx.root,{kit:ctx.kit,values:ctx.values,seat:'p2',locale});
    assert.equal(ctx.values.p2species,'HUMAN');choose(ctx.root,'p1species','GOLIATH');
    assert.equal(ctx.values.p2species,'HUMAN');assert.ok(second.panel);
  });
}
function combatContext(locale,hero){
  const values={},root=new Element('div'),actions=new Element('div'),sent=[];
  const t=key=>{assert.ok(words[locale][key],key);return words[locale][key];};
  const kit=formKit({createElement:tag=>new Element(tag)},t,values);
  const env={...kit,t,document:{createElement:tag=>new Element(tag)},state:{activityForm:values},actions,
    client:{view:{seat:'p1',company:{heroes:[{seat:'p1',character:'Hero',basis:'FIGHTER',...hero}]},
      world:{person:'Keeper'},activity:{kind:'DUEL'},rally:{starter:'p1',opponents:['Keeper']}}},
    send:(verb,input)=>sent.push({verb,input})};
  return {env,root,sent,values};
}
for(const locale of ['RU','EN'])for(const hero of [{species:'AASIMAR'},{species:'HUMAN'},{species:'GOLIATH'},
  {species:'ELF',elvenLineage:'DROW'},{species:'ELF',elvenLineage:'HIGH'},{species:'ELF',elvenLineage:'WOOD'},{}]){
  for(const mode of ['activity','rally'])test(locale+' '+mode+' sends authoritative typed base Speed '+JSON.stringify(hero),()=>{
    const ctx=combatContext(locale,hero);ctx.values.speed='35';(mode==='activity'?activity:rally)(ctx.root,ctx.env);
    const speed=speciesBaseSpeed(hero),select=controls(ctx.root,'speed')[0];
    if(speed===null){assert.ok(select);assert.equal(select.tagName,'select');select.value='30';select.onchange();}
    else {assert.equal(select,undefined);assert.ok(ctx.root.textContent.includes(words[locale].speedAutomatic));}
    const form=walk(ctx.root).find(node=>node.tagName==='form');form.onsubmit({preventDefault(){}});
    assert.deepEqual(ctx.sent,[{verb:'CONFIRM',input:{...(mode==='rally'?{join:true}:{}),speed:speed??30}}]);
  });
}
for(const locale of ['RU','EN'])test(locale+' confirmed sheet shows local species and active effects without changing saved choices',()=>{
  const root=new Element('div'),sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,
    classSkills:['ATHLETICS','PERCEPTION'],background:'SOLDIER',expertise:[],armor:null,shield:false,defense:'ARMOR',order:'NONE'};
  const hero={seat:'p1',character:'Hero',basis:'FIGHTER',species:'DWARF'},ctx=picker(locale);
  const view={seat:'p1',company:{heroes:[hero],worldTerms:ctx.terms},sheet};const before=structuredClone(view);
  characterSheet(root,{client:{view},state:{locale,sheets:{}},t:key=>words[locale][key]??key,
    document:{createElement:tag=>new Element(tag)}});
  assert.ok(root.textContent.includes(speciesSummary(hero,ctx.terms,locale)));
  assert.ok(root.textContent.includes(speciesWords[locale].dwarfHp));assert.deepEqual(view,before);
});

for(const locale of ['RU','EN']){
  test(locale+' manual picker without AI terms explains all ten canonical species and applied mechanics',()=>{
    const ctx=picker(locale,false,{},false),copy=speciesWords[locale];
    assert.equal(ctx.terms,undefined);assert.equal(ctx.values.p1species,'HUMAN');
    assert.deepEqual(controls(ctx.root,'p1species').map(node=>node.value),speciesKeys);
    for(const id of speciesKeys){
      const input=controls(ctx.root,'p1species').find(node=>node.value===id),label=input.parent;
      assert.ok(label.textContent.includes(copy.names[id]));assert.ok(label.textContent.includes(copy.descriptions[id]));
      assert.ok(label.textContent.includes(copy.speed));
      choose(ctx.root,'p1species',id);assert.ok(ctx.root.reportValidity());
      assert.ok(ctx.root.textContent.includes(copy.boundary));
      const speed=speciesBaseSpeed({species:id,elvenLineage:ctx.values.p1elvenLineage});
      assert.ok(walk(ctx.root).find(node=>node.className==='species-impact').textContent.includes(String(speed)));
      if(id==='DWARF')assert.ok(label.textContent.includes(copy.dwarfHp));
    }
    choose(ctx.root,'p1species','ELF');
    for(const id of ['DROW','HIGH','WOOD']){
      const input=choose(ctx.root,'p1elvenLineage',id);
      assert.ok(input.parent.textContent.includes(copy.lineages[id]));
      assert.ok(input.parent.textContent.includes(id==='WOOD'?'35':'30'));
    }
    assert.equal(ctx.values.p1heritage,'Dwarf');assert.equal(ctx.values.p1basis,'WIZARD');
  });
  test(locale+' absent terms preserve saved typed choice and untouched legacy identity when the picker refreshes',()=>{
    const saved=picker(locale,true,{p1species:'ELF',p1elvenLineage:'WOOD'},false);
    saved.component.refresh();assert.equal(saved.values.p1species,'ELF');assert.equal(saved.values.p1elvenLineage,'WOOD');
    assert.ok(saved.root.textContent.includes(speciesWords[locale].lineages.WOOD));assert.equal(saved.edits,0);
    const legacy=picker(locale,true,{},false),before=structuredClone(legacy.values);
    legacy.component.refresh();assert.deepEqual(legacy.values,before);
    assert.equal(Object.hasOwn(legacy.values,'p1species'),false);assert.equal(Object.hasOwn(legacy.values,'p1elvenLineage'),false);
  });
}
