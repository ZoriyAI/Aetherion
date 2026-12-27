import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {startCampaign} from '../src/browser/campaign.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const operation='a'.repeat(32),gameId='b'.repeat(32);
function choice(grouped=false,critical=false,opportunity=false){
  const view={phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'Fixture',heroes:[
    {seat:'p1',character:'Mira',basis:'ROGUE'},{seat:'p2',character:'Al',basis:'FIGHTER'}]},
    world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},
    battle:{next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:false,canMove:false,hit:true,damage:null,dice:[20],
      legal:['SNEAK_ATTACK','SKIP_SNEAK'],sneak:{target:'Keeper',dice:3,critical,opportunity}}};
  if(grouped)Object.assign(view.battle,{acting:'p1',members:[{id:'p1',name:'Mira',x:0,y:0,down:false},
    {id:'p2',name:'Al',x:0,y:-5,down:false},{id:'resident:opening',name:'Keeper',x:5,y:0,down:false}]});
  return view;
}
const response=view=>({ok:true,status:200,json:async()=>({status:200,view,gameId})});
const pending=(view,order='SNEAK_ATTACK')=>commandFor(view,'BATTLE',{order},null,operation,gameId);
for(const grouped of [false,true])test((grouped?'group':'duel')+' exact hit projection and choice-only commands',()=>{
  const view=choice(grouped);assert.equal(validateCampaignView(view),view);delete view.battle.damage;assert.equal(validateCampaignView(view),view);
  view.battle.legal.reverse();assert.equal(validateCampaignView(view),view);
  for(const order of ['SNEAK_ATTACK','SKIP_SNEAK']){
    const command=pending(view,order);assert.deepEqual(command.input,{order});assert.deepEqual(validateRecovery(command),command);
    for(const input of [{order,target:'other'},{order,critical:true},{order,dice:10},{order,accept:true},{}]){
      assert.throws(()=>commandFor(view,'BATTLE',input,null,operation),/INVALID_COMMAND/);
      assert.throws(()=>validateRecovery({...command,input}),/INVALID_RECOVERY/);
    }
  }
  assert.deepEqual(commandFor(view,'CONTINUE',{},null,operation).input,{});
  for(const [verb,input] of [['CONTINUE',{order:'SKIP_SNEAK'}],['SPEAK',{line:{seat:'p1',kind:'FREE',words:'skip'},confirmed:true}],
    ['REACT',{accept:true}],['REACT',{accept:false}],['PASS',{}],['ROLL',{}],['CANCEL',{}],['NPC_STEP',{}],
    ['BATTLE',{order:'END_TURN'}],['BATTLE',{order:'SNEAK_ATTACK:resident:opening'}],['FINALE',{decision:'FINISH'}]]){
    assert.throws(()=>commandFor(view,verb,input,null,operation),/INVALID_COMMAND/);
  }
  const ordinary=choice(grouped);delete ordinary.battle.sneak;ordinary.battle.legal=['END_TURN'];
  for(const order of ['SNEAK_ATTACK','SKIP_SNEAK'])assert.throws(()=>commandFor(ordinary,'BATTLE',{order},null,operation),/INVALID_COMMAND/);
});
test('malformed or misplaced Sneak Attack offers fail closed',()=>{
  const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  for(const patch of [{reaction:true},{hit:false},{hit:null},{damage:0},{ended:true,outcome:'TRUCE'},{next:'npc'},
    {legal:['SNEAK_ATTACK']},{legal:['SKIP_SNEAK']},{legal:['SNEAK_ATTACK','SKIP_SNEAK','END_TURN']},
    {legal:['SNEAK_ATTACK','SNEAK_ATTACK']},{sneak:null},{sneak:[]},
    ...[{target:''},{target:1},{dice:0},{dice:-1},{dice:1.5},{dice:'3'},{dice:Number.MAX_SAFE_INTEGER},
      {critical:null},{opportunity:0},{target:'Keeper',extra:'hidden'}].map(p=>({sneak:{...choice().battle.sneak,...p}}))]){
    const view=choice();Object.assign(view.battle,patch);invalid(view);
  }
  for(const key of ['target','dice','critical','opportunity']){const view=choice();delete view.battle.sneak[key];invalid(view);}
  for(const key of ['pending','plan','activity','rest','rally']){const view=choice();view[key]={};invalid(view);}
  for(const order of ['SNEAK_ATTACK','SKIP_SNEAK']){const view=choice();delete view.battle.sneak;view.battle.legal=[order];invalid(view);}
  invalid({phase:'HANDOFF',revision:6,seat:'p2',battle:choice().battle});
});
test('client fences other actions before transport and clears withdrawn or stale decisions',async()=>{
  const view=choice(),sent=[],saved=[];
  const client=new CampaignClient({storage:{getItem:()=>null,setItem:(...v)=>saved.push(v)},
    fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));return response(view);}});
  client.loaded=true;client.view=view;client.gameId=gameId;
  for(const [verb,input] of [['SPEAK',{line:{seat:'p1',kind:'FREE',words:'Attack'},confirmed:true,promptLocale:'EN'}],
    ['REACT',{accept:false}],['PASS',{}],['CANCEL',{}],['BATTLE',{order:'SNEAK_ATTACK',dice:9}]])assert.equal(await client.command(verb,input),false);
  assert.deepEqual(sent,[]);assert.deepEqual(saved,[]);
  for(const replacement of [v=>{delete v.battle.sneak;v.battle.legal=['END_TURN'];},v=>{v.seat='p2';v.revision++;},v=>{v.revision++;}]){
    client.pending=pending(view);const current=structuredClone(view);replacement(current);client.adopt(current,gameId);
    assert.equal(client.pending,null);client.view=view;
  }
  client.pending={operation,expected:5,seat:'p1',verb:'SPEAK',input:{line:{seat:'p1',kind:'FREE',words:'draft'},confirmed:true},gameId};
  client.adopt(view,gameId);assert.equal(client.pending,null);
});
for(const order of ['SNEAK_ATTACK','SKIP_SNEAK'])test(order+' lost response reload retries the same operation and committed reload never repeats damage',async()=>{
  const view=choice(),command=pending(view,order),values=new Map(),sent=[];
  const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
  const client=new CampaignClient({storage,fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));throw Error('offline');}});
  client.loaded=true;client.view=view;client.gameId=gameId;assert.equal(await client.command('BATTLE',{order}),false);
  const original=JSON.parse(values.get('p2campaignOperation'));assert.equal(original.input.order,order);
  const reloaded=new CampaignClient({storage,fetcher:async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);
    return response(body.operation?{...view,revision:6}:view);}});
  assert.equal(await reloaded.resume(),true);assert.deepEqual(reloaded.pending,original);
  assert.equal(await reloaded.retry(),true);assert.deepEqual(sent.at(-1),original);assert.equal(reloaded.pending,null);
  values.set('p2campaignOperation',JSON.stringify(command));const reads=[];
  const committed=new CampaignClient({storage,fetcher:async(_,request)=>{reads.push(JSON.parse(request.body));return response({...view,revision:6});}});
  assert.equal(await committed.resume(),true);assert.equal(committed.pending,null);assert.deepEqual(reads,[{}]);
});
class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.value='';this.attributes={};}
  append(node){if(node.parent)node.parent.children=node.parent.children.filter(child=>child!==node);this.children.push(node);node.parent=this;}
  replaceChildren(){this.children=[];this.text='';}
  set textContent(value){this.replaceChildren();this.text=String(value);}
  get textContent(){return(this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value){this.attributes[key]=value;}
  setCustomValidity(value){this.validationMessage=value;}
  addEventListener(){}
  reportValidity(){return true;}
}
const walk=node=>[node,...node.children.flatMap(walk)];
function context(view,locale){
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title'),addEventListener(){}};
  const sent=[],ctx={document,nodes,client:{view,loaded:true},state:{locale,sheets:{},speech:{words:'private draft'},review:{words:'private review'}},
    send:(verb,input={})=>sent.push({verb,input}),sent};ctx.draw=()=>renderCampaign(ctx);return ctx;
}
for(const locale of ['RU','EN'])for(const critical of [false,true])for(const opportunity of [false,true])test(locale+' choice critical='+critical+' opportunity='+opportunity,()=>{
  const ctx=context(choice(true,critical,opportunity),locale),t=words[locale];ctx.draw();
  const sheet=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');assert.deepEqual(ctx.sent,[]);
  assert.ok(sheet.textContent.includes(t.sneakHelp));assert.ok(sheet.textContent.includes('Keeper'));
  assert.ok(walk(sheet).find(node=>node.id==='sneak-attack-dice').textContent.includes((critical?'6':'3')+t.sneakDie));
  assert.equal(sheet.textContent.includes(t.sneakCritical),critical);assert.equal(sheet.textContent.includes(t.sneakOpportunity),opportunity);
  assert.equal(walk(sheet).some(node=>['form','textarea','input','select'].includes(node.tagName)),false);
  const controls=walk(actions).filter(node=>node.tagName==='button');assert.equal(controls.length,3);
  for(const [id,order] of [['sneak-attack-accept','SNEAK_ATTACK'],['sneak-attack-skip','SKIP_SNEAK']]){
    const control=controls.find(node=>node.id===id);assert.equal(control.textContent,t[order]);assert.match(control.attributes['aria-describedby'],/sneak-attack-help/);
    control.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order}});
  }
  controls.find(node=>node.textContent===t.CONTINUE).onclick();assert.deepEqual(ctx.sent.pop(),{verb:'CONTINUE',input:{}});
  assert.doesNotMatch(sheet.textContent+actions.textContent,/SNEAK_ATTACK|SKIP_SNEAK|ROGUE|private draft|private review/);
  ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.ok(sheet.textContent.includes(words[ctx.state.locale].sneakHelp));assert.equal(sheet.textContent.includes(t.sneakHelp),false);
  ctx.client.view={phase:'HANDOFF',revision:6,seat:'p2'};ctx.draw();assert.doesNotMatch(sheet.textContent+actions.textContent,/Keeper|Mira|private|SNEAK|Sneak|Коварная|к6|d6/);
});
test('live language switch survives bootstrap reload and handoff clears drafts',async()=>{
  const ctx=context(choice(),'RU'),local=new Map(),session=new Map();
  const host={fetch:async()=>response(choice()),crypto:globalThis.crypto,
    localStorage:{getItem:key=>local.get(key),setItem:(key,value)=>local.set(key,value)},
    sessionStorage:{getItem:key=>session.get(key),setItem:(key,value)=>session.set(key,value)},addEventListener(){}};
  const app=startCampaign(ctx.document,host);await new Promise(resolve=>setImmediate(resolve));ctx.nodes.get('lang').onclick();
  assert.equal(app.state.locale,'EN');assert.equal(local.get('p2locale'),'EN');assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(words.EN.sneakHelp));
  const second=context(choice(),'RU'),restored=startCampaign(second.document,host);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(restored.state.locale,'EN');assert.ok(second.nodes.get('campaign-sheet').textContent.includes(words.EN.sneakHelp));
  restored.state.speech={words:'retained draft'};restored.state.review={words:'review draft'};
  restored.client.adopt({phase:'HANDOFF',revision:6,seat:'p2'},gameId);restored.client.changed(restored.client);
  assert.deepEqual(restored.state.speech,{});assert.equal(restored.state.review,null);assert.doesNotMatch(second.nodes.get('campaign-sheet').textContent,/Keeper|Mira|draft/);
});
