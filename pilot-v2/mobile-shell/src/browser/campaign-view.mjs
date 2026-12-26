import {words} from './campaign-words.mjs';
import {formKit,creationForm,premiseForm,speechForm,transferForm} from './campaign-forms.mjs';
import {characterSheet} from './campaign-sheet.mjs';
export function renderCampaign(ctx) {
  const {document,state,client} = ctx;
  const t = key => {
    const value = words[state.locale][key];
    if (value === undefined) throw Error('MISSING_MESSAGE:' + key);
    return value;
  };
  const kit = formKit(document,t,{});
  const sheet = document.getElementById('campaign-sheet');
  const actions = document.getElementById('campaign-actions');
  const stage = document.getElementById('stage');
  if (waiting(ctx,t,stage)) return;
  sheet.replaceChildren(); actions.replaceChildren();
  document.documentElement.lang = state.locale === 'RU' ? 'ru' : 'en';
  document.querySelector('.book-title').textContent = t('title');
  document.getElementById('lang').textContent = state.locale === 'RU' ? 'EN' : 'RU';
  const env = {...ctx,t,...kit,sheet,actions};
  if (client.busy) return notice(env,'waiting');
  if (client.fault) return failure(env);
  if (client.storageFault) kit.add(sheet,'p',t('storage')).setAttribute('role','alert');
  if (client.pending) {
    notice(env,'recovery');
    kit.button(actions,'retry',() => client.retry());
    return;
  }
  if (!client.loaded) return notice(env,'loading');
  if (!client.view) return creationForm(sheet,env);
  const {view} = client;
  if (view.phase === 'HANDOFF') return handoff(env);
  if (view.phase === 'PLAY') return play(env);
  draft(env);
}
function waiting({document,client},t,stage) {
  const status = document.getElementById('campaign-status');
  if (status) status.textContent = client.busy ? t('waiting') : '';
  stage.setAttribute('aria-busy',String(client.busy));
  document.getElementById('lang').disabled = Boolean(client.busy);
  if (client.busy && client.loaded) {
    for (const control of stage.querySelectorAll?.('button,input,select,textarea') ?? []) control.disabled = true;
    return true;
  }
}
function draft(env) {
  const {client,sheet,add,button,t,actions,send} = env;
  const {view} = client;
  add(sheet,'h2',t(view.phase === 'DRAFT' ? 'draft' : 'rejected'));
  if (view.phase === 'DRAFT') {
    world(sheet,env);
    button(actions,'accept',() => send('ACCEPT'));
    button(actions,'reject',() => send('REJECT'));
    if (view.canUndo) button(actions,'undo',() => send('UNDO'));
  } else add(sheet,'p',t('revise'));
  premiseForm(sheet,env);
}
function notice({sheet,add,t}, key) {
  const text = add(sheet,'p',t(key));
  text.setAttribute('role','status');
}
function failure(env) {
  const {sheet,actions,add,button,t,client} = env;
  const messages = {'400':'invalid','403':'denied','409':'conflict','INVALID_RESPONSE':'unknown'};
  const text = add(sheet,'p',t(messages[client.fault] ?? 'fault'));
  text.setAttribute('role','alert');
  if (client.pending) add(sheet,'p',t('recovery'));
  button(actions,'retry',() => client.retry());
  if (!client.pending) button(actions,'refresh',() => client.resume());
}
function handoff({sheet,actions,add,button,t,client,send}) {
  add(sheet,'h2',t('handoff'));
  add(sheet,'p',t(client.view.seat));
  button(actions,'reveal',() => send('REVEAL'));
}
function fact(parent, label, content, {add,t}) {
  const box = add(parent,'section','','fact');
  add(box,'strong',t(label));
  add(box,'p',String(content));
}
function world(parent, env) {
  const {client,add,t} = env;
  fact(parent,'place',client.view.world.place,env);
  for (const person of client.view.people ?? [client.view.world]) {
    for (const key of ['person','need']) fact(parent,key,person[key],env);
    for (const [key,label] of [['down','residentDown'],['wounded','residentWounded']]) {
      if (person[key]) add(parent,'p',t(label));
    }
  }
  for (const key of ['opening','central','side']) fact(parent,key,client.view.world[key],env);
  add(parent,'p',t('optional'),'hint');
}
function narration(parent, value, env) {
  const {add,t} = env;
  add(parent,'h3',t(value.kind));
  add(parent,'p',value.reply);
  if (value.development) add(parent,'p',value.development);
}
function history(parent, env) {
  const {client,add,t} = env;
  const detail = add(parent,'details');
  add(detail,'summary',t('history'));
  if (!client.view.recent?.length) add(detail,'p',t('emptyHistory'));
  for (const event of client.view.recent ?? []) {
    const hero = client.view.company.heroes.find(item => item.seat === event.hero.seat);
    add(detail,'h3',hero?.character ?? t(event.hero.seat));
    add(detail,'p',t(event.hero.kind));
    add(detail,'blockquote',event.hero.words);
    narration(detail,event.gm,env);
  }
  const decisions = add(parent,'details');
  add(decisions,'summary',t('decisions'));
  for (const [seat,choices] of Object.entries(client.view.decisions ?? {})) {
    add(decisions,'h3',client.view.company.heroes.find(hero => hero.seat === seat)?.character ?? t(seat));
    for (const [thread,kind] of Object.entries(choices)) {
      add(decisions,'strong',t(thread));
      add(decisions,'p',t(kind));
    }
  }
}
function checkResult(parent, env) {
  const result = env.client.view.lastRoll;
  if (!result) return;
  env.add(parent,'h3',env.t('lastRoll'));
  if (Array.isArray(result.dice)) fact(parent,'dice',result.dice.join(' · '),env);
  for (const [label,key] of [['die','roll'],['total','total'],['dc','dc'],['outcome','outcome']]) fact(parent,label,result[key],env);
  env.add(parent,'p',env.t(result.success ? 'success' : 'failure'));
}
function pending(parent, env) {
  const {client,add,button,t,actions,send} = env;
  const {view} = client;
  if (!view.pending || view.activity) return;
  add(parent,'h3',t('pending'));
  add(parent,'blockquote',view.pending.words);
  button(actions,'cancel',() => send('CANCEL'));
  if (view.answer?.kind !== 'RULE' && !view.plan) return;
  add(parent,'p',t(view.plan ? 'rulePlan' : 'ruleWait')).setAttribute('role','status');
  if (view.plan) {
    for (const label of ['skill','ability']) fact(parent,label,t(view.plan[label]),env);
    for (const label of ['dc','onSuccess','onFailure']) fact(parent,label,view.plan[label],env);
    if (view.sheet) button(actions,'roll',() => send('ROLL'));
  }
}
function review(parent, env) {
  const {state,client,add,t,button,draw,send,actions} = env;
  if (state.reviewRevision !== client.view.revision || state.review.seat !== client.view.seat) { state.review = null; return speechForm(parent,env); }
  add(parent,'h3',t('confirmTitle'));
  add(parent,'p',t(state.review.kind));
  if (state.review.thread) add(parent,'p',t(state.review.thread));
  add(parent,'blockquote',state.review.words);
  button(actions,'confirm',() => send('SPEAK',{line:state.review,confirmed:true}));
  button(actions,'change',() => { state.review = null; draw(); });
}
function play(env) {
  const {client,sheet,add,t,state} = env;
  const hero = client.view.company.heroes.find(value => value.seat === client.view.seat);
  add(sheet,'p',t('active'),'role');
  add(sheet,'h2',hero.character);
  if (client.view.answer) narration(sheet,client.view.answer,env);
  checkResult(sheet,env);
  pending(sheet,env);
  activity(sheet,env);
  rest(sheet,env);
  battle(sheet,env);
  const combat = openBattle(client.view);
  if (!client.view.plan && !client.view.rest && !client.view.activity && (!combat || !combat.reaction && combat.next === client.view.seat)) {
    if (state.review) review(sheet,env); else speechForm(sheet,env);
  }
  if (!client.view.pending && !state.review && !client.view.activity && !client.view.rest && !openBattle(client.view)) transferForm(sheet,env);
  characterSheet(sheet,env);
  const detail = add(sheet,'details');
  add(detail,'summary',t('world'));
  world(detail,env);
  history(sheet,env);
}
function encounterPerson(view, encounter) {
  if (encounter.person != null) return encounter.person;
  if (view.people?.length > 1) throw Error('INVALID_RESPONSE');
  return view.world.person;
}
function openBattle(view) { return view.battle && !view.battle.ended ? view.battle : null; }
function activity(parent, env) {
  const {client,add,button,t,actions,send,document} = env;
  const proposal = client.view.activity;
  if (!proposal) return;
  add(parent,'h3',t(proposal.kind));
  if (client.view.pending) add(parent,'blockquote',client.view.pending.words);
  button(actions,'cancel',() => send('CANCEL'));
  if (proposal.kind !== 'DUEL') return button(actions,'confirmActivity',() => send('CONFIRM'));
  fact(parent,'person',encounterPerson(client.view,proposal),env);
  add(parent,'p',t('duelFacts'));
  const values = env.state.activityForm ??= {};
  const kit = formKit(document,t,values);
  const form = kit.add(parent,'form');
  const speed = kit.select(form,'speed','speed',[['',t('choose')],['30','30'],['35','35']]);
  speed.inputMode = 'numeric';
  kit.add(form,'p',t('speedHelp'));
  kit.button(form,'confirmActivity',null,true);
  form.onsubmit = event => {
    event.preventDefault();
    if (form.reportValidity()) send('CONFIRM',{speed:Number(values.speed)});
  };
}
function rest(parent, env) {
  const {client,add,button,t,actions,send} = env;
  const result = client.view.rest;
  if (!result) return;
  add(parent,'h3',t('SHORT'));
  if (result.face != null) fact(parent,'die',result.face,env);
  fact(parent,'healed',result.healed,env);
  if (result.canSpend) button(actions,'REST_SPEND',() => send('REST_SPEND'));
  button(actions,'REST_FINISH',() => send('REST_FINISH'));
}
function battle(parent, env) {
  const {client,add,button,t,actions,send} = env;
  const combat = client.view.battle;
  if (!combat) return;
  add(parent,'h3',t('battle'));
  fact(parent,'person',encounterPerson(client.view,combat),env);
  if (combat.healed != null) fact(parent,'healed',combat.healed,env);
  for (const key of ['round','distance']) fact(parent,key,combat[key],env);
  if (combat.dice.length) fact(parent,'dice',combat.dice.join(' · '),env);
  if (combat.hit != null) fact(parent,'attackOutcome',t(combat.hit ? 'hit' : 'miss'),env);
  if (combat.damage != null) fact(parent,'damage',combat.damage,env);
  if (combat.ended) return add(parent,'p',t(combat.outcome));
  fact(parent,'battleNext',t(combat.next),env);
  if (combat.reaction && combat.next === client.view.seat) {
    if (combat.legal.includes('ACCEPT')) button(actions,'acceptReaction',() => send('REACT',{accept:true}));
    if (combat.legal.includes('ACCEPT_WEAPON')) button(actions,'acceptWeaponReaction',() => send('REACT',{accept:true,weapon:true}));
    button(actions,'declineReaction',() => send('REACT',{accept:false}));
    return;
  }
  if (combat.next === 'npc') return button(actions,'NPC_STEP',() => send('NPC_STEP'));
  if (combat.next !== client.view.seat) return;
  cureHelp(parent,env);
  for (const order of combat.legal) {
    const control = button(actions,order,() => send('BATTLE',{order}));
    if (order === 'CURE_SELF') control.setAttribute('aria-describedby',
      'cure-cost cure-explicit' + (client.view.runtime && client.view.runtime.currentHp === client.view.runtime.maxHp ? ' cure-full-hp' : ''));
  }
}
function cureHelp(parent,{client,add,t}) {
  if (client.view.battle.legal.includes('CURE_SELF')) {
    add(parent,'p',t('cureCost')).id = 'cure-cost';
    add(parent,'p',t('cureExplicit')).id = 'cure-explicit';
    const runtime = client.view.runtime;
    if (runtime && runtime.currentHp === runtime.maxHp) add(parent,'p',t('cureFullHp'),'hint').id = 'cure-full-hp';
  }
}
