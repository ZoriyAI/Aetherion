import test from 'node:test';
import assert from 'node:assert/strict';
import {commandFor,validateCampaignView} from '../src/browser/campaign-client.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {words} from '../src/browser/campaign-words.mjs';

const base = () => ({phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'Fixture world',heroes:[
  {seat:'p1',character:'Hero',basis:'FIGHTER'}]},
  world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
function battle(grouped=false) {
  const view={...base(),battle:{next:'p1',reaction:false,ended:false,round:1,distance:30,canAct:true,canMove:true,
    hit:null,damage:null,dice:[],legal:['DASH','DODGE','END_TURN']}};
  if (grouped) Object.assign(view.battle,{acting:'p1',members:[{id:'p1',name:'Hero',x:0,y:0,down:false},
    {id:'resident:opening',name:'Keeper',x:30,y:0,down:false}]});
  return view;
}
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
for (const grouped of [false,true]) {
  const mode=grouped?'party':'legacy';
  test(mode+' standalone Dash and Dodge accept exact legal orders; target variants fail',()=>{
    const view=battle(grouped);assert.equal(validateCampaignView(view),view);
    for (const order of ['DASH','DODGE']) {
      assert.deepEqual(commandFor(view,'BATTLE',{order},null,'a'.repeat(32)).input,{order});
      for (const target of ['p1','npc','resident:opening','']) invalid({...view,battle:{...view.battle,legal:[order+':'+target]}});
    }
  });
  test(mode+' optional combat movement keeps zero and fractional feet on a normal current turn',()=>{
    const view=battle(grouped);view.battle.legal=['END_TURN'];assert.equal(validateCampaignView(view),view);
    const npcTurn=structuredClone(view);npcTurn.battle.next='npc';
    if (grouped) npcTurn.battle.acting='resident:opening';
    npcTurn.battle.movementLeft=22.5;assert.equal(validateCampaignView(npcTurn),npcTurn);
    for (const movementLeft of [0,12.5,60]) {
      view.battle.movementLeft=movementLeft;assert.equal(validateCampaignView(view),view);
    }
    for (const movementLeft of [null,undefined,-1,NaN,Infinity,'30',{},[]]) invalid({...view,battle:{...view.battle,movementLeft}});
    for (const patch of [{reaction:true},{ended:true,outcome:'TRUCE'},{legal:['DEATH_SAVE']},{legal:['CONCENTRATION_SAVE']}]) {
      invalid({...view,battle:{...view.battle,...patch}});
    }
    invalid({...view,pending:{seat:'p1',words:'Still deciding',kind:'FREE'}});
    invalid({phase:'HANDOFF',revision:6,seat:'p1',battle:view.battle});
  });
  test(mode+' dodging accepts only unique active participant identities and remains visible during reactions',()=>{
    const view=battle(grouped),npc=grouped?'resident:opening':'npc';
    for (const dodging of [['p1'],[npc],['p1',npc]]) {
      view.battle.dodging=dodging;assert.equal(validateCampaignView(view),view);
      assert.equal(validateCampaignView({...view,battle:{...view.battle,reaction:true,legal:['ACCEPT','DECLINE']}}).battle.dodging,dodging);
    }
    for (const dodging of [undefined,null,[],{},'p1',['p1','p1'],['p4'],['secret'],[1],[grouped?'npc':'resident:opening']]) {
      invalid({...view,battle:{...view.battle,dodging}});
    }
    invalid({...view,battle:{...view.battle,ended:true,outcome:'TRUCE'}});
    const four=battle(grouped);
    for (const seat of ['p2','p3','p4']) four.company.heroes.push({seat,character:seat,basis:'FIGHTER'});
    if (grouped) four.battle.members.push({id:'p4',name:'p4',x:0,y:5,down:false});
    four.battle.dodging=['p4'];assert.equal(validateCampaignView(four),four);
    if (grouped) {
      const down=battle(true);down.battle.members[0].down=true;down.battle.dodging=['p1'];invalid(down);
    }
  });
}

class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.value='';this.attributes={};}
  append(node) {this.children.push(node);node.parent=this;}
  replaceChildren() {this.children=[];this.text='';}
  set textContent(value) {this.replaceChildren();this.text=String(value);}
  get textContent() {return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value) {this.attributes[key]=value;}
  setCustomValidity(value) {this.validationMessage=value;}
  addEventListener() {}
  reportValidity() {return true;}
}
const walk=node=>[node,...node.children.flatMap(walk)];
const buttons=node=>walk(node).filter(item=>item.tagName==='button');
function context(view,locale) {
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title')};
  const sent=[],ctx={document,nodes,client:{view,loaded:true},state:{locale,sheets:{},speech:{},transfer:{},activityForm:{}},
    send:(verb,input={})=>sent.push({verb,input}),sent};
  ctx.draw=()=>renderCampaign(ctx);return ctx;
}
for (const locale of ['RU','EN']) for (const grouped of [false,true]) {
  test(locale+' '+(grouped?'party':'legacy')+' defensive controls explain cost, send exact orders, and clear at handoff',()=>{
    const view=battle(grouped),ctx=context(view,locale),t=words[locale];
    Object.assign(view.battle,{movementLeft:12.5,dodging:['p1',grouped?'resident:opening':'npc']});
    const before=structuredClone(view);ctx.draw();
    const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    for (const order of ['DASH','DODGE']) {
      assert.equal(t[order],locale==='RU'?(order==='DASH'?'Рывок':'Уклонение'):(order==='DASH'?'Dash':'Dodge'));
      const control=buttons(actions).find(node=>node.textContent===t[order]);assert.ok(control);
      assert.equal(control.attributes['aria-describedby'],order+'-help');
      assert.ok(root.textContent.includes(t[order+'Help']));assert.deepEqual(ctx.sent,[]);
      control.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order}});
      assert.deepEqual(view,before);
    }
    assert.ok(root.textContent.includes(t.battleMovementLeft));assert.ok(root.textContent.includes('12.5'));
    assert.ok(root.textContent.includes(t.dodging));
    const dodgeFact=walk(root).find(node=>node.className==='fact'&&node.children[0]?.textContent===t.dodging);
    assert.ok(dodgeFact.textContent.includes('Hero'));assert.ok(dodgeFact.textContent.includes('Keeper'));
    for (const id of ['p1','npc','resident:opening']) assert.equal(dodgeFact.textContent.includes(id),false);
    for (const patch of [{next:'npc'},{next:'p2'},{reaction:true,legal:['ACCEPT','DECLINE']}]) {
      ctx.client.view={...view,battle:{...view.battle,...patch}};ctx.draw();
      for (const order of ['DASH','DODGE']) assert.equal(buttons(actions).some(node=>node.textContent===t[order]),false);
      assert.ok(root.textContent.includes(t.dodging));
    }
    ctx.client.view=view;view.battle.legal=['END_TURN'];ctx.draw();
    for (const order of ['DASH','DODGE']) assert.equal(buttons(actions).some(node=>node.textContent===t[order]),false);
    ctx.client.view={phase:'HANDOFF',revision:6,seat:'p1'};ctx.draw();
    for (const text of [t.DASH,t.DODGE,t.DASHHelp,t.DODGEHelp,t.battleMovementLeft,t.dodging,'Hero','Keeper']) {
      assert.equal(root.textContent.includes(text),false);assert.equal(actions.textContent.includes(text),false);
    }
    assert.deepEqual(ctx.sent,[]);
  });
}
