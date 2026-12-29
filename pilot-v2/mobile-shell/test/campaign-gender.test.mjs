import test from 'node:test';
import assert from 'node:assert/strict';
import {commandFor,validateRecovery,validateCampaignView,CampaignClient} from '../src/browser/campaign-client.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {rosterWords} from '../src/browser/campaign-roster-words.mjs';

const operation = 'a'.repeat(32);
const company = () => ({starter:'p1',premise:'An open world',heroes:[
  {seat:'p1',character:'First',basis:'FIGHTER',skin:null},
  {seat:'p2',character:'Second',basis:'BARD',skin:null},
  {seat:'p3',character:'Third',basis:'ROGUE',skin:null},
]});
const draft = () => ({phase:'DRAFT',revision:1,seat:'p1',company:company(),world:{
  place:'Place',person:'Person',need:'Need',opening:'Opening',central:'Opportunity',side:'Another opportunity',
}});

test('hero gender preserves absence and exact selected values in commands, recovery and projections',() => {
  const input = company();
  input.heroes[0].gender = 'MALE'; input.heroes[1].gender = 'FEMALE';
  for (const verb of ['CREATE','EDIT']) {
    const command = commandFor(null,verb,input,'p1',operation);
    assert.equal(command.input,input);
    assert.equal(validateRecovery(command),command);
    assert.equal(Object.hasOwn(command.input.heroes[2],'gender'),false);
    assert.deepEqual(JSON.parse(JSON.stringify(command)).input,input);
  }
  for (const phase of ['DRAFT','PLAY','REJECTED']) {
    const view = {...draft(),phase,company:input,...(phase === 'PLAY' ? {recent:[],decisions:{}} : {})};
    assert.equal(validateCampaignView(view),view);
    assert.equal(Object.hasOwn(view.company.heroes[2],'gender'),false);
  }
});

test('legacy hero commands and projections retain the absent gender field',() => {
  const input = company(), view = draft();
  for (const verb of ['CREATE','EDIT']) {
    const command = commandFor(null,verb,input,'p1',operation);
    assert.equal(validateRecovery(command),command);
    assert.ok(command.input.heroes.every(hero => !Object.hasOwn(hero,'gender')));
  }
  assert.equal(validateCampaignView(view),view);
  assert.ok(view.company.heroes.every(hero => !Object.hasOwn(hero,'gender')));
});

for (const gender of [null,undefined,'','male','female','OTHER','MALE ',0,true,{},[]]) {
  test('hero gender rejects malformed present value '+String(gender),() => {
    const input = company(); input.heroes[1].gender = gender;
    for (const verb of ['CREATE','EDIT']) {
      assert.throws(() => commandFor(null,verb,input,'p1',operation),/INVALID_COMMAND/);
      const pending = {operation,expected:0,seat:'p1',verb,input};
      assert.throws(() => validateRecovery(pending),/INVALID_RECOVERY/);
    }
    for (const phase of ['DRAFT','PLAY','REJECTED']) {
      assert.throws(() => validateCampaignView({...draft(),phase,company:input,
        ...(phase === 'PLAY' ? {recent:[],decisions:{}} : {})}),/INVALID_RESPONSE/);
    }
  });
}

test('restored malformed hero gender is withheld from transport',async () => {
  const input = company(); input.heroes[0].gender = null;
  const saved = JSON.stringify({operation,expected:0,seat:'p1',verb:'CREATE',input});
  const sent = [];
  const client = new CampaignClient({storage:{getItem:() => saved},fetcher:async (_,request) => {
    sent.push(JSON.parse(request.body)); return {ok:true,status:200,json:async () => ({status:200,view:null})};
  }});
  assert.equal(client.storageFault,true); assert.equal(client.pending,null);
  assert.equal(await client.retry(),true); assert.deepEqual(sent,[{}]);
});

class Element {
  constructor(tag) { this.tagName=tag; this.children=[]; this.attributes={}; this.value=''; }
  append(node) { this.children.push(node); }
  replaceChildren() { this.children=[]; this.text=''; }
  set textContent(text) { this.replaceChildren(); this.text=String(text); }
  get textContent() { return (this.text ?? '')+this.children.map(node=>node.textContent).join(' '); }
  setAttribute(key,value) { this.attributes[key]=value; }
  addEventListener() {}
}
const walk = node => [node,...node.children.flatMap(walk)];
for (const locale of ['RU','EN']) test(locale+' draft shows each hero gender and refreshes after EDIT',() => {
  assert.equal(typeof rosterWords[locale].heritage,'string');assert.ok(rosterWords[locale].heritage.trim());
  const nodes = new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const view = draft(); view.company.heroes[0].gender='MALE'; view.company.heroes[1].gender='FEMALE';
  view.company.heroes[0].heritage='Mountain folk';view.company.heroes[1].heritage='River folk';
  const sent=[];
  const ctx = {document:{createElement:tag=>new Element(tag),documentElement:{},
    getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title')},
  client:{view,loaded:true},state:{locale,bookNames:true,creation:{},edits:{}},send:(...args)=>sent.push(args),draw(){}};
  const review = () => walk(nodes.get('campaign-sheet')).filter(node=>node.className==='hero-identity');
  renderCampaign(ctx);
  assert.equal(review().length,3);
  for (const [index,key] of ['MALE','FEMALE','genderUnspecified'].entries()) {
    assert.ok(review()[index].textContent.includes(view.company.heroes[index].character));
    assert.ok(review()[index].textContent.includes(rosterWords[locale].gender));
    assert.ok(review()[index].textContent.includes(rosterWords[locale][key]));
  }
  for (const index of [0,1]) {
    assert.ok(review()[index].textContent.includes(rosterWords[locale].heritage));
    assert.ok(review()[index].textContent.includes(view.company.heroes[index].heritage));
  }
  assert.equal(review()[2].textContent.includes(rosterWords[locale].heritage),false);
  ctx.client.view=structuredClone(view); ctx.client.view.revision++;
  ctx.client.view.company.heroes[0].gender='FEMALE';
  ctx.client.view.company.heroes[0].heritage='Forest folk';
  renderCampaign(ctx);
  assert.ok(review()[0].textContent.includes(rosterWords[locale].FEMALE));
  assert.ok(review()[0].textContent.includes('Forest folk'));assert.equal(review()[0].textContent.includes('Mountain folk'),false);
  assert.equal(sent.length,0);
});
