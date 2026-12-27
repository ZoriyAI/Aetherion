import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCampaignView} from '../src/browser/campaign-client.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {words} from '../src/browser/campaign-words.mjs';

const sheet = {strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,
  classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const card = (id = 'weapon:dagger') => ({id,source:'catalog-v2',edition:'srd-2024',usage:'ADVISORY',
  ru:{name:'Кинжал <b>справка</b>',description:'Текст справки <img src=x onerror=alert(1)> & описание.'},
  en:{name:'Dagger <b>reference</b>',description:'Reference text <img src=x onerror=alert(1)> & description.'}});
const base = () => ({phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'Fixture world',heroes:[
  {seat:'p1',character:'Hero',basis:'FIGHTER'},{seat:'p2',character:'Ally',basis:'WIZARD'}]},
  world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},sheet,
  weaponOptions:[{id:'weapon:dagger',finesse:true}],equippedWeapon:{id:'weapon:dagger',ability:'DEX',instanceId:'hero-dagger'},
  spellOptions:[],selectedSpells:['spell:healing-word','spell:fire-bolt'],preparedCureWounds:true});
const invalid = view => assert.throws(() => validateCampaignView(view),/INVALID_RESPONSE/);

test('reference cards are optional and admit only current sheet weapon, selected spells and prepared Cure Wounds',() => {
  for (const view of [base(),{...base(),sheet:undefined,selectedSpells:[]},{phase:'HANDOFF',revision:6,seat:'p2'}]) {
    assert.equal(validateCampaignView(view),view);
  }
  const view = {...base(),referenceCards:['weapon:dagger','spell:healing-word','spell:fire-bolt','spell:cure-wounds'].map(card)};
  assert.equal(validateCampaignView(view),view);
  assert.equal(validateCampaignView({...base(),referenceCards:[card()]}).referenceCards.length,1);
  for (const referenceCards of [undefined,null,{},[],[card(),card()]]) {
    invalid({...base(),referenceCards});
  }
  const selectedSpells=['spell:light','spell:fire-bolt','spell:healing-word','spell:cure-wounds','spell:bless'];
  invalid({...base(),selectedSpells,referenceCards:selectedSpells.map(card)});
  invalid({...base(),sheet:null,referenceCards:[card()]});
  for (const phase of ['DRAFT','REJECTED','HANDOFF']) invalid({...base(),phase,referenceCards:[card()]});
  invalid({phase:'HANDOFF',revision:6,seat:'p2',referenceCards:[card()]});
});

test('reference identities cannot expose unselected weapons, spells, monsters, other seats or prepared-only Cure Wounds',() => {
  for (const id of ['weapon:longsword','spell:light','monster:goblin','p2','weapon:Dagger','Dagger']) {
    invalid({...base(),referenceCards:[card(id)]});
  }
  invalid({...base(),preparedCureWounds:false,referenceCards:[card('spell:cure-wounds')]});
  const view = base(); delete view.preparedCureWounds;
  invalid({...view,referenceCards:[card('spell:cure-wounds')]});
  invalid({...base(),equippedWeapon:null,referenceCards:[card()]});
  invalid({...base(),selectedSpells:[],referenceCards:[card('spell:fire-bolt')]});
});

test('reference cards use closed bilingual shapes, exact provenance and bounded UTF-16 text',() => {
  const valid = card();
  for (const key of Object.keys(valid)) {const altered={...valid};delete altered[key];invalid({...base(),referenceCards:[altered]});}
  for (const patch of [{source:'remote'},{edition:'srd-2014'},{usage:'EXECUTABLE'},{hp:10},{id:null},{ru:null},{en:[]},
    {ru:{...valid.ru,secret:'hidden'}},{en:{name:valid.en.name}},{ru:{description:valid.ru.description}}]) {
    invalid({...base(),referenceCards:[{...valid,...patch}]});
  }
  for (const locale of ['ru','en']) for (const key of ['name','description']) {
    const limit=key==='name'?120:1200;
    for (const value of ['', '   ', null, 4, 'x'.repeat(limit+1), '😀'.repeat(limit/2)+'x']) {
      invalid({...base(),referenceCards:[{...valid,[locale]:{...valid[locale],[key]:value}}]});
    }
    assert.equal(validateCampaignView({...base(),referenceCards:[{...valid,[locale]:{...valid[locale],[key]:'😀'.repeat(limit/2)}}]}).phase,'PLAY');
  }
  invalid({...base(),referenceCards:[null]}); invalid({...base(),referenceCards:[[]]});
});

class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.attributes={};this.value='';this.listeners={};}
  append(node) {this.children.push(node);node.parent=this;}
  replaceChildren() {this.children=[];this.text='';}
  set textContent(value) {this.replaceChildren();this.text=String(value);}
  get textContent() {return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value) {this.attributes[key]=value;}
  addEventListener(key,fn) {(this.listeners[key]??=[]).push(fn);}
  setCustomValidity(value) {this.validationMessage=value;}
}
const walk = node => [node,...node.children.flatMap(walk)];
function context(view,locale) {
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title')};
  const sent=[],ctx={document,nodes,client:{view,loaded:true},state:{locale,sheets:{},speech:{},transfer:{},activityForm:{}},
    send:(verb,input={})=>sent.push({verb,input}),sent};
  ctx.draw=()=>renderCampaign(ctx);return ctx;
}
for (const locale of ['RU','EN']) test(locale+' sheet reference renders localized plain text disclosures with no commands, storage or handoff residue',() => {
  const referenceCards=[card(),card('spell:fire-bolt')],view={...base(),referenceCards};
  const ctx=context(validateCampaignView(view),locale);ctx.draw();
  const root=ctx.nodes.get('campaign-sheet'),translated=card()[locale.toLowerCase()];
  const disclosure=walk(root).find(node=>node.tagName==='details'&&node.children[0]?.textContent===words[locale].referenceCards);
  assert.ok(disclosure);assert.notEqual(disclosure.open,true);
  assert.equal(disclosure.children[0].tagName,'summary');
  assert.ok(disclosure.textContent.includes(words[locale].referenceHelp));
  assert.equal(disclosure.children.filter(node=>node.tagName==='details').length,2);
  assert.ok(disclosure.textContent.includes(translated.name));assert.ok(disclosure.textContent.includes(translated.description));
  assert.equal(walk(disclosure).some(node=>['img','b','script','a','button','input'].includes(node.tagName)),false);
  assert.deepEqual(ctx.sent,[]);assert.equal(Object.hasOwn(ctx.state,'referenceCards'),false);
  assert.equal(Object.hasOwn(ctx.state.sheets.p1,'referenceCards'),false);
  ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();
  const changed=card()[ctx.state.locale.toLowerCase()];assert.ok(root.textContent.includes(changed.description));
  assert.equal(root.textContent.includes(translated.description),false);assert.deepEqual(ctx.sent,[]);
  ctx.client.view={phase:'HANDOFF',revision:6,seat:'p2'};ctx.draw();
  assert.equal(root.textContent.includes(changed.description),false);
  assert.equal(walk(root).some(node=>node.tagName==='details'),false);
  ctx.client.view={...base(),seat:'p2'};ctx.draw();
  assert.equal(root.textContent.includes(changed.description),false);
  assert.equal(root.textContent.includes(words[ctx.state.locale].referenceCards),false);
  assert.deepEqual(ctx.sent,[]);
});

test('mastery names agree with the exact RU and EN text of each playable weapon', async () => {
  const {DatabaseSync} = await import('node:sqlite');
  const {gearWords} = await import('../src/browser/campaign-gear-words.mjs');
  const data = name => new DatabaseSync(new URL('../../data/'+name+'.sqlite', import.meta.url),{readOnly:true});
  const rules = data('catalog-v2'), text = data('catalog-text-v1');
  try {
    const rows = rules.prepare(`SELECT entity_id, mastery FROM catalog_entities JOIN mech_equipment USING(entity_id)
      WHERE admission='accepted' AND catalog_entities.domain='weapon' AND category IN ('simple_melee','martial_melee')
      AND NOT EXISTS (SELECT 1 FROM json_each(properties_json) WHERE value IN ('reach','two-handed'))`).all();
    assert.equal(rows.length,19);
    const title = text.prepare(`SELECT t.description FROM prototype p JOIN prototype_text t ON t.prototype_id=p.id
      JOIN language l ON l.id=t.language_id WHERE p.catalog_key=? AND l.code=?`);
    for (const {entity_id:id, mastery} of rows) {
      for (const lang of ['RU','EN']) {
        const term = gearWords[lang][mastery.toUpperCase()];
        const description = title.get(id,lang).description;
        assert.ok(description.endsWith((lang==='RU' ? 'Мастерство — '+term : 'Mastery: '+term.toLowerCase())+'.'),id+' '+lang);
      }
    }
  } finally {
    rules.close();
    text.close();
  }
});
