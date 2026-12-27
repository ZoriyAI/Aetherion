import assert from 'node:assert/strict';
// Shared browser observations; no API commands, fixture writes, providers or startup here.
export async function openingVisibility(s) {
  const selectors=s.view.parleyMind?['#tactical-mind-summary','#tactical-mind-help','#tactical-mind-cost']
    :s.view.tacticalMind?['#tactical-mind-summary','#tactical-mind-help']
    :s.view.windResult?['#second-wind-summary']:[];
  if(!selectors.length) return;
  const evidence=await s.page.evaluate(selectors=>{
    const viewport=window.visualViewport, left=viewport?.offsetLeft??0,top=viewport?.offsetTop??0;
    const right=left+(viewport?.width??innerWidth),bottom=top+(viewport?.height??innerHeight);
    const actions=document.getElementById('campaign-actions'),actionRect=actions?.getBoundingClientRect();
    const activeActions=actions&&getComputedStyle(actions).visibility!=='hidden'&&actionRect.width>0&&actionRect.height>0;
    return selectors.map(selector=>{
      const nodes=document.querySelectorAll(selector),node=nodes[0],rect=node?.getBoundingClientRect();
      if(!node) return {selector,count:nodes.length,visible:false};
      let clip={left,top,right,bottom},visible=rect.width>0&&rect.height>0;
      for(let parent=node;parent;parent=parent.parentElement) {
        const style=getComputedStyle(parent),box=parent.getBoundingClientRect();
        visible=visible&&style.visibility!=='hidden'&&style.visibility!=='collapse'&&style.display!=='none'&&Number(style.opacity)>0;
        if(parent!==node&&/(auto|scroll|hidden|clip)/.test(style.overflowX)) {clip.left=Math.max(clip.left,box.left);clip.right=Math.min(clip.right,box.right);}
        if(parent!==node&&/(auto|scroll|hidden|clip)/.test(style.overflowY)) {clip.top=Math.max(clip.top,box.top);clip.bottom=Math.min(clip.bottom,box.bottom);}
      }
      const covered=Boolean(activeActions&&rect.left<actionRect.right&&rect.right>actionRect.left&&rect.top<actionRect.bottom&&rect.bottom>actionRect.top);
      return {selector,count:nodes.length,visible,rect:rect.toJSON(),clip,covered,
        fullyVisible:visible&&!covered&&rect.left>=clip.left&&rect.top>=clip.top&&rect.right<=clip.right&&rect.bottom<=clip.bottom,
        sheetScrollTop:document.getElementById('campaign-sheet').scrollTop};
    });
  },selectors);
  for(const item of evidence) {
    assert.equal(item.count,1,'One opening element required: '+item.selector);
    assert.equal(item.sheetScrollTop,0,'Check the unscrolled opening after reload: '+item.selector);
    assert.equal(item.fullyVisible,true,'Opening element must fit viewport without action overlap: '+JSON.stringify(item));
  }
  (s.openingVisibility??=[]).push({revision:s.view.revision,elements:evidence});
}
export async function visibleLocaleText(s,label) {
  const chunks=await s.page.evaluate(()=>{
    const out=[],walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),v=window.visualViewport;
    const viewport={left:v?.offsetLeft??0,top:v?.offsetTop??0,right:(v?.offsetLeft??0)+(v?.width??innerWidth),bottom:(v?.offsetTop??0)+(v?.height??innerHeight)};
    for(let node;node=walker.nextNode();) {
      const text=node.textContent.trim();if(!text||node.parentElement.closest('script,style,template,option')) continue;
      let visible=true,clip={...viewport};
      for(let parent=node.parentElement;parent;parent=parent.parentElement) {
        const style=getComputedStyle(parent),box=parent.getBoundingClientRect();
        if(style.display==='none'||style.visibility!=='visible'||Number(style.opacity)===0) {visible=false;break;}
        if(parent.tagName==='DETAILS'&&!parent.open&&!parent.querySelector(':scope > summary')?.contains(node)) {visible=false;break;}
        if(/(auto|scroll|hidden|clip)/.test(style.overflowX)) {clip.left=Math.max(clip.left,box.left);clip.right=Math.min(clip.right,box.right);}
        if(/(auto|scroll|hidden|clip)/.test(style.overflowY)) {clip.top=Math.max(clip.top,box.top);clip.bottom=Math.min(clip.bottom,box.bottom);}
      }
      const range=document.createRange();range.selectNodeContents(node);
      if(visible&&[...range.getClientRects()].some(r=>r.width>0&&r.height>0&&r.left<clip.right&&r.right>clip.left&&r.top<clip.bottom&&r.bottom>clip.top))
        out.push({text,node:node.parentElement.id?'#'+node.parentElement.id:node.parentElement.tagName.toLowerCase()});
    }
    return out;
  });
  for(const item of chunks) {
    const script=s.locale==='EN'?/\p{Script=Cyrillic}+/u:/\p{Script=Latin}+/u;
    const token=item.text.match(script)?.[0];
    assert.equal(token,undefined,'MIXED_LOCALE '+JSON.stringify({locale:s.locale,state:label,token,node:item.node}));
  }
  return chunks.map(item=>item.text).join('\n');
}
// ADR-0091 assertions read saved and projected facts; all mutations remain actual client clicks.
const order=step=>step.order??step.key;
const log=state=>state.battle?.decisions??state.party?.decisions;
export function validateParleySeed(state) {
  const mind=state.parleyMind,step=log(state)?.at(-1),actor=state.actors[state.base.active];
  assert.equal(state.base.phase,'PLAY');assert.ok(mind&&actor&&step,'Use a real pending combat Influence seed');
  assert.equal(order(step),'INFLUENCE');assert.equal(step.influence.reception,'HESITANT');
  assert.equal(mind.offer.line.seat,state.base.active);assert.equal(mind.offer.line.kind,'FREE');
  assert.equal(mind.offer.recipient,step.influence.recipient);assert.equal(mind.offer.ceasefire,step.influence.ceasefire);
  assert.ok(step.rolls.length&&step.rolls.every(die=>die.sides===20&&die.result>=1&&die.result<=20));
  assert.ok(mind.lines.onAgreement&&mind.lines.onRefusal);assert.notEqual(mind.lines.onAgreement,mind.lines.onRefusal);
  assert.equal(state.base.story.group.heroes.find(hero=>hero.seat===state.base.active).basis,'FIGHTER');
  assert.ok(state.growth.gains[state.base.active],'The fighter must already have earned level 2');
  assert.equal(actor.resources.find(row=>row.pool==='ACTION').left,0,'Influence action is already paid');
}
async function hiddenReplies(s,values) {
  const wire=JSON.stringify(s.reply),dom=await s.page.locator('body').textContent();
  for(const line of values) {
    assert.equal(wire.includes(line),false,'Unselected private reply leaked in the response');
    assert.equal(dom.includes(line),false,'Unselected private reply leaked into the DOM');
  }
}
async function parleyControls(s) {
  const view=s.view,mind=view.parleyMind,state=s.source.original.state,offer=state.parleyMind.offer;
  assert.equal(view.phase,'PLAY');assert.equal(view.seat,offer.line.seat);assert.ok(mind);
  assert.deepEqual(Object.keys(mind).sort(),['ceasefire','dc','dice','person','roll','skill','total','words']);
  assert.equal(mind.words,offer.line.words);assert.equal(mind.ceasefire,offer.ceasefire);assert.equal(mind.skill,log(state).at(-1).influence.skill);
  const recipient=['OPENING','SECOND','THIRD'].indexOf(offer.recipient);assert.ok(recipient>=0);
  assert.equal(mind.person,(view.people??[view.world])[recipient].person);
  assert.deepEqual(mind.dice,log(state).at(-1).rolls.map(die=>die.result));assert.ok(mind.dice.includes(mind.roll));assert.ok(mind.total<mind.dc);
  for(const key of ['battle','pending','plan']) assert.equal(view[key],null);assert.equal(view.parley,undefined);
  assert.equal(view.runtime.resources.find(row=>row.pool==='ACTION').left,0);
  assert.deepEqual(await s.page.locator('#campaign-actions button').allTextContents(),[s.t.CONTINUE,s.t.mindUse,s.t.mindDecline]);
  assert.equal(await s.page.locator('#campaign-sheet button,#campaign-sheet textarea,#campaign-sheet input,#campaign-sheet select').count(),0);
  const text=await s.page.locator('#campaign-sheet').innerText(),hero=view.company.heroes.find(hero=>hero.seat===view.seat);
  for(const expected of [hero.character,mind.person,mind.words,s.t[mind.skill],s.t.mindCombatCost,s.t.mindHelp,String(mind.total),String(mind.dc)])
    assert.ok(text.includes(expected),'Missing speaker, recipient, saved request, check or explicit cost');
  for(const key of ['mindUse','mindDecline']) {
    const control=s.page.getByRole('button',{name:s.t[key],exact:true});assert.equal(await control.isVisible(),true);
    const box=await control.boundingBox();assert.ok(box&&box.width>=44&&box.height>=44);
  }
  await hiddenReplies(s,Object.values(state.parleyMind.lines));
}
export async function prepareParley(s,{reload,snapshot}) {
  assert.equal(s.writes.length,0);await parleyControls(s);await reload(s);await parleyControls(s);
  await snapshot(s,'pending-after-reload');
}
function preservedRuntime(before,after,spent) {
  const pools=before.resources.map(row=>row.pool==='SECOND_WIND'?{...row,left:row.left-(spent?1:0)}:row);
  assert.deepEqual(after,{...before,resources:pools},'Only successful Tactical Mind may spend the shared pool; action, bonus, reaction and HP are preserved');
}
export async function resolveParley(s,{call,reload,snapshot,sqlite}) {
  const before=structuredClone(s.view),stored=sqlite(s.file),mind=before.parleyMind,state=stored.state,steps=log(state);
  await call(s,'TACTICAL_MIND',()=>s.page.getByRole('button',{name:s.t[s.use?'mindUse':'mindDecline'],exact:true}).tap());
  const view=s.view,after=sqlite(s.file),result=view.parleyMindResult,attempt=after.state.parleys.attempts.at(-1),newSteps=log(after.state).slice(steps.length);
  const command=s.commands.at(-1);assert.deepEqual(command.input,{use:s.use});assert.equal(command.seat,before.seat);assert.equal(command.expected,before.revision);
  assert.equal(view.revision,before.revision+1);assert.equal(view.seat,before.seat);assert.equal(view.parleyMind,undefined);
  if(s.use) {
    assert.deepEqual(Object.keys(result).sort(),['dc','face','spent','total']);assert.ok(Number.isInteger(result.face)&&result.face>=1&&result.face<=10);
    assert.equal(result.total,mind.total+result.face);assert.equal(result.dc,mind.dc);assert.equal(result.spent,result.total>=mind.dc);
    const boost=newSteps.filter(step=>order(step)==='INFLUENCE_MIND');assert.equal(boost.length,1);
    assert.deepEqual(boost[0].rolls,[{sides:10,result:result.face}]);assert.deepEqual(boost[0].influence,steps.at(-1).influence);
    assert.equal(newSteps.flatMap(step=>step.rolls??[]).length,1,'Exactly one new die after explicit use');
    assert.equal(attempt.total,result.total);assert.equal(attempt.agreed,result.spent);
  } else {
    assert.equal(result,undefined);assert.deepEqual(log(after.state),steps,'Declining cannot append a die or Influence command');
    assert.equal(attempt.total,mind.total);assert.equal(attempt.agreed,false);
  }
  preservedRuntime(before.runtime,view.runtime,attempt.agreed);assert.equal(view.minute,before.minute);
  assert.equal(after.state.parleys.attempts.length,state.parleys.attempts.length+1);
  assert.deepEqual(attempt.terms,steps.at(-1).influence);assert.equal(attempt.operation,command.operation);assert.equal(attempt.revision,view.revision);
  assert.equal(after.state.base.story.history.length,state.base.story.history.length+1);
  const exchange=after.state.base.story.history.at(-1),lines=state.parleyMind.lines;
  assert.deepEqual(exchange.hero,state.parleyMind.offer.line);assert.equal(exchange.gm.reply,view.answer.reply);
  assert.ok(view.answer.reply.includes(attempt.agreed?lines.onAgreement:lines.onRefusal));
  await hiddenReplies(s,[attempt.agreed?lines.onRefusal:lines.onAgreement]);
  assert.equal(after.events.length,stored.events.length+1);assert.deepEqual(after.events.slice(0,-1),stored.events);assert.equal(after.events.at(-1)[3],'TACTICAL_MIND');
  assert.equal(view.battle.ended,mind.ceasefire&&attempt.agreed,'Duel ceasefire follows the final check only');
  await reload(s);await hiddenReplies(s,[attempt.agreed?lines.onRefusal:lines.onAgreement]);
  for(const key of ['mindUse','mindDecline']) assert.equal(await s.page.getByRole('button',{name:s.t[key],exact:true}).count(),0);
  const visible=await s.page.locator('#campaign-sheet').innerText();assert.ok(visible.includes(view.answer.reply));
  if(s.use) for(const token of [s.t.TACTICAL_MIND,String(result.face),String(result.total),s.t[result.spent?'mindSpent':'mindKept']]) assert.ok(visible.includes(token));
  await snapshot(s,'result-after-reload');
  return {original:mind,result:result??null,agreed:attempt.agreed,newDice:s.use?1:0,selectedReply:view.answer.reply,unchosenReplyPrivate:true};
}
