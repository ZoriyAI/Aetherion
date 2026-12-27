import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {words} from '../src/browser/campaign-words.mjs';

const operation='a'.repeat(32),gameId='b'.repeat(32);
function battle(grouped=false) {
  const view={phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'Fixture world',heroes:[
    {seat:'p1',character:'Hero',basis:'FIGHTER'},{seat:'p2',character:'Other',basis:'FIGHTER'}]},
    world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},
    people:[{person:'Keeper',need:'Need',down:false,wounded:false},{person:'Scout',need:'Need',down:false,wounded:false}],recent:[],decisions:{},
    battle:{next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:true,canMove:true,
      hit:null,damage:null,dice:[],person:'Keeper',legal:grouped?['WEAPON:resident:opening','WEAPON_2H:resident:opening','END_TURN']:['WEAPON','WEAPON_2H','END_TURN']}};
  if (grouped) Object.assign(view.battle,{acting:'p1',members:[{id:'p1',name:'Hero',x:0,y:0,down:false},
    {id:'p2',name:'Other',x:0,y:-5,down:false},{id:'resident:opening',name:'Keeper',x:5,y:0,down:false},
    {id:'resident:second',name:'Scout',x:-5,y:0,down:false}]});
  return view;
}
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const reaction=grouped=>{const view=battle(grouped);view.battle.reaction=true;
  view.battle.legal=['ACCEPT','ACCEPT_WEAPON','ACCEPT_WEAPON_2H','ACCEPT_SAP','ACCEPT_SAP_2H','ACCEPT_TOPPLE','ACCEPT_TOPPLE_2H','DECLINE'];return view;};
const response=view=>({ok:true,status:200,json:async()=>({status:200,view,gameId})});

for (const grouped of [false,true]) {
  const mode=grouped?'group':'duel';
  test(mode+' Versatile projection accepts exact per-attack legal keys',()=>{
    const view=battle(grouped);assert.equal(validateCampaignView(view),view);
    assert.equal(validateCampaignView(reaction(grouped)).battle.reaction,true);
    if (grouped) for (const action of ['SAP_2H','TOPPLE_2H','PUSH5_2H','PUSH10_2H']) {
      view.battle.legal=[action+':resident:second','END_TURN'];assert.equal(validateCampaignView(view),view);
    }
    for (const order of ['WEAPON_2H:','WEAPON_2H:resident:foreign','WEAPON_2H:resident:third','WEAPON_2H:resident:opening:extra',
      'WEAPON_2H_2H','VEX_2H:resident:opening','SLOW_2H:resident:opening','ACCEPT_VEX_2H','ACCEPT_PUSH5_2H']) {
      invalid({...view,battle:{...view.battle,legal:[order]}});
    }
    if (!grouped) invalid({...view,battle:{...view.battle,legal:['WEAPON_2H:resident:opening']}});
  });
  test(mode+' exact grip command is legal only for the current turn and offered target',()=>{
    const view=battle(grouped),order=view.battle.legal[1];
    const pending=commandFor(view,'BATTLE',{order},null,operation,gameId);
    assert.deepEqual(pending.input,{order});assert.deepEqual(validateRecovery(pending),pending);
    for (const input of [{order,twoHands:true},{order,damage:10},{order,die:10},{order:'WEAPON_2H:resident:second'},
      {order:'WEAPON_2H:resident:third'},{order:order+':extra'},{order:null},{}]) {
      assert.throws(()=>commandFor(view,'BATTLE',input,null,operation),/INVALID_COMMAND/);
    }
    for (const patch of [{legal:['END_TURN']},{next:'p2'},{reaction:true},{ended:true}]) {
      assert.throws(()=>commandFor({...view,battle:{...view.battle,...patch}},'BATTLE',{order},null,operation),/INVALID_COMMAND/);
    }
    for (const input of [{order,twoHands:true},{order,damage:10},{order:null},{}]) {
      assert.throws(()=>validateRecovery({...pending,input}),/INVALID_RECOVERY/);
    }
    const oneHand=grouped?'WEAPON:resident:opening':'WEAPON';
    assert.deepEqual(commandFor(view,'BATTLE',{order:oneHand},null,operation).input,{order:oneHand});
  });
  test(mode+' reaction grip requires explicit accept and weapon and exactly the offered mastery',()=>{
    const view=reaction(grouped);
    for (const mastery of [undefined,'SAP','TOPPLE']) {
      const input={accept:true,weapon:true,twoHands:true,...(mastery?{mastery}:{})};
      const pending=commandFor(view,'REACT',input,null,operation,gameId);
      assert.deepEqual(pending.input,input);assert.deepEqual(validateRecovery(pending),pending);
      const legal=view.battle.legal.filter(key=>key!=='ACCEPT_'+(mastery??'WEAPON')+'_2H');
      assert.throws(()=>commandFor({...view,battle:{...view.battle,legal}},'REACT',input,null,operation),/INVALID_COMMAND/);
    }
    for (const input of [{twoHands:true},{accept:true,twoHands:true},{accept:false,twoHands:true},
      {accept:false,weapon:true,twoHands:true},{accept:true,weapon:false,twoHands:true},{accept:true,weapon:true,twoHands:false},
      {accept:true,weapon:true,twoHands:'true'},{accept:true,weapon:true,twoHands:true,mastery:'VEX'},
      {accept:true,weapon:true,twoHands:true,mastery:'SLOW'},{accept:true,weapon:true,twoHands:true,mastery:'PUSH5'},
      {accept:true,weapon:true,twoHands:true,mastery:null},{accept:true,weapon:true,twoHands:true,damage:10}]) {
      assert.throws(()=>commandFor(view,'REACT',input,null,operation),/INVALID_COMMAND/);
      assert.throws(()=>validateRecovery({operation,expected:5,seat:'p1',verb:'REACT',input}),/INVALID_RECOVERY/);
    }
    assert.deepEqual(commandFor(view,'REACT',{accept:false},null,operation).input,{accept:false});
    assert.deepEqual(commandFor(view,'REACT',{accept:true,weapon:true},null,operation).input,{accept:true,weapon:true});
    for (const patch of [{next:'p2'},{reaction:false},{ended:true}]) {
      assert.throws(()=>commandFor({...view,battle:{...view.battle,...patch}},'REACT',{accept:true,weapon:true,twoHands:true},null,operation),/INVALID_COMMAND/);
    }
  });
  test(mode+' unavailable grip never enters transport or persisted recovery and a withdrawn choice is cleared',async()=>{
    const view=battle(grouped),order=view.battle.legal[1];view.battle.legal=[view.battle.legal[0],'END_TURN'];
    const sent=[],saved=[];
    const client=new CampaignClient({storage:{getItem:()=>null,setItem:(...args)=>saved.push(args)},
      fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));return response(view);}});
    client.loaded=true;client.view=view;client.gameId=gameId;
    assert.equal(await client.command('BATTLE',{order}),false);assert.deepEqual(sent,[]);assert.deepEqual(saved,[]);assert.equal(client.pending,null);
    client.view=reaction(grouped);client.view.battle.legal=['ACCEPT_WEAPON','DECLINE'];
    assert.equal(await client.command('REACT',{accept:true,weapon:true,twoHands:true}),false);assert.deepEqual(sent,[]);assert.deepEqual(saved,[]);
    const current=battle(grouped);client.pending=commandFor(current,'BATTLE',{order},null,operation,gameId);
    client.adopt(view,gameId);assert.equal(client.pending,null);assert.equal(saved.at(-1)[1],'null');
  });
  test(mode+' legacy attacks and reactions preserve exact pending identity while committed operations are not repeated',async()=>{
    const legacy=battle(grouped);legacy.battle.legal=[grouped?'WEAPON:resident:opening':'WEAPON','END_TURN'];
    const reacting=reaction(grouped);reacting.battle.legal.push('ACCEPT_VEX','ACCEPT_SLOW');
    const cases=[[legacy,'BATTLE',{order:legacy.battle.legal[0]}],
      ...[{accept:false},{accept:true},{accept:true,weapon:true},...['SAP','VEX','SLOW','TOPPLE'].map(mastery=>({accept:true,weapon:true,mastery}))]
        .map(input=>[reacting,'REACT',input])];
    for(const [view,verb,input] of cases){
      const pending=commandFor(view,verb,input,null,operation,gameId);assert.deepEqual(validateRecovery(pending),pending);
      const values=new Map([['p2campaignOperation',JSON.stringify(pending)]]),sent=[];
      const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
      const fetcher=async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);return response(body.operation?{...view,revision:6}:view);};
      const client=new CampaignClient({storage,fetcher});
      assert.equal(await client.resume(),true);assert.deepEqual(client.pending,pending);
      assert.equal(await client.retry(),true);assert.deepEqual(sent[1],pending);assert.equal(client.pending,null);
      values.set('p2campaignOperation',JSON.stringify(pending));const committed=[];
      const reloaded=new CampaignClient({storage,fetcher:async(_,request)=>{committed.push(JSON.parse(request.body));return response({...view,revision:6});}});
      assert.equal(await reloaded.resume(),true);assert.equal(reloaded.pending,null);
      assert.deepEqual(committed,[{}]);assert.equal(await reloaded.resume(),true);assert.deepEqual(committed,[{},{}]);
    }
  });
  test(mode+' lost response retains exact two-hand operation across reload and retry',async()=>{
    const view=battle(grouped),pending=commandFor(view,'BATTLE',{order:view.battle.legal[1]},null,operation,gameId);
    const values=new Map([['p2campaignOperation',JSON.stringify(pending)]]),sent=[];
    const client=new CampaignClient({storage:{getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)},
      fetcher:async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);return response(body.operation?{...view,revision:6}:view);}});
    assert.equal(await client.resume(),true);assert.deepEqual(sent,[{}]);assert.deepEqual(client.pending,pending);
    assert.equal(await client.retry(),true);assert.deepEqual(sent[1],pending);assert.equal(client.pending,null);
  });
}

class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.value='';this.attributes={};}
  append(node){this.children.push(node);node.parent=this;}
  replaceChildren(){this.children=[];this.text='';}
  set textContent(value){this.replaceChildren();this.text=String(value);}
  get textContent(){return(this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value){this.attributes[key]=value;}
  setCustomValidity(value){this.validationMessage=value;}
  addEventListener(){}
  reportValidity(){return true;}
}
const walk=node=>[node,...node.children.flatMap(walk)];
const buttons=node=>walk(node).filter(item=>item.tagName==='button');
function context(view,locale){
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title')};
  const sent=[],ctx={document,nodes,client:{view,loaded:true},state:{locale,sheets:{},speech:{},transfer:{},activityForm:{}},
    t:key=>{assert.ok(Object.hasOwn(words[locale],key),key);return words[locale][key];},send:(verb,input={})=>sent.push({verb,input}),sent};
  ctx.draw=()=>renderCampaign(ctx);return ctx;
}
for(const locale of ['RU','EN'])for(const grouped of [false,true]){
  const mode=locale+' '+(grouped?'group':'duel');
  test(mode+' explicit grip buttons send only their exact per-target order',()=>{
    const view=battle(grouped);
    if(grouped)view.battle.legal.push(...['SAP_2H','TOPPLE_2H','PUSH5_2H','PUSH10_2H'].map(key=>key+':resident:second'));
    const ctx=context(view,locale),t=words[locale],before=structuredClone(view);ctx.draw();
    const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    assert.deepEqual(ctx.sent,[]);assert.ok(root.textContent.includes(t.versatileAttackHelp));
    for(const order of view.battle.legal.filter(key=>key.includes('_2H'))){
      const action=order.split(':')[0],target=order.includes(':')?(order.endsWith('resident:second')?'Scout':'Keeper'):null;
      const control=buttons(actions).find(node=>node.textContent.startsWith(t[action])&&(!target||node.textContent.endsWith(target)));
      assert.ok(control,order);assert.equal(control.attributes['aria-describedby'],'versatile-attack-help');
      control.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order}});
    }
    assert.deepEqual(view,before);
    const oneHand=buttons(actions).find(node=>node.textContent.startsWith(t.WEAPON)&&!node.textContent.startsWith(t.WEAPON_2H));
    assert.ok(oneHand);oneHand.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order:view.battle.legal[0]}});
    view.battle.legal=[view.battle.legal[0],'END_TURN'];ctx.draw();
    assert.equal(actions.textContent.includes(t.WEAPON_2H),false);assert.equal(root.textContent.includes(t.versatileAttackHelp),false);
    ctx.client.view={phase:'HANDOFF',revision:6,seat:'p2'};ctx.draw();
    assert.equal(actions.textContent.includes(t.WEAPON_2H),false);assert.equal(root.textContent.includes(t.versatileAttackHelp),false);
  });
  test(mode+' reaction buttons preserve two-hand mastery intent and hide when unoffered or another seat',()=>{
    const view=reaction(grouped),ctx=context(view,locale),t=words[locale];ctx.draw();
    const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    assert.deepEqual(ctx.sent,[]);assert.ok(root.textContent.includes(t.versatileAttackHelp));
    for(const mastery of [undefined,'SAP','TOPPLE']){
      const key='ACCEPT_'+(mastery??'WEAPON')+'_2H';
      const control=buttons(actions).find(node=>node.textContent===t[key]);assert.ok(control,key);
      assert.equal(control.attributes['aria-describedby'],'versatile-attack-help');control.onclick();
      assert.deepEqual(ctx.sent.pop(),{verb:'REACT',input:{accept:true,weapon:true,twoHands:true,...(mastery?{mastery}:{})}});
    }
    view.battle.legal=['ACCEPT_WEAPON','DECLINE'];ctx.draw();
    assert.equal(root.textContent.includes(t.versatileAttackHelp),false);
    assert.equal(actions.textContent.includes(t.ACCEPT_WEAPON_2H),false);
    view.battle.legal=['ACCEPT_WEAPON_2H','DECLINE'];view.battle.next='p2';ctx.draw();
    assert.equal(actions.textContent.includes(t.ACCEPT_WEAPON_2H),false);assert.deepEqual(ctx.sent,[]);
  });
}
