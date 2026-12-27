import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {base,offer,result,context,buttons,operation,gameId} from './campaign-parley-mind-fixture.mjs';

test('combat Tactical Mind accepts all four Charisma skills, one or two original d20s, signed total and exact public recipient',()=>{
  assert.equal(validateCampaignView(base()).parleyMind,undefined);
  for(const skill of ['PERSUASION','INTIMIDATION','PERFORMANCE','DECEPTION']) for(const dice of [[7],[7,12],[7,7]]) {
    const view=offer(skill,dice);assert.equal(validateCampaignView(view),view);
  }
  const signed=offer();signed.parleyMind.total=-3;assert.equal(validateCampaignView(signed),signed);
  const other=offer();other.people=[{person:'Keeper',need:'Need',wounded:false,down:false},{person:'Porter',need:'Help',wounded:false,down:false}];
  other.parleyMind.person='Porter';assert.equal(validateCampaignView(other),other);
});
test('combat result survives a continuing or ended battle with the last use spent and legacy views unchanged',()=>{
  for(const spent of [false,true]) for(const ended of [false,true]) {
    const view=result(spent,ended);assert.equal(validateCampaignView(view),view);
    if(ended) {view.battle.dice=[];assert.equal(validateCampaignView(view),view);}
  }
});
test('combat choice reuses exact TACTICAL_MIND boolean wire and permits empty CONTINUE recovery',()=>{
  for(const [verb,input] of [['TACTICAL_MIND',{use:true}],['TACTICAL_MIND',{use:false}],['CONTINUE',{}]]) {
    const command=commandFor(offer(),verb,input,null,operation,gameId);assert.equal(validateRecovery(command),command);
    assert.deepEqual(command,{operation,expected:7,seat:'p1',verb,input,gameId});
  }
});
for(const locale of ['RU','EN']) {
  test(locale+' existing Tactical Mind card renders saved parley and four localized skills without automatic sends',()=>{
    for(const skill of ['PERSUASION','INTIMIDATION','PERFORMANCE','DECEPTION']) {
      const view=offer(skill),t=words[locale];
      if(locale==='RU') {view.company.heroes[0].character='Воин';view.parleyMind.person=view.world.person='Страж';view.parleyMind.words='Предлагаю прекратить бой.';}
      const ctx=context(view,locale),before=structuredClone(view);ctx.draw();
      const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
      for(const text of [t.TACTICAL_MIND,t[skill],t.CHA,t.mindHelp,t.mindCombatCost,t.mindPending,
        view.parleyMind.person,view.parleyMind.words,'7 · 12','12','15']) assert.ok(root.textContent.includes(text),text);
      assert.deepEqual(buttons(actions).map(node=>node.textContent),[t.CONTINUE,t.mindUse,t.mindDecline]);
      assert.equal(buttons(root).length,0);assert.deepEqual(ctx.sent,[]);assert.deepEqual(view,before);
      if(locale==='RU') assert.doesNotMatch(root.textContent,/TACTICAL_MIND|SECOND_WIND|PERSUASION|INTIMIDATION|PERFORMANCE|DECEPTION|\bCHA\b|\bDC\b|1d10/);
      buttons(actions)[1].onclick();buttons(actions)[2].onclick();buttons(actions)[0].onclick();
      assert.deepEqual(ctx.sent,[{verb:'TACTICAL_MIND',input:{use:true}},{verb:'TACTICAL_MIND',input:{use:false}},{verb:'CONTINUE',input:{}}]);
      ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.equal(ctx.sent.length,3);
      ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();
      for(const text of [view.parleyMind.person,view.parleyMind.words,t.TACTICAL_MIND,'7 · 12']) assert.equal(root.textContent.includes(text),false);
      assert.deepEqual(buttons(actions).map(node=>node.textContent),[words[ctx.state.locale].reveal]);
    }
  });
  test(locale+' combat result displays d10, final total, DC and actual resource consequence beside the NPC reply',()=>{
    for(const spent of [false,true]) for(const ended of [false,true]) {
      const ctx=context(result(spent,ended),locale),t=words[locale];ctx.draw();const root=ctx.nodes.get('campaign-sheet');
      for(const text of [t.TACTICAL_MIND,t[spent?'mindSpent':'mindKept'],t.dc,String(spent?15:14),'The keeper replies.']) assert.ok(root.textContent.includes(text),text);
      assert.equal(buttons(ctx.nodes.get('campaign-actions')).some(node=>[t.mindUse,t.mindDecline].includes(node.textContent)),false);
      ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();
      assert.equal(root.textContent.includes(t[spent?'mindSpent':'mindKept']),false);assert.equal(root.textContent.includes('The keeper replies.'),false);
    }
  });
}
test('CONTINUE preserves combat choice and a lost reply retries one exact operation while suppressing double input',async()=>{
  const sent=[];let lost=false;
  const client=new CampaignClient({random:{getRandomValues:values=>values.fill(1)},fetcher:async(_url,options)=>{
    const body=JSON.parse(options.body);sent.push(body);
    if(!body.operation||body.verb==='CONTINUE') return {ok:true,status:200,json:async()=>({status:200,view:offer(),gameId})};
    if(!lost) {lost=true;throw Error('lost');}
    return {ok:true,status:200,json:async()=>({status:200,view:{...result(),revision:8},gameId})};
  }});
  assert.equal(await client.resume(),true);assert.equal(await client.command('CONTINUE'),true);assert.deepEqual(client.view.parleyMind,offer().parleyMind);
  assert.equal(await client.command('TACTICAL_MIND',{use:true}),false);const pending=structuredClone(client.pending);
  assert.equal(await client.command('TACTICAL_MIND',{use:false}),false);assert.equal(await client.command('CONTINUE'),false);
  assert.equal(await client.retry(),true);assert.deepEqual(sent.at(-1),pending);assert.equal(client.pending,null);assert.equal(client.view.parleyMindResult.spent,true);
});
test('reload retains the exact decision only at the same canonical revision and clears it on handoff',async()=>{
  const pending=commandFor(offer(),'TACTICAL_MIND',{use:false},null,operation,gameId);
  for(const [view,stale] of [[offer(),false],[{...offer(),revision:8},true],[{phase:'HANDOFF',revision:8,seat:'p2'},true]]) {
    const sent=[],client=new CampaignClient({storage:{getItem:()=>JSON.stringify(pending),setItem(){}},fetcher:async(_url,options)=>{
      sent.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({status:200,view,gameId})};
    }});
    assert.equal(await client.resume(),true);assert.equal(client.pending===null,stale);assert.deepEqual(sent,[{}]);
  }
});
