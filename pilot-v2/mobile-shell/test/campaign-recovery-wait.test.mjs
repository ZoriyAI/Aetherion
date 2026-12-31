import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {canWaitForRecovery} from '../src/browser/campaign-recovery-wait.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {surgeView,context,buttons,walk,operation,gameId} from './campaign-surge-fixture.mjs';

function view(ended=false) {
  const v=surgeView();v.canWaitForRecovery=true;
  v.company.heroes[0].character='Private Hero $&';
  v.company.heroes.push({seat:'p2',character:'Private Companion',basis:'WIZARD'});
  if(ended)Object.assign(v.battle,{ended:true,outcome:'HERO_STABLE',legal:[]});else delete v.battle;
  Object.assign(v.runtime,{currentHp:0,conditions:['UNCONSCIOUS'],death:{successes:0,failures:0,stable:true,dead:false}});
  return v;
}
function recovered(ended=false) {
  const v=view(ended);delete v.canWaitForRecovery;v.revision++;
  Object.assign(v.runtime,{currentHp:1,conditions:[],death:{successes:0,failures:0,stable:false,dead:false}});
  v.recoveryWait={minutes:137,count:2};return v;
}
const control=(ctx,key)=>buttons(ctx.nodes.get('campaign-actions')).find(node=>node.textContent===words[ctx.state.locale][key]);
const offer=(ctx)=>buttons(ctx.nodes.get('campaign-sheet')).find(node=>node.textContent===words[ctx.state.locale].recoveryWaitTitle);
function open(ctx) {ctx.draw();assert.ok(offer(ctx));offer(ctx).onclick();assert.ok(control(ctx,'recoveryWaitConfirm'));}

test('wait accepts only server free-play eligibility and an exactly empty command and recovery envelope',async()=>{
  for(const ended of [false,true]) {
    const v=view(ended);assert.equal(validateCampaignView(v),v);
    const command=commandFor(v,'WAIT_FOR_RECOVERY',{},null,operation,gameId);
    assert.deepEqual(command.input,{});assert.deepEqual(validateRecovery(command),command);
    for(const input of [{minutes:60},{count:1},{confirmed:true},{until:'recovered'},[],null]) {
      assert.throws(()=>commandFor(v,'WAIT_FOR_RECOVERY',input,null,operation,gameId),/INVALID_COMMAND/);
      assert.throws(()=>validateRecovery({...command,input}),/INVALID_RECOVERY/);
    }
    const client=new CampaignClient();Object.assign(client,{view:v,loaded:true,gameId,pending:command});
    assert.equal(client.isPendingStale(v),false);delete v.canWaitForRecovery;
    assert.equal(client.isPendingStale(v),true);client.pending=null;
    assert.equal(await client.command('WAIT_FOR_RECOVERY'),false);
  }
  const v=surgeView();assert.equal(canWaitForRecovery(v),false);
  assert.throws(()=>commandFor(v,'WAIT_FOR_RECOVERY',{},null,operation,gameId),/INVALID_COMMAND/);
});

test('malformed eligibility, hidden-state offers and nonnumeric or named recovery results reject explicitly',()=>{
  for(const value of [false,null,0,1,'true',{}])assert.throws(()=>validateCampaignView({...view(),canWaitForRecovery:value}),/INVALID_RESPONSE/);
  for(const patch of [{phase:'DRAFT'},{phase:'HANDOFF'},{battle:surgeView().battle},
    ...['rest','activity','pending','plan','rally','parley','tacticalMind','parleyMind','bardicOffer','finale'].map(key=>({[key]:{}})),
    {pack:{offer:{}}}]) {
    const v={...view(),...patch};assert.equal(canWaitForRecovery(v),false);
    assert.throws(()=>validateCampaignView(v),/INVALID_RESPONSE/);
    assert.throws(()=>commandFor(v,'WAIT_FOR_RECOVERY',{},null,operation,gameId),/INVALID_COMMAND/);
  }
  for(const result of [null,[],{}, {minutes:0,count:1},{minutes:1,count:0},{minutes:-1,count:1},
    {minutes:241,count:1},{minutes:1,count:5},{minutes:1.5,count:1},{minutes:1,count:1.5},{minutes:'60',count:1},{minutes:1,count:'1'},
    {minutes:NaN,count:1},{minutes:Infinity,count:1},{minutes:Number.MAX_SAFE_INTEGER+1,count:1},
    {minutes:1,count:1,names:['Private']},{minutes:1,count:1,hp:1}]) {
    assert.throws(()=>validateCampaignView({...recovered(),recoveryWait:result}),/INVALID_RESPONSE/);
  }
  assert.throws(()=>validateCampaignView({phase:'HANDOFF',seat:'p2',revision:9,recoveryWait:{minutes:1,count:1}}),/INVALID_RESPONSE/);
  for(const ended of [false,true])assert.equal(validateCampaignView(recovered(ended)).recoveryWait.minutes,137);
  for(const result of [{minutes:1,count:1},{minutes:240,count:4}])assert.deepEqual(validateCampaignView({...recovered(),recoveryWait:result}).recoveryWait,result);
});

for(const locale of ['RU','EN']) {
  test(locale+' optional wait requires confirmation, explains time and no rest, cancels and never double submits',()=>{
    const v=view(),before=structuredClone(v),ctx=context(v,locale);open(ctx);
    const t=words[locale],sheet=ctx.nodes.get('campaign-sheet');assert.deepEqual(ctx.sent,[]);
    assert.ok(sheet.textContent.includes(t.recoveryWaitHelp));
    assert.match(t.recoveryWaitHelp,locale==='RU'?/1к4 часа/:/1d4 hours/);
    assert.match(t.recoveryWaitHelp,locale==='RU'?/Преимуществ отдыха группа не получит/:/no rest benefits/);
    assert.match(t.recoveryWaitHelp,locale==='RU'?/Время в мире пройдёт/:/Time in the world will pass/);
    assert.equal(control(ctx,'recoveryWaitConfirm').attributes['aria-describedby'],'recovery-wait-help');
    assert.deepEqual(buttons(ctx.nodes.get('campaign-actions')).map(node=>node.textContent),[t.recoveryWaitConfirm,t.recoveryWaitCancel]);
    const cancelled=control(ctx,'recoveryWaitConfirm');control(ctx,'recoveryWaitCancel').onclick();cancelled.onclick();
    assert.equal(ctx.state.recoveryWait,null);assert.deepEqual(ctx.sent,[]);
    open(ctx);const confirm=control(ctx,'recoveryWaitConfirm');confirm.onclick();confirm.onclick();
    assert.deepEqual(ctx.sent,[{verb:'WAIT_FOR_RECOVERY',input:{}}]);assert.deepEqual(v,before);
  });
  test(locale+' locale redraw keeps consent local while reload, review and handoff do not send',()=>{
    const ctx=context(view(),locale);open(ctx);ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();
    assert.ok(control(ctx,'recoveryWaitConfirm'));assert.deepEqual(ctx.sent,[]);
    const reloaded=context(structuredClone(ctx.client.view),locale);reloaded.draw();
    assert.ok(offer(reloaded));assert.equal(control(reloaded,'recoveryWaitConfirm'),undefined);assert.deepEqual(reloaded.sent,[]);
    ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();assert.equal(ctx.state.recoveryWait,null);
    assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes(words[ctx.state.locale].recoveryWaitHelp),false);
    assert.deepEqual(ctx.sent,[]);
    const review=context(view(),locale);review.state.review={seat:'p1',kind:'FREE',thread:null,words:'Wait?'};
    review.state.reviewRevision=7;review.draw();assert.equal(offer(review),undefined);assert.deepEqual(review.sent,[]);
  });
  test(locale+' actual server minutes and recovered count render on reload with no names or new command',()=>{
    const v=recovered(),before=structuredClone(v),ctx=context(v,locale);ctx.draw();
    const result=walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id==='recovery-wait-result');assert.ok(result);
    assert.equal(result.attributes.role,'status');
    assert.equal(result.textContent,words[locale].recoveryWaitResult.replace('{0}','137').replace('{1}','2'));
    for(const hidden of ['Private Hero $&','Private Companion','Keeper','p1','p2'])assert.equal(result.textContent.includes(hidden),false);
    assert.deepEqual(ctx.sent,[]);assert.deepEqual(v,before);assert.equal(offer(ctx),undefined);
    ctx.client.view={...v,revision:9};ctx.draw();assert.ok(walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id==='recovery-wait-result'));
    ctx.client.view={phase:'HANDOFF',revision:10,seat:'p2'};ctx.draw();
    assert.equal(walk(ctx.nodes.get('campaign-sheet')).some(node=>node.id==='recovery-wait-result'),false);
  });
}

test('old open and confirmation handlers reject changed game, seat, revision, eligibility or busy state',()=>{
  for(const change of [ctx=>ctx.client.view.revision++,ctx=>ctx.client.view.seat='p2',
    ctx=>ctx.client.gameId='c'.repeat(32),ctx=>delete ctx.client.view.canWaitForRecovery,
    ctx=>ctx.client.view.battle=surgeView().battle,ctx=>ctx.client.busy=true,
    ctx=>ctx.client.pending={},ctx=>ctx.client.fault='TIMEOUT',ctx=>ctx.client.loaded=false,
    ctx=>ctx.state.review={}]) {
    let ctx=context(view(),'EN');ctx.draw();const oldOpen=offer(ctx);change(ctx);oldOpen.onclick();assert.deepEqual(ctx.sent,[]);
    assert.equal(ctx.state.recoveryWait,null);
    ctx=context(view(),'EN');open(ctx);const oldConfirm=control(ctx,'recoveryWaitConfirm');change(ctx);oldConfirm.onclick();
    assert.deepEqual(ctx.sent,[]);ctx.draw();assert.equal(ctx.state.recoveryWait,null);oldConfirm.onclick();assert.deepEqual(ctx.sent,[]);
  }
});

test('real client confirms one empty wait operation and displays authoritative response',async()=>{
  const sent=[],v=view(),after=recovered();
  const client=new CampaignClient({fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));return {ok:true,status:200,json:async()=>({status:200,gameId,view:after})};}});
  Object.assign(client,{view:v,loaded:true,gameId});const ctx=context(v,'EN');ctx.client=client;ctx.send=(verb,input)=>client.command(verb,input);
  open(ctx);assert.deepEqual(sent,[]);const confirm=control(ctx,'recoveryWaitConfirm');confirm.onclick();confirm.onclick();
  while(client.busy)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.length,1);assert.equal(sent[0].verb,'WAIT_FOR_RECOVERY');assert.deepEqual(sent[0].input,{});
  assert.equal(sent[0].expected,7);assert.equal(sent[0].gameId,gameId);assert.deepEqual(client.view,after);
  ctx.draw();assert.ok(walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id==='recovery-wait-result'));
  assert.equal(await client.command('WAIT_FOR_RECOVERY'),false);assert.equal(sent.length,1);
});

test('lost response preserves the original operation; reload reads before an explicit identical retry',async()=>{
  for(const committed of [false,true]) {
    const current=view(),after=recovered(),values=new Map(),wire=[];let lost=true;
    const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
    const fetcher=async(_,request)=>{
      wire.push(request.body);const body=JSON.parse(request.body);
      if(body.operation&&lost){lost=false;throw Error('response lost');}
      return {ok:true,status:200,json:async()=>({status:200,gameId,view:body.operation||committed?after:current})};
    };
    const client=new CampaignClient({storage,fetcher});Object.assign(client,{view:current,loaded:true,gameId});
    assert.equal(await client.command('WAIT_FOR_RECOVERY'),false);const pending=client.pending;
    assert.deepEqual(pending.input,{});const reloaded=new CampaignClient({storage,fetcher});assert.equal(wire.length,1);
    assert.equal(await reloaded.resume(),true);assert.deepEqual(JSON.parse(wire[1]),{});
    assert.deepEqual(reloaded.pending,committed?null:pending);assert.equal(await reloaded.retry(),true);
    assert.equal(wire[2],committed?'{}':wire[0]);assert.equal(reloaded.pending,null);
    assert.equal(wire.filter(body=>JSON.parse(body).operation).length,committed?1:2);
  }
});
