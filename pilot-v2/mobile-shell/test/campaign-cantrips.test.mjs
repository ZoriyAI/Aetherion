import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView} from '../src/browser/campaign-client.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {spellHandsWarning} from '../src/browser/campaign-gear.mjs';
import {termKey,vocabulary,worldLabel,worldBookEntries} from '../src/browser/campaign-world-terms.mjs';
import {targetedSpellIds} from '../src/browser/campaign-spellwords.mjs';
import {fifthView} from './fixtures/fifth-growth-view.mjs';
import {words} from '../src/browser/campaign-words.mjs';

const choices = [
  ['spell:eldritch-blast','ELDRITCH_BLAST','Потусторонний разряд','Eldritch Blast'],
  ['spell:poison-spray','POISON_SPRAY','Ядовитые брызги','Poison Spray'],
  ['spell:sacred-flame','SACRED_FLAME','Священное пламя','Sacred Flame'],
  ['spell:ray-of-frost','RAY_OF_FROST','Луч холода','Ray of Frost'],
  ['spell:shocking-grasp','SHOCKING_GRASP','Электрошок','Shocking Grasp'],
];
const sheet = {strength:10,dexterity:14,constitution:13,intelligence:12,wisdom:16,charisma:8,
  classSkills:['MEDICINE','PERSUASION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'THAUMATURGE'};
const runtime = {currentHp:11,maxHp:11,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],exhaustion:0,
  slots:[{circle:1,used:0,maximum:2,shortRestRecovery:0}],concentration:null,
  resources:[{pool:'ACTION',left:1,maximum:1}],movementLeft:30,availableHitDice:[8],lastLongRest:null};
const base = () => ({phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'Fixture world',heroes:[
  {seat:'p1',character:'Caster',basis:'CLERIC'},{seat:'p2',character:'Ally',basis:'WARLOCK'}]},
  world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
const battle = () => ({...base(),sheet,runtime:structuredClone(runtime),spellOptions:[],selectedSpells:[choices[2][0]],battle:{
  next:'p1',reaction:false,ended:false,round:1,distance:30,canAct:true,canMove:true,hit:null,damage:null,dice:[],
  person:'Keeper',acting:'p1',members:[{id:'p1',name:'Caster',x:0,y:0,down:false},
    {id:'resident:opening',name:'Keeper',x:30,y:0,down:false}],legal:['SACRED_FLAME:resident:opening','END_TURN']}});
const saved = patch => {
  const view=battle();view.battle={...view.battle,damage:6,dice:[4,6],legal:['END_TURN'],
    spellSave:{target:'resident:opening',ability:'DEX',dc:13,success:false,automaticFailure:false},...patch};return view;
};
const invalid = view => assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);

test('targeted orders accept admitted cantrips with exact projected target identity',()=>{
  for(const [,action] of choices) {
    const view=battle(),order=action+':resident:opening';view.battle.legal=[order];
    assert.equal(validateCampaignView(view),view);
    assert.deepEqual(commandFor(view,'BATTLE',{order},null,'a'.repeat(32)).input,{order});
    for(const suffix of ['',':','resident:second','resident:opening:extra']) {
      invalid({...view,battle:{...view.battle,legal:[action+(suffix.startsWith(':')?suffix:':'+suffix)]}});
    }
  }
});
test('spellSave is optional for legacy battles and preserves success, failure and automatic failure',()=>{
  const legacy=battle();legacy.battle.legal=['END_TURN'];assert.equal(validateCampaignView(legacy),legacy);
  for(const [success,automaticFailure,damage,dice] of [[false,false,6,[4,6]],[true,false,0,[18]],[false,true,7,[7]]]) {
    const view=saved({damage,dice});Object.assign(view.battle.spellSave,{success,automaticFailure});
    assert.equal(validateCampaignView(view),view);
  }
});
test('spellSave rejects malformed shapes, unprojected targets, invalid DCs and false hit or damage results',()=>{
  const valid=saved().battle.spellSave;
  for(const key of Object.keys(valid)) {const save={...valid};delete save[key];invalid(saved({spellSave:save}));}
  for(const spellSave of [null,undefined,[],{},'DEX',...[
    {target:'Keeper'},{target:'resident:second'},{ability:'WIS'},{dc:'13'},{dc:NaN},{dc:Infinity},{dc:13.5},
    {dc:0},{success:1},{automaticFailure:0},{success:true,automaticFailure:true},{secret:1},
  ].map(patch=>({...valid,...patch}))]) invalid(saved({spellSave}));
  for(const hit of [true,false,undefined]) invalid(saved({hit}));
  for(const damage of [undefined,null,-1,0.5]) invalid(saved({damage}));
  const ungrouped=saved();delete ungrouped.battle.members;delete ungrouped.battle.acting;invalid(ungrouped);
  invalid({phase:'HANDOFF',revision:6,seat:'p2',battle:saved().battle});
});

class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.value='';this.attributes={};this.listeners={};}
  append(node) {if(node.parent)node.parent.children=node.parent.children.filter(item=>item!==node);this.children.push(node);node.parent=this;}
  replaceChildren() {this.children=[];this.text='';}
  set textContent(value) {this.replaceChildren();this.text=String(value);}
  get textContent() {return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value) {this.attributes[key]=value;}
  setCustomValidity(value) {this.validationMessage=value;}
  addEventListener(key,fn) {(this.listeners[key]??=[]).push(fn);}
  reportValidity() {return true;}
}
const walk=node=>[node,...node.children.flatMap(walk)];
const buttons=node=>walk(node).filter(item=>item.tagName==='button');
function context(view,locale) {
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title')};
  const sent=[],ctx={document,nodes,client:{view,loaded:true},state:{locale,sheets:{p1:{...sheet}},speech:{},transfer:{},activityForm:{}},
    send:(verb,input={})=>sent.push({verb,input}),sent};
  ctx.draw=()=>renderCampaign(ctx);return ctx;
}
for(const locale of ['RU','EN']) {
  test(locale+' new cantrips use catalog names for optional sheet choices and committed spell summaries',()=>{
    const t=words[locale],ctx=context({...base(),spellOptions:choices.map(row=>row[0]),selectedSpells:[]},locale);ctx.draw();
    const root=ctx.nodes.get('campaign-sheet'),inputs=walk(root).filter(node=>node.name==='spells');
    assert.equal(inputs.length,choices.length);assert.deepEqual(ctx.sent,[]);
    for(const [index,input] of inputs.entries()) {
      const [id,action,ru,en]=choices[index];
      assert.equal(t[id],locale==='RU'?ru:en);assert.equal(t[action],t[id]);
      assert.ok(input.parent.textContent.includes(t[id]));assert.ok(root.textContent.includes(t[id+'Cost']));
      assert.equal(input.checked,false);input.checked=true;input.onchange();
    }
    inputs[0].parent.parent.parent.onsubmit({preventDefault(){}});
    assert.deepEqual(ctx.sent.pop(),{verb:'SHEET',input:{...sheet,strength:16,dexterity:8,constitution:14,intelligence:10,wisdom:15,charisma:12,standardArray:[14,8,13,10,15,12],spells:choices.map(row=>row[0])}});
    ctx.client.view={...base(),sheet,spellOptions:[],selectedSpells:choices.map(row=>row[0])};ctx.draw();
    assert.equal(walk(root).filter(node=>node.name==='spells').length,0);
    for(const [id] of choices) assert.ok(root.textContent.includes(t[id]));
  });
  test(locale+' targeted cantrips explain real costs, send only explicit exact orders and preserve slots',()=>{
    const t=words[locale],view=battle(),ctx=context(view,locale),before=structuredClone(view.runtime);
    for(const [id,action] of choices) {
      view.selectedSpells=[id];view.battle.legal=[action+':resident:opening','END_TURN'];ctx.draw();
      const root=ctx.nodes.get('campaign-sheet'),control=buttons(ctx.nodes.get('campaign-actions')).find(node=>node.textContent.startsWith(t[action]));
      assert.ok(control);assert.ok(control.textContent.includes('Keeper'));assert.ok(control.textContent.includes(t[action+'Cost']));
      assert.equal(control.attributes['aria-describedby'],action+'-cost '+action+'-help');
      assert.ok(root.textContent.includes(t[action+'Help']));assert.deepEqual(ctx.sent,[]);
      control.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order:action+':resident:opening'}});
      assert.deepEqual(view.runtime,before);
    }
    view.battle.legal=['END_TURN'];ctx.draw();
    assert.equal(buttons(ctx.nodes.get('campaign-actions')).some(node=>choices.some(([,action])=>node.textContent.startsWith(t[action]))),false);
  });
  test(locale+' frost and grasp keep identity, free-hand requirements and level-five timing explicit',()=>{
    const t=words[locale];
    for(const [id,action] of choices.slice(-2)) {
      assert.equal(targetedSpellIds[action],id);assert.equal(termKey(action),id);assert.equal(vocabulary(locale)[id],t[id]);
      const names={[id]:locale==='RU'?'Имя мира':'World name'},terms={locale,names};
      assert.equal(worldLabel(terms,locale,action),names[id]);
      const entry=worldBookEntries(terms,locale).find(entry=>entry.key===id);
      assert.ok(entry);assert.ok(entry.effect.length>50);
      // An old world's vocabulary may omit the new spell; its existing terms still resolve.
      assert.equal(worldLabel({locale,names:{'spell:fire-bolt':'Legacy'}},locale,'FIRE_BOLT'),'Legacy');
      assert.equal(worldLabel({locale,names:{'spell:fire-bolt':'Legacy'}},locale,action),t[action]);
      const view=battle();view.selectedSpells=[id];view.battle.legal=[action+':resident:opening','END_TURN'];
      view.growth=fifthView('EARNED','WIZARD').growth;
      const ctx=context(view,locale);ctx.draw();
      assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(t[action+'HelpFifth']));
      assert.match(t[action+'HelpFifth'],locale==='RU'?/2к8/:/2d8/);
      const warning=new Element('div');view.sheet={...sheet,shield:true};view.equippedWeapon={id:'weapon:dagger'};
      spellHandsWarning(warning,{client:{view},add:(parent,tag,text)=>{const el=new Element(tag);el.textContent=text;parent.append(el);return el;},t:key=>t[key]});
      assert.ok(warning.textContent.includes(t[id]));
      assert.match(t[action+'Cost'],locale==='RU'?/речь и свободная рука/:/Speech and a free hand/);
    }
    for(const suffix of ['Help','HelpFifth']) {
      assert.match(t['RAY_OF_FROST'+suffix],locale==='RU'?/до начала вашего следующего хода/:/until the start of your next turn/);
      assert.match(t['SHOCKING_GRASP'+suffix],locale==='RU'?/до начала своего следующего хода/:/until the start of its next turn/);
      assert.match(t['SHOCKING_GRASP'+suffix],locale==='RU'?/Другие реакции доступны/:/other Reactions remain available/i);
    }
  });
  test(locale+' Sacred Flame result states whose Dexterity save succeeded or failed without attack hit fiction',()=>{
    const t=words[locale],ctx=context(saved(),locale),root=ctx.nodes.get('campaign-sheet');
    for(const [success,automaticFailure,damage,dice] of [[false,false,6,[4,6]],[true,false,0,[18]],[false,true,7,[7]]]) {
      ctx.client.view=saved({damage,dice});Object.assign(ctx.client.view.battle.spellSave,{success,automaticFailure});ctx.draw();
      assert.ok(root.textContent.includes(t.spellSave));assert.ok(root.textContent.includes(t.DEX));
      assert.ok(root.textContent.includes(t.dc));assert.ok(root.textContent.includes('13'));
      assert.ok(root.textContent.includes(t[automaticFailure?'saveAutomaticFailure':success?'saveSuccess':'saveFailure']));
      assert.ok(root.textContent.includes('Keeper'));assert.ok(root.textContent.includes(t.damage));
      assert.ok(root.textContent.includes(String(damage)));assert.ok(root.textContent.includes(dice.join(' · ')));
      assert.equal(root.textContent.includes(t.attackOutcome),false);
      for(const label of [t.hit,t.miss]) assert.equal(walk(root).some(node=>node.textContent===label),false);
    }
    ctx.client.view=battle();ctx.draw();assert.equal(root.textContent.includes(t.spellSave),false);
    ctx.client.view={phase:'HANDOFF',revision:6,seat:'p2'};ctx.draw();
    assert.equal(root.textContent.includes('Keeper'),false);assert.equal(root.textContent.includes(t.spellSave),false);
  });
}
test('server refusal preserves canonical cantrip resources and clears the rejected operation without replay',async()=>{
  const view=battle(),requests=[],client=new CampaignClient({fetcher:async(_url,options)=>{
    const request=JSON.parse(options.body);requests.push(request);
    return request.verb?{ok:false,status:400}:{ok:true,status:200,json:async()=>({status:200,view})};
  },random:{getRandomValues:values=>values.fill(1)}});
  assert.equal(await client.resume(),true);const before=structuredClone(client.view);
  assert.equal(await client.command('BATTLE',{order:'SACRED_FLAME:resident:opening'}),false);
  assert.equal(client.fault,'400');assert.equal(client.pending,null);assert.deepEqual(client.view,before);
  assert.equal(await client.retry(),true);assert.equal(requests.filter(row=>row.verb==='BATTLE').length,1);
  assert.deepEqual(client.view.runtime,runtime);
});

test('spell riders accept exact participant identities, reject malformed projections and preserve legacy omission',()=>{
  const rider={source:'p1',target:'resident:opening',spell:'spell:ray-of-frost'};
  const view=battle();view.battle.spellRiders=[rider];assert.equal(validateCampaignView(view),view);
  for(const spell of ['spell:ray-of-frost','spell:shocking-grasp']) {
    const valid=battle();valid.battle.spellRiders=[{...rider,spell}];validateCampaignView(valid);
  }
  for(const spellRiders of [undefined,null,{},[],[null],[[]],[{...rider,extra:1}],[{...rider,source:'Keeper'}],
    [{...rider,target:'resident:second'}],[{...rider,target:'p1'}],[{...rider,spell:'RAY_OF_FROST'}],
    [{...rider,spell:'spell:fire-bolt'}],[{...rider,spell:'__proto__'}],[rider,rider]]) {
    const invalidView=battle();invalidView.battle.spellRiders=spellRiders;invalid(invalidView);
  }
  for(const key of ['source','target','spell']) {
    const incomplete={...rider};delete incomplete[key];const invalidView=battle();invalidView.battle.spellRiders=[incomplete];invalid(invalidView);
  }
  const ended=battle();Object.assign(ended.battle,{ended:true,outcome:'TRUCE',spellRiders:[rider]});invalid(ended);
  const legacy=battle();delete legacy.battle.members;delete legacy.battle.acting;legacy.battle.legal=['END_TURN'];
  validateCampaignView(legacy);legacy.battle.spellRiders=[rider];invalid(legacy);
});
for(const locale of ['RU','EN']) test(locale+' active spell riders name both participants and preserve expiry after reload and privacy at handoff',()=>{
  const view=battle(),t=words[locale];view.battle.spellRiders=[
    {source:'p1',target:'resident:opening',spell:'spell:ray-of-frost'},
    {source:'p1',target:'resident:opening',spell:'spell:shocking-grasp'},
  ];
  view.company.worldTerms={locale,names:{'spell:ray-of-frost':'Local frost','spell:shocking-grasp':'Local spark'}};
  const ctx=context(view,locale);ctx.draw();const root=ctx.nodes.get('campaign-sheet');
  for(const label of ['Local frost','Local spark','Caster','Keeper',t.spellRiders,t.RAY_OF_FROSTRider,t.SHOCKING_GRASPRider])assert.ok(root.textContent.includes(label),label);
  ctx.client.view=structuredClone(view);ctx.draw();assert.ok(root.textContent.includes(t.RAY_OF_FROSTRider));
  delete ctx.client.view.battle.spellRiders;ctx.draw();assert.equal(root.textContent.includes(t.spellRiders),false);
  ctx.client.view={phase:'HANDOFF',revision:6,seat:'p2'};ctx.draw();assert.equal(root.textContent.includes('Local frost'),false);
});

test('Potent Cantrip successful save damage survives HTTP response adoption',async()=>{
  const view=saved({damage:3,potentCantrip:true});view.battle.spellSave.success=true;
  assert.equal(validateCampaignView(view),view);
  let fail=false;
  const client=new CampaignClient({fetcher:async()=>{
    if(fail) throw Error('NETWORK_SWITCH');
    return {ok:true,status:200,json:async()=>({status:200,view})};
  }});
  assert.equal(await client.resume(),true);assert.equal(client.fault,null);
  assert.equal(client.view.battle.spellSave.success,true);assert.equal(client.view.battle.damage,3);
  const accepted=structuredClone(client.view);fail=true;
  assert.equal(await client.resume(),false);assert.equal(client.fault,'NETWORK_SWITCH');
  assert.deepEqual(client.view,accepted);assert.equal(client.view.battle.damage,3);
  fail=false;assert.equal(await client.resume(),true);assert.deepEqual(client.view,accepted);
});
for(const locale of ['RU','EN']) test(locale+' Potent Cantrip keeps miss or successful save distinct from actual damage in the rendered result',()=>{
  const t=words[locale];
  for(const save of [false,true]) {
    const view=saved({damage:3,potentCantrip:true});
    if(save) view.battle.spellSave.success=true;
    else {delete view.battle.spellSave;view.battle.hit=false;}
    assert.equal(validateCampaignView(view),view);
    const before=structuredClone(view),ctx=context(view,locale);ctx.draw();
    const root=ctx.nodes.get('campaign-sheet'),rows=walk(root);
    assert.ok(rows.some(node=>save?node.textContent.includes(t.saveSuccess):node.textContent===t.miss));
    assert.ok(rows.some(node=>node.textContent===t.damage));
    assert.ok(rows.some(node=>node.textContent==='3'));
    assert.equal(root.textContent.includes(t.spellRiders),false);
    assert.ok(root.textContent.includes(t.potentCantrip));assert.ok(root.textContent.includes(t.potentCantripResult));
    assert.deepEqual(view,before);assert.deepEqual(ctx.sent,[]);
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();
    assert.ok(walk(root).some(node=>node.textContent==='3'));assert.deepEqual(view,before);
    ctx.state.locale=locale;ctx.draw();assert.ok(walk(root).some(node=>node.textContent==='3'));
    ctx.client.view={phase:'HANDOFF',revision:6,seat:'p2'};ctx.draw();
    assert.equal(root.textContent.includes('Keeper'),false);
    assert.equal(root.textContent.includes(t.damage),false);
    assert.equal(root.textContent.includes(t.spellSave),false);
    assert.equal(root.textContent.includes(t.potentCantrip),false);
    assert.equal(walk(root).some(node=>node.textContent==='3'),false);
  }
});

test('Potent Cantrip marker is closed true-only with an explicit avoided outcome and actual damage',()=>{
  for(const damage of [0,3]) {
    const miss=saved({potentCantrip:true,hit:false,damage});delete miss.battle.spellSave;
    assert.equal(validateCampaignView(miss),miss);
    const save=saved({potentCantrip:true,damage});save.battle.spellSave.success=true;
    assert.equal(validateCampaignView(save),save);
  }
  for(const potentCantrip of [false,null,undefined,0,1,'true',{},[]]) {
    const view=saved({potentCantrip,hit:false});delete view.battle.spellSave;invalid(view);
  }
  for(const hit of [true,null,undefined]) {
    const view=saved({potentCantrip:true,hit});delete view.battle.spellSave;invalid(view);
  }
  invalid(saved({potentCantrip:true}));
  const noMarker=saved({damage:3});noMarker.battle.spellSave.success=true;invalid(noMarker);
  const ordinary=saved({hit:false,damage:3});delete ordinary.battle.spellSave;
  assert.equal(validateCampaignView(ordinary),ordinary);
  for(const damage of [null,undefined,-1,0.5,NaN,Infinity]) {
    const view=saved({potentCantrip:true,hit:false,damage});delete view.battle.spellSave;invalid(view);
  }
});
