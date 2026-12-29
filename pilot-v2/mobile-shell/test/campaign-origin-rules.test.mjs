import test from 'node:test';
import assert from 'node:assert/strict';
import {originOptions} from '../src/browser/campaign-origin-rules.mjs';
import {readySheetChoices} from '../src/browser/campaign-ability-defaults.mjs';
import {abilityKeys,standardScoresFor,backgroundAbilities,abilityBonuses} from '../src/browser/campaign-ability-standard.mjs';
import {backgroundSkills,proficientSkillsFor} from '../src/browser/campaign-skill-contract.mjs';
import {characterSheet,classSkillsFor,classSkillCount,sheetInput} from '../src/browser/campaign-sheet.mjs';
import {sheetHelpText} from '../src/browser/campaign-sheet-help.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const classes=['BARBARIAN','BARD','CLERIC','DRUID','FIGHTER','MONK','PALADIN','RANGER','ROGUE','SORCERER','WARLOCK','WIZARD'];
const backgrounds=Object.keys(backgroundAbilities);
const setting=()=>({world:'An original setting',era:'An open era',principles:['Freedom'],peoples:['Delta folk','Hill towns','Coastal families','Forest settlers'],
  origins:backgrounds.map((background,index)=>({id:'origin-'+(index+1),life:'One possible training '+index,example:'Apply a learned skill '+index,background}))});
const viewFor=(basis,background)=>({phase:'PLAY',seat:'p1',sheet:null,company:{worldTerms:{locale:'EN',names:{},setting:setting()},
  heroes:[{seat:'p1',basis,originId:'origin-'+(backgrounds.indexOf(background)+1),heritage:setting().peoples[backgrounds.indexOf(background)]}]}});
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.attributes={};this.value='';}
  append(node){if(node.parent)node.parent.children=node.parent.children.filter(child=>child!==node);this.children.push(node);node.parent=this;}
  replaceChildren(){for(const node of this.children)node.parent=null;this.children=[];this.text='';}
  set textContent(value){this.replaceChildren();this.text=String(value);}
  get textContent(){return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value){this.attributes[key]=value;}
  addEventListener(key,fn){(this.listeners[key]??=[]).push(fn);}
  setCustomValidity(message){this.validationMessage=message;}
  reportValidity(){return walk(this).filter(node=>['input','select','textarea'].includes(node.tagName)&&!node.disabled)
    .every(node=>!node.validationMessage&&(!node.required||Boolean(node.value)));}
}
const walk=node=>[node,...node.children.flatMap(walk)];
const find=(root,name)=>walk(root).find(node=>node.name===name);
function change(node,value){node.value=value;node.onchange?.();for(let target=node;target;target=target.parent)for(const fn of target.listeners.change??[])fn();}
function render(view,locale,values=undefined,state={locale,sheets:values?{p1:values}:{}}){
  const parent=new Element('div'),sent=[];
  characterSheet(parent,{document:{createElement:tag=>new Element(tag)},state,client:{view},
    t:key=>{assert.ok(Object.hasOwn(words[locale],key),key);return words[locale][key];},send:(verb,input)=>sent.push({verb,input})});
  return {parent,state,values:state.sheets[view.seat],sent,form:walk(parent).find(node=>node.tagName==='form')};
}
for(const basis of classes)for(const background of backgrounds)test(`${basis}/${background} selected origin initializes real RU/EN sheet and legal skills`,()=>{
  const settingValue=setting(),options=originOptions(settingValue,basis),option=options.find(item=>item.background===background),base=standardScoresFor(basis);
  assert.deepEqual(options.map(item=>item.score),[...options].map(item=>item.score).sort((a,b)=>b-a));
  assert.deepEqual(option.skills,backgroundSkills[background]);
  assert.equal(option.people,settingValue.peoples[backgrounds.indexOf(background)]);
  assert.equal(option.primary,abilityKeys[base.indexOf(15)]);
  assert.deepEqual(abilityKeys,Object.keys(option.bonuses));
  assert.equal(Object.values(option.bonuses).reduce((a,b)=>a+b),3);
  assert.ok(abilityKeys.every(key=>!option.bonuses[key]||backgroundAbilities[background].includes(key)));
  for(const locale of ['RU','EN']){
    const view=viewFor(basis,background),{parent,values,form,sent}=render(view,locale);
    assert.equal(values.background,background);
    assert.equal(find(parent,'background').value,background);
    assert.deepEqual(values.abilityDraft.base,base);
    assert.deepEqual(abilityBonuses(values.abilityDraft,background),option.bonuses);
    assert.equal(values.classSkills.length,classSkillCount(basis));
    assert.ok(values.classSkills.every(skill=>classSkillsFor(basis).includes(skill)&&!option.skills.includes(skill)));
    assert.equal(new Set(proficientSkillsFor(values)).size,classSkillCount(basis)+2);
    assert.equal(form.reportValidity(),true);
    assert.ok(parent.textContent.includes(sheetHelpText(locale).training+': '+words[locale][background]));
    assert.ok(parent.textContent.includes(sheetHelpText(locale).originIndependent));
    assert.ok(parent.textContent.includes(option.people));
    form.onsubmit({preventDefault(){}});
    assert.equal(sent.length,1);assert.equal(sent[0].verb,'SHEET');
    assert.equal(sent[0].input.background,background);assert.deepEqual(sent[0].input.standardArray,base);
    assert.equal(Object.hasOwn(sent[0].input,'originId'),false);
  }
});
test('ranking uses mechanical keys only across renamed and reordered worlds',()=>{
  for(const basis of classes){
    const original=setting(),expected=originOptions(original,basis);
    const renamed={...original,peoples:['A','B','C','D'],origins:original.origins.map(origin=>({...origin,life:'Other life',example:'Other example'}))};
    assert.deepEqual(originOptions(renamed,basis).map(({id,score})=>({id,score})),expected.map(({id,score})=>({id,score})));
    const reversed={...original,peoples:[...original.peoples].reverse(),origins:[...original.origins].reverse()};
    assert.deepEqual(originOptions(reversed,basis).map(({id,score})=>({id,score})),expected.map(({id,score})=>({id,score})));
  }
  assert.equal(originOptions(setting(),'WIZARD')[0].background,'SAGE');
  assert.equal(originOptions(setting(),'BARBARIAN')[0].background,'SOLDIER');
  assert.equal(originOptions(setting(),'ROGUE')[0].background,'CRIMINAL');
  assert.equal(originOptions(setting(),'BARD')[0].background,'ACOLYTE');
  const tie={peoples:['one','two'],origins:[1,2].map(i=>({id:'origin-'+i,background:'SAGE'}))};
  assert.deepEqual(originOptions(tie,'WIZARD').map(item=>item.id),['origin-1','origin-2']);
});
for(const locale of ['RU','EN'])test(`${locale} background change preserves origin and manual choices across draft and confirmed readback`,()=>{
  const view=viewFor('WIZARD','SOLDIER'),rendered=render(view,locale),{parent,values,form}=rendered;
  const heroBefore=structuredClone(view.company.heroes[0]);
  change(find(parent,'background'),'SAGE');
  assert.equal(values.background,'SAGE');
  assert.ok(parent.textContent.includes(sheetHelpText(locale).originChanged));
  assert.ok(parent.textContent.includes(sheetHelpText(locale).granted+': '+backgroundSkills.SAGE.map(key=>words[locale][key]).join(', ')));
  assert.deepEqual(view.company.heroes[0],heroBefore);
  const draft=structuredClone(values),again=render(view,locale,values);
  assert.deepEqual(values,draft);assert.equal(find(again.parent,'background').value,'SAGE');
  assert.deepEqual(values.classSkills,draft.classSkills);
  form.onsubmit({preventDefault(){}});
  const saved=JSON.parse(JSON.stringify(rendered.sent[0].input));delete saved.standardArray;
  view.sheet=saved;
  const confirmed=render(view,locale),second=render(view,locale);
  assert.equal(confirmed.form,undefined);assert.deepEqual(confirmed.values,saved);assert.deepEqual(second.values,saved);
  assert.ok(confirmed.parent.textContent.includes(sheetHelpText(locale).training+': '+words[locale].SOLDIER));
  assert.ok(confirmed.parent.textContent.includes(sheetHelpText(locale).currentBackground+': '+words[locale].SAGE));
  assert.deepEqual(view.company.heroes[0],heroBefore);
});
test('absent/custom origins retain legacy defaults and two seats retain independent choices',()=>{
  assert.deepEqual(originOptions(undefined,'WIZARD'),[]);assert.deepEqual(originOptions({peoples:['A']},'WIZARD'),[]);
  for(const originId of [undefined,'unknown']){
    const view=viewFor('WIZARD','SOLDIER');view.company.heroes[0].originId=originId;
    const values={};readySheetChoices(values,'WIZARD',view,classSkillsFor('WIZARD'),2);assert.equal(values.background,'SAGE');
  }
  const view=viewFor('WIZARD','SOLDIER');
  view.company.heroes.push({seat:'p2',basis:'ROGUE',originId:'origin-2',heritage:'Hill towns'});
  const state={locale:'EN',sheets:{}};
  render(view,'EN',{},state);state.sheets.p1.background='ACOLYTE';
  view.seat='p2';render(view,'EN',{},state);assert.equal(state.sheets.p2.background,'CRIMINAL');
  view.seat='p1';render(view,'EN',{},state);assert.equal(state.sheets.p1.background,'ACOLYTE');
  assert.equal(state.sheets.p2.background,'CRIMINAL');
  const explicit={background:'SAGE',classSkills:['INVESTIGATION','RELIGION'],expertise:[]};
  readySheetChoices(explicit,'WIZARD',view,classSkillsFor('WIZARD'),2);
  assert.equal(explicit.background,'SAGE');assert.deepEqual(explicit.classSkills,['INVESTIGATION','RELIGION']);
  assert.throws(()=>originOptions(setting(),'UNKNOWN'),/UNKNOWN_CLASS/);
  assert.ok(sheetInput(explicit).standardArray);
});
