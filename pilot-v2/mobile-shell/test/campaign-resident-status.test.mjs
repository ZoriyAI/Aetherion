import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {validateCampaignView} from '../src/browser/campaign-client.mjs';
import {words} from '../src/browser/campaign-words.mjs';

class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.value='';this.attributes={};}
  append(node) {this.children.push(node);}
  replaceChildren() {this.children=[];this.text='';}
  set textContent(value) {this.replaceChildren();this.text=String(value);}
  get textContent() {return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value) {this.attributes[key]=value;}
  addEventListener() {}
  setCustomValidity(value) {this.validationMessage=value;}
}
const walk=node=>[node,...node.children.flatMap(walk)];
function context(view,locale) {
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title')};
  const sent=[],ctx={document,nodes,client:{view,loaded:true},state:{locale,sheets:{},speech:{},transfer:{},activityForm:{}},
    send:(verb,input={})=>sent.push({verb,input}),sent};
  ctx.draw=()=>{validateCampaignView(ctx.client.view);renderCampaign(ctx);};
  ctx.world=()=>walk(nodes.get('campaign-sheet')).find(node=>node.tagName==='details'&&node.children[0]?.textContent===words[ctx.state.locale].world);
  return ctx;
}
function view(place,names) {
  return {phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'An open world',heroes:[{seat:'p1',character:'Hero',basis:'FIGHTER'}]},
    world:{place,person:names[0],need:'Old request',opening:names[0]+' greets the travellers.',central:'A route to explore',side:'A distant light'},
    people:names.map((person,index)=>({person,need:['Old request','Active request','Wounded request'][index],down:index===0,wounded:index===2})),recent:[],decisions:{}};
}
const fact=(root,label)=>walk(root).find(node=>node.className==='fact'&&node.children[0]?.textContent===label);
for(const locale of ['RU','EN']) for(const [place,names] of [['Harbor',['Keeper','Sailor','Weaver']],['Hill village',['Scholar','Miner','Herbalist']]]) {
  test(`${locale} ${place} separates a down resident from active needs and preserves the opening as history`,()=>{
    const projection=view(place,names),before=structuredClone(projection),ctx=context(projection,locale),t=words[locale];ctx.draw();
    const world=ctx.world();assert.ok(world);
    for(const name of names) assert.ok(world.textContent.includes(name));
    assert.equal(fact(world,t.residentPreviousNeed).children[1].textContent,projection.people[0].need);
    assert.equal(walk(world).some(node=>node.className==='fact'&&node.children[0]?.textContent===t.need&&node.children[1]?.textContent===projection.people[0].need),false);
    for(const person of projection.people.slice(1)) assert.ok(world.textContent.includes(person.need));
    assert.ok(world.textContent.includes(t.residentDown));assert.ok(world.textContent.includes(t.residentUnavailable));
    assert.ok(world.textContent.includes(t.residentWounded));
    assert.equal(fact(world,t.historicalOpening).children[1].textContent,projection.world.opening);
    assert.equal(fact(world,t.opening),undefined);assert.equal(fact(world,t.latestPlaceChange),undefined);
    assert.deepEqual(projection,before);assert.deepEqual(ctx.sent,[]);
    projection.people[0].down=false;ctx.draw();
    assert.ok(ctx.world().textContent.includes(projection.people[0].need));
    assert.equal(ctx.world().textContent.includes(t.residentUnavailable),false);
    assert.equal(fact(ctx.world(),t.opening).children[1].textContent,projection.world.opening);
    assert.equal(fact(ctx.world(),t.historicalOpening),undefined);
  });
}
for(const locale of ['RU','EN']) test(`${locale} projected first visit stays historical and latest change stays current with a down resident`,()=>{
  const projection=view('Crossroads',['Guide','Smith','Scout']);
  projection.firstVisitOpening='The guide originally waited beside the road.';
  projection.world.opening='The guide now lies down beside the road.';
  const ctx=context(projection,locale),t=words[locale];ctx.draw();
  assert.equal(fact(ctx.world(),t.firstVisitOpening).children[1].textContent,projection.firstVisitOpening);
  assert.equal(fact(ctx.world(),t.latestPlaceChange).children[1].textContent,projection.world.opening);
  assert.equal(fact(ctx.world(),t.historicalOpening),undefined);
  ctx.client.view={phase:'HANDOFF',revision:6,seat:'p1'};ctx.draw();
  assert.equal(ctx.world(),undefined);
  assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes(t.residentUnavailable),false);
  assert.deepEqual(ctx.sent,[]);
});
for(const locale of ['RU','EN']) test(`${locale} legacy world without people retains ordinary opening and need`,()=>{
  const projection=view('Garden',['Tender','Visitor','Traveller']);delete projection.people;
  const ctx=context(projection,locale),t=words[locale];ctx.draw();
  assert.equal(fact(ctx.world(),t.need).children[1].textContent,projection.world.need);
  assert.equal(fact(ctx.world(),t.opening).children[1].textContent,projection.world.opening);
  assert.equal(ctx.world().textContent.includes(t.residentUnavailable),false);assert.deepEqual(ctx.sent,[]);
});
