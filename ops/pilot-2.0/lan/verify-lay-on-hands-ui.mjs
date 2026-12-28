import assert from 'node:assert/strict';
// Dedicated ADR-0094 browser observations and fault injection; Kotlin remains authoritative.
export function listen(s,page) {
  page.setDefaultTimeout(30000);
  page.on('pageerror',error=>s.errors.push(error.message));
  page.on('requestfailed',req=>{
    const item={path:new URL(req.url()).pathname,error:req.failure()?.errorText};
    if(s.dropping&&item.path==='/api/campaign') s.expectedFailures.push(item);
    else s.errors.push(item);
  });
  page.on('response',res=>{if(res.status()>=400) s.errors.push(new URL(res.url()).pathname+' '+res.status());});
  page.on('request',request=>{if(request.url()===s.origin+'/api/campaign'&&request.method()==='POST') {
    const body=request.postDataJSON();if(body.verb) s.writes.push(body.verb);
  }});
}
export const stock=view=>view.runtime.resources.find(row=>row.pool==='LAY_ON_HANDS');
export function offer(view) {
  assert.equal(view.phase,'PLAY');assert.ok(view.battle&&!view.battle.ended&&view.battle.next===view.seat);
  const hands=view.layOnHands;assert.ok(hands,'Current Paladin must have a legal touch choice');
  assert.deepEqual(Object.keys(hands).sort(),['inCombat','left','maximum','targets']);
  assert.equal(hands.inCombat,true);assert.ok(hands.left>0);assert.ok(hands.targets.length>=2,'At least two targets prove explicit selection');
  for(const target of hands.targets) {
    assert.deepEqual(Object.keys(target).sort(),['id','name'],'Targets must not expose HP, sheets or condition sources');
    assert.ok(target.id&&target.name);
  }
  assert.equal(new Set(hands.targets.map(target=>target.id)).size,hands.targets.length);
  assert.deepEqual(stock(view),{pool:'LAY_ON_HANDS',left:hands.left,maximum:hands.maximum});
  assert.equal(view.runtime.resources.find(row=>row.pool==='BONUS_ACTION').left,1);
  return hands;
}
export async function at(s,selector,label,selectors=[selector]) {
  await s.page.locator(selector).evaluate(node=>node.scrollIntoView({block:'center'}));
  await s.page.waitForTimeout(230);await s.proof.snapshot(s,label,selectors);
}
async function unchanged(s,stored,writes,label) {
  assert.deepEqual(s.proof.sqlite(s.file),stored,label+' cannot write a campaign');
  assert.equal(s.writes.length,writes,label+' cannot send commands');assert.equal(s.proof.modelCount(),0);
}
async function touch(s,selector) {
  const box=await s.page.locator(selector).boundingBox();
  assert.ok(box&&box.width>=44&&box.height>=44,'Touch target too small: '+selector);
}

async function selectHands(s) {
  await s.page.locator('#hands-target').selectOption(s.choice.target);
  await s.page.locator('#hands-points').fill(String(s.choice.points));
}
async function emptyAndCancel(s,hands) {
  const page=s.page;
  assert.equal(await page.locator('#hands-form').count(),0);
  await at(s,'#hands-open','before-choice',['#hands-open']);await touch(s,'#hands-open');
  await page.locator('#hands-open').tap();
  assert.equal(await page.locator('#hands-target').inputValue(),'','No default target may choose for the player');
  assert.equal(await page.locator('#hands-points').inputValue(),'','No default point expenditure');
  assert.equal(await page.locator('#hands-cleanse').isChecked(),false);
  assert.equal(await page.locator('#hands-submit').isDisabled(),true);
  assert.deepEqual(await page.locator('#hands-target option').evaluateAll(nodes=>nodes.slice(1).map(node=>node.value)),hands.targets.map(target=>target.id));
  await at(s,'#hands-form','empty-choice',['#hands-target','#hands-points','#hands-submit']);
  await page.locator('#hands-target').selectOption(s.choice.target);
  assert.equal(await page.locator('#hands-submit').isDisabled(),true,'Target alone cannot authorize points');
  await page.locator('#hands-points').fill('0');assert.equal(await page.locator('#hands-submit').isDisabled(),true);
  await page.locator('#hands-points').fill(String(hands.left+1));assert.equal(await page.locator('#hands-submit').isDisabled(),true);
  await selectHands(s);assert.equal(await page.locator('#hands-submit').isEnabled(),true);
  await unchanged(s,s.proof.original,0,'Unsubmitted target and amount');
  await page.locator('#hands-cancel').tap();assert.equal(await page.locator('#hands-form').count(),0);
  await unchanged(s,s.proof.original,0,'Closing choice');
}
export async function prepareHands(s) {
  const {state,original,reload,restart}=s.proof,hands=offer(s.view);
  // Read-only saved HP establishes actual injury; the UI receives only eligible names and identities.
  const wounded=hands.targets.filter(target=>state.actors[target.id]?.currentHp>0
    &&state.actors[target.id].currentHp<state.actors[target.id].maxHp);
  assert.ok(wounded.length,'Use a save wounded by an actual engine attack');
  const target=wounded.find(target=>target.id!==s.view.seat)??wounded[0];
  s.choice={target:target.id,points:Math.min(2,hands.left),cleanse:false};s.target=target;
  await at(s,'#hands-cost','pool-and-cost',['#hands-stock','#hands-cost','#hands-timing']);
  await emptyAndCancel(s,hands);
  await reload(s);offer(s.view);await unchanged(s,original,0,'Reload before choice');
  await restart();await reload(s);offer(s.view);
  await at(s,'#hands-open','reopened-before-choice');await unchanged(s,original,0,'Restart before choice');
  await s.page.locator('#hands-open').tap();
  assert.equal(await s.page.locator('#hands-target').inputValue(),'');assert.equal(await s.page.locator('#hands-points').inputValue(),'');
  await selectHands(s);
  for(const selector of ['#hands-target','#hands-points','#hands-submit','#hands-cancel']) await touch(s,selector);
  await at(s,'#hands-form','explicit-choice',['#hands-target','#hands-points','#hands-submit']);
  await unchanged(s,original,0,'Choice rendering');
}
export async function lostHandsResponse(s,before) {
    let resolveCommit,rejectCommit;const committed=new Promise((resolve,reject)=>{resolveCommit=resolve;rejectCommit=reject;});
    const routeHandler=async route=>{
      if(route.request().method()!=='POST'||route.request().postDataJSON().verb!=='LAY_ON_HANDS') return route.continue();
      try {
        s.lostCommand=route.request().postDataJSON();const response=await route.fetch();
        assert.equal(response.status(),200);s.committedReply=await response.json();
        assert.equal(s.committedReply.status,200);s.committedState=s.proof.sqlite(s.file);
        await route.abort('connectionreset');resolveCommit();
      } catch(error) {rejectCommit(error);await route.abort('failed');}
    };
    s.dropping=true;await s.context.route(s.origin+'/api/campaign',routeHandler);
    await Promise.all([s.page.locator('#hands-submit').tap(),committed]);
    await s.page.locator('#stage[aria-busy="false"]').waitFor();
    assert.equal(await s.page.getByRole('button',{name:s.t.retry,exact:true}).isVisible(),true);
    assert.deepEqual(await s.page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation'))),s.lostCommand,
      'A committed but lost result must retain the exact operation');
    s.proof.oneDecision(s,before,s.committedState,s.committedReply.view);
    assert.equal(s.writes.length,1);assert.equal(s.expectedFailures.length,1);
    await s.proof.snapshot(s,'lost-committed-response');
    await s.context.unroute(s.origin+'/api/campaign',routeHandler);s.dropping=false;
    await s.proof.call(s,'LAY_ON_HANDS',()=>s.page.getByRole('button',{name:s.t.retry,exact:true}).tap());
    assert.deepEqual(s.lastCommand,s.lostCommand,'Reconnect must reuse the committed operation');
    assert.deepEqual(s.reply,s.committedReply);assert.deepEqual(s.proof.sqlite(s.file),s.committedState,'Retry cannot debit or append twice');
}

// Both controls use actual speech through the running session. An interface switch must
// translate the existing question, never re-send the words, end a turn or reveal new facts.
export async function switchPrompts(s,words) {
  const {page,locale,proof}=s,other=locale==='EN'?'RU':'EN';
  const cases=[
    ['handsClarify','Я не хочу сейчас использовать Возложение рук.','I do not want to use Lay on Hands now.'],
    ['selfAskEND_TURN','Завершаю ход.','I end my turn.'],
  ];
  const initial=structuredClone(s.view);
  for(const [key,ru,en] of cases) {
    await page.locator('textarea[name="words"]').fill(locale==='EN'?en:ru);
    await page.getByRole('button',{name:s.t.review,exact:true}).tap();
    await proof.call(s,'SPEAK',()=>page.getByRole('button',{name:s.t.confirm,exact:true}).tap());
    assert.equal(s.view.answer.kind,'ASK');assert.equal(s.view.answer.reply,s.t[key]);
    assert.deepEqual(s.view.runtime,initial.runtime);assert.deepEqual(s.view.battle,initial.battle);
    const stored=proof.sqlite(s.file),saved=structuredClone(s.reply),posted=s.writes.length;
    const prompt=language=>page.getByText(words[language][key],{exact:true});
    await prompt(locale).scrollIntoViewIfNeeded();
    await prompt(locale).evaluate(el=>el.scrollIntoView({block:'center'}));
    await page.waitForTimeout(230);
    await proof.snapshot(s,key);
    for(const next of [other,locale]) {
      await page.locator('#lang').tap();
      await prompt(next).waitFor();
      assert.equal(await prompt(next===locale?other:locale).count(),0);
      if(next===other) await proof.call(s,'RESUME',()=>page.reload());
      assert.equal(await prompt(next).count(),1);
      assert.equal(await page.locator('html').getAttribute('lang'),next.toLowerCase());
      assert.deepEqual(proof.sqlite(s.file),stored);assert.deepEqual(s.reply,saved);assert.equal(s.writes.length,posted);
    }
  }
  assert.deepEqual(s.writes,['SPEAK','SPEAK']);assert.equal(proof.modelCount(),0);assert.deepEqual(s.errors,[]);
  await s.context.close();
  return {locale,width:s.width,switchedAndRestored:true,ordersExecuted:0,modelCalls:0,screenshots:s.screenshots};
}
