import test from 'node:test';
import assert from 'node:assert/strict';
import {characterSheet} from '../src/browser/campaign-sheet.mjs';
import {sheetHelpText,skillPurpose,abilityPurpose} from '../src/browser/campaign-sheet-help.mjs';
import {words,skills} from '../src/browser/campaign-words.mjs';

class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.listeners={};this.attributes={};this.value='';}
  append(node) {if(node.parent)node.parent.children=node.parent.children.filter(child=>child!==node);this.children.push(node);node.parent=this;}
  replaceChildren() {for(const node of this.children)node.parent=null;this.children=[];this.text='';}
  set textContent(value) {this.replaceChildren();this.text=String(value);}
  get textContent() {return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value) {this.attributes[key]=value;}
  querySelectorAll(selector) {return walk(this).filter(node=>selector.split(',').includes(node.tagName));}
  addEventListener(key,fn) {(this.listeners[key]??=[]).push(fn);}
  setCustomValidity(message) {this.validationMessage=message;}
  reportValidity() {return walk(this).filter(node=>['input','select','textarea'].includes(node.tagName)&&!node.disabled)
    .every(node=>!node.validationMessage&&(!node.required||Boolean(node.value)));}
}
const walk=node=>[node,...node.children.flatMap(walk)];
const find=(root,name)=>walk(root).find(node=>node.name===name);
const inputs=(root,name)=>walk(root).filter(node=>node.name===name);
function change(node,value) {
  if(node.type==='checkbox')node.checked=value;else node.value=value;
  node.onchange?.();
  for(let target=node;target;target=target.parent)for(const callback of target.listeners.change??[])callback();
}
function render(basis,locale,values={}) {
  const parent=new Element('div'),sent=[];
  const ctx={document:{createElement:tag=>new Element(tag)},state:{locale,sheets:{p1:values}},
    client:{view:{seat:'p1',company:{heroes:[{seat:'p1',character:'Hero',basis,skin:null}]}}},
    t:key=>{assert.ok(Object.hasOwn(words[locale],key),key);return words[locale][key];},send:(verb,input)=>sent.push({verb,input})};
  characterSheet(parent,ctx);
  return {parent,ctx,sent,form:walk(parent).find(node=>node.tagName==='form')};
}
for(const locale of ['RU','EN']) {
  test(`${locale} sheet explains every skill and ability with resolvable accessible hints`,()=>{
    const {parent,form,sent}=render('BARD',locale),help=sheetHelpText(locale);
    for(const skill of skills) {
      assert.ok(skillPurpose(skill,locale));
      const control=inputs(form,'classSkills').find(node=>node.value===skill);
      for(const id of control.attributes['aria-describedby'].split(' '))assert.ok(walk(parent).some(node=>node.id===id&&node.textContent));
    }
    for(const ability of ['strength','dexterity','constitution','intelligence','wisdom','charisma']) {
      assert.ok(abilityPurpose(ability,locale));
      assert.ok(walk(parent).find(node=>node.id===find(form,ability).attributes['aria-describedby']).textContent.includes(abilityPurpose(ability,locale)));
    }
    assert.ok(parent.textContent.includes(help.skills));
    assert.ok(parent.textContent.includes(help.intro));
    assert.deepEqual(sent,[]);
  });
  test(`${locale} selected skill consequences and background duplicate notice refresh without trapping choices`,()=>{
    const {parent,form,ctx,sent}=render('FIGHTER',locale),help=sheetHelpText(locale);
    const controls=inputs(form,'classSkills'),athletics=controls.find(node=>node.value==='ATHLETICS');
    controls.forEach(node=>change(node,false));
    assert.equal(form.reportValidity(),false);
    change(find(form,'background'),'SOLDIER');
    change(athletics,true);change(controls.find(node=>node.value==='PERCEPTION'),true);
    assert.ok(parent.textContent.includes(help.overlap+': '+words[locale].ATHLETICS));
    assert.ok(parent.textContent.includes(help.bonus+': '+words[locale].ATHLETICS+', '+words[locale].PERCEPTION));
    assert.equal(form.reportValidity(),true);
    change(find(form,'background'),'SAGE');
    assert.equal(parent.textContent.includes(help.overlap),false);
    assert.ok(parent.textContent.includes(help.granted+': '+words[locale].ARCANA+', '+words[locale].HISTORY));
    assert.deepEqual(ctx.state.sheets.p1.classSkills,['ATHLETICS','PERCEPTION']);
    assert.deepEqual(sent,[]);
  });
  test(`${locale} incompatible Monk equipment gives an actionable reason and validation clears after correction`,()=>{
    const {parent,form,sent}=render('MONK',locale),help=sheetHelpText(locale),defense=find(form,'defense');
    change(find(form,'armor'),'LEATHER');
    assert.equal(defense.validationMessage,help.armorConflict);
    assert.equal(form.reportValidity(),false);
    form.onsubmit({preventDefault(){}});assert.deepEqual(sent,[]);
    assert.ok(parent.textContent.includes(help.armorConflict));
    change(find(form,'armor'),'');
    assert.equal(defense.validationMessage,'');
    change(find(form,'shield'),true);
    assert.equal(defense.validationMessage,help.shieldConflict);
    change(defense,'STANDARD');
    assert.equal(defense.validationMessage,'');assert.equal(form.reportValidity(),true);
    form.onsubmit({preventDefault(){}});assert.equal(sent.length,1);
    assert.equal(sent[0].input.shield,true);assert.equal(sent[0].input.defense,'STANDARD');
  });
}
