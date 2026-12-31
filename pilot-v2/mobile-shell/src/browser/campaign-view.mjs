import {reconcileStepChoice} from './campaign-step.mjs';
import {tableRecords} from './campaign-table-records.mjs';
import {reconcileRecklessChoice} from './campaign-reckless.mjs'; import {rageFacts,rageLabel} from './campaign-rage.mjs';
import {waiting} from './campaign-creation.mjs';
import {isLongRest,longRestControls} from './campaign-long-rest.mjs';
import {reconcileRecoveryWaitChoice,recoveryWaitConfirmation,recoveryWaitOffer,recoveryWaitResult} from './campaign-recovery-wait.mjs';
import {bardicControls,bardicOffer} from './campaign-bardic.mjs';
import {handsControls} from './campaign-hands.mjs';
import {narration,conversationLead,displayAnswer,checkResult,combatEntry,combatAnswer,rebukeOffer,rebukeResult,rebukeContext} from './campaign-check-display.mjs';
import {tacticalMindOffer,windResults} from './campaign-wind.mjs';
import {growthRecord} from './campaign-growth.mjs'; import {battleGrowthRecord} from './campaign-growth-history.mjs';
import {finale,finishOption} from './campaign-finale.mjs';
import {parleyOffer} from './campaign-parley.mjs';
import {journeyActivity} from './campaign-journey.mjs';
import {activity,rest,battle,openBattle,rally} from './campaign-combat.mjs';
import {words} from './campaign-words.mjs';
import {rosterWords} from './campaign-roster-words.mjs';
import {showVocabulary,worldLabel} from './campaign-world-terms.mjs';
import {showAction} from './campaign-appearance.mjs';
import {formKit,creationForm,premiseForm,speechForm,transferForm,fact,review,reviewingBattle,personLabel} from './campaign-forms.mjs';
import {characterSheet} from './campaign-sheet.mjs';
import {incomingGearOffer} from './campaign-gear.mjs';
import {rebukeWindow} from './campaign-validation.mjs';
export function renderCampaign(ctx) {
  const {document,state,client} = ctx; reconcileRecklessChoice(ctx); reconcileStepChoice(ctx); reconcileRecoveryWaitChoice(ctx);
  const t = key => {
    const personal=rageLabel(client.view,state,key);
    const value = personal || (state.bookNames ? words[state.locale][key] : worldLabel(client.view?.company?.worldTerms,state.locale,key));
    if (value === undefined) throw Error('MISSING_MESSAGE:' + key);
    return value;
  };
  const kit = formKit(document,t,{});
  const sheet = document.getElementById('campaign-sheet');
  const actions = document.getElementById('campaign-actions');
  const stage = document.getElementById('stage');
  actions.inert=false;
  if (waiting(ctx,t,stage,kit.add)) return;
  sheet.replaceChildren(); actions.replaceChildren();
  sheet.removeAttribute?.('data-setup-page'); actions.removeAttribute?.('data-setup-actions'); actions.removeAttribute?.('data-rebuke-actions');
  document.documentElement.lang = state.locale === 'RU' ? 'ru' : 'en';
  document.querySelector('.book-title').textContent = t('title');
  const language = document.getElementById('lang');
  language.textContent = t('language');
  language.setAttribute('aria-label',t('switchLanguage'));
  const env = {...ctx,t,...kit,sheet,actions};
  if (client.busy) return notice(env,client.loaded?'waiting':'loading');
  if (client.fault) return failure(env);
  if (client.storageFault) kit.add(sheet,'p',t('storage')).setAttribute('role','alert');
  if (client.pending) {
    notice(env,'recovery');
    kit.button(actions,'retry',() => ctx.send('RETRY'));
    speechEdit(env);
    return;
  }
  if (!client.loaded) return notice(env,'loading');
  if (!client.view) return creationForm(sheet,env);
  const {view} = client; if (view.phase === 'HANDOFF') { state.arcane = null; state.missile = null; state.growthStyle = null; return handoff(env); }
  if (view.finale) return finale(env);
  if (view.phase === 'PLAY') return play(env);
  draft(env);
}
function draft(env) {
  const {client,sheet,add,button,t,actions,send} = env;
  const {view} = client; add(sheet,'h2',t(view.phase === 'DRAFT' ? 'draft' : 'rejected'));
  if (view.phase === 'DRAFT') {
    world(sheet,env);
    showVocabulary(sheet,env);
    for (const hero of view.company.heroes) {
      const labels = rosterWords[env.state.locale];
      const identity = add(sheet,'section','','hero-identity');
      add(identity,'h3',hero.character);
      fact(identity,'gender',labels[hero.gender ?? 'genderUnspecified'],{add,t:key=>labels[key]});
      if (Object.hasOwn(hero,'heritage')) fact(identity,'heritage',hero.heritage,{add,t:key=>labels[key]});
    }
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
  const messages = {'400':'invalid','403':'denied','409':'conflict','INVALID_RESPONSE':'unknown','TIMEOUT':'requestTimeout','RENDER_FAILED':'renderFailed'};
  const text = add(sheet,'p',t(messages[client.fault] ?? 'fault'));
  text.setAttribute('role','alert');
  if (client.pending) add(sheet,'p',t('recovery'));
  button(actions,'retry',() => env.send('RETRY'));
  if (!client.pending || client.pending.verb==='SPEAK' && client.pending.gameId) button(actions,'refresh',() => client.resume());
  speechEdit(env);
}
function speechEdit({client,button,actions,send,add,sheet,t}) {
  if (client.pending?.verb!=='SPEAK' || !client.pending.gameId) return;
  add(sheet,'p',t('speechEditHint'));
  button(actions,'speechEdit',() => send('CHECK_SPEECH'));
}
function handoff({sheet,actions,add,button,t,client,send}) {
  add(sheet,'h2',t('handoff'),'handoff-title');
  add(sheet,'p',t(client.view.seat),'handoff-seat');
  button(actions,'reveal',() => send('REVEAL'));
}
function world(parent, env) {
  const {client,add,t} = env; fact(parent,'place',client.view.world.place,env);
  const people = client.view.people ?? [client.view.world];
  for (const person of people) {
    fact(parent,'person',personLabel(client.view,person.person,person.id),env);
    if (person.down) add(parent,'p',t('residentUnavailable'));
    fact(parent,person.down ? 'residentPreviousNeed' : 'need',person.need,env);
    for (const [key,label] of [['down','residentDown'],['wounded','residentWounded']]) if (person[key]) add(parent,'p',t(label));
  }
  // Keep the original public visit beside later public changes, inside the existing disclosure.
  if (client.view.firstVisitOpening !== undefined) fact(parent,'firstVisitOpening',client.view.firstVisitOpening,env);
  const openingLabel = client.view.firstVisitOpening !== undefined ? 'latestPlaceChange' : people.some(person => person.down) ? 'historicalOpening' : 'opening';
  fact(parent,openingLabel,client.view.world.opening,env);
  for (const key of ['central','side']) fact(parent,key,client.view.world[key],env);
  add(parent,'p',t('optional'),'hint');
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
    narration(detail,combatEntry(event,t),env);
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
function pending(parent, env, {reviewing = false, compact = false} = {}) {
  const {client,add,button,t,actions,send} = env;
  const {view} = client;
  if (!view.pending || view.activity) return;
  if (view.tacticalMind) tacticalMindOffer(parent,env);
  // Keep the reply field in reach on a phone. Never trim the declaration or fold it on confirmation.
  const fold=compact && view.pending.words.length>120;
  const original=fold ? add(parent,'details') : parent;
  add(original,fold ? 'summary' : 'h3',t('pending'));
  add(original,'blockquote',view.pending.words);
  if (!reviewing && !view.tacticalMind) button(actions,'cancel',() => send('CANCEL'));
  if (view.answer?.kind !== 'RULE' && !view.plan) return;
  add(parent,'p',t(view.tacticalMind ? 'mindPending' : view.plan ? 'rulePlan' : 'ruleWait')).setAttribute('role','status');
  if (view.plan) {
    for (const label of ['skill','ability']) fact(parent,label,t(view.plan[label]),env);
    for (const label of ['dc','onSuccess','onFailure']) fact(parent,label,view.plan[label],env);
    if (!view.tacticalMind && view.sheet) button(actions,'roll',() => send('ROLL'));
  }
}
function play(env) {
  const {client,sheet,add,t,state} = env, hero = client.view.company.heroes.find(value => value.seat === client.view.seat);
  const mustDecide = rebukeWindow(client.view);
  add(sheet,'p',t(mustDecide || client.view.battle?.rebukeResult ? 'rebukeNow' : 'active'),'role');
  add(sheet,'h2',hero.character);
  recoveryWaitResult(sheet,env); if (recoveryWaitConfirmation(sheet,env)) return;
  const v=client.view;
  const openSpeech=!journeyActivity(v) && !openBattle(v) && !v.plan && !v.rest && !v.activity &&
    !v.rally && !v.parley && !v.pack?.offer && !v.tacticalMind && !v.parleyMind;
  const free=openSpeech && !v.pending, clarification=openSpeech && Boolean(v.pending) && ['ASK','RULE'].includes(v.answer?.kind);
  const hasLead=conversationLead(env,free,clarification);
  if(!client.view.battle)rageFacts(sheet,env);
  if (mustDecide) {
    rebukeOffer(sheet,env); battle(sheet,env); characterSheet(sheet,env);
    const detail=rebukeContext(sheet,env);
    if (hero.skin) add(detail,'p',hero.skin,'hero-identity'); showAction(detail,env);
    if (client.view.answer) narration(detail,combatAnswer(client.view,t),env);
    history(sheet,env); showVocabulary(sheet,env); return;
  }
  rebukeResult(sheet,client.view.battle ?? {},env); const context=rebukeContext(sheet,env);
  if (hero.skin) add(context,'p',hero.skin,'hero-identity'); showAction(context,env);
  const needsSheet=!client.view.sheet && !client.view.pending && !client.view.activity &&
    !client.view.rest && !openBattle(client.view) && !state.review && !client.view.rally && !client.view.bardicOffer;
  if (needsSheet) characterSheet(sheet,env);
  if (client.view.bardicOffer) return bardicOffer(sheet,env);
  // A speech preview must leave unrelated world commands off the confirmation screen.
  if((free || clarification || reviewingBattle(v)) && state.review && state.reviewRevision===v.revision && state.review.seat===v.seat) {
    if (clarification) {
      narration(sheet,v.ruleAnswer ? {...v.answer,reply:v.ruleAnswer[state.locale]} : v.answer,env);
      pending(sheet,env,{reviewing:true});
    }
    return review(sheet,env,clarification);
  }
  let speech,transfer;
  const focusReply=()=>{
    const input=sheet.querySelector?.('textarea[name=words]');
    input?.focus?.({preventScroll:true}); (input??speech)?.scrollIntoView?.({block:'center'});
  };
  if (clarification) env.button(env.actions,'clarifyAction',focusReply);
  const sessionInSheet = openBattle(v) && (v.battle.rebukeResult || (!v.battle.reaction && !v.battle.sneak && !v.parley && !v.parleyMind && !v.tacticalMind));
  const nextEvening = !sessionInSheet && !free && !clarification && !journeyActivity(v) && env.button(env.actions,'CONTINUE',() => env.send('CONTINUE'));
  if (client.view.battle?.sneak) {
    battle(sheet,env);
    history(sheet,env);
    if (nextEvening) env.actions.append(nextEvening);
    return;
  }
  if (client.view.parleyMind) return tacticalMindOffer(sheet,env);
  if (client.view.tacticalMind) return pending(sheet,env);
  windResults(sheet,env); handsControls(sheet,env); bardicControls(sheet,env);
  const combat = openBattle(client.view);
  const growthDue=['CHOOSE','EARNED'].includes(client.view.growth?.mode);
  if (!combat && growthDue) growthRecord(sheet,env);
  if (client.view.parley) return parleyOffer(sheet,env);
  if (client.view.pack?.offer) return incomingGearOffer(sheet,env);
  if (client.view.rally) return rally(sheet,env);
  if (v.answer && !hasLead) narration(context,displayAnswer(v,state.locale,t),env);
  if (free && v.sheet && !state.review && !v.recent?.length) add(sheet,'p',t('firstTurnHelp'),'first-turn-help');
  tableRecords(sheet,env,combat);
  checkResult(sheet,env);
  pending(sheet,env,{compact:clarification});
  activity(sheet,env);
  if (isLongRest(client.view)) longRestControls(sheet,env); else rest(sheet,env);
  battle(sheet,env);
  recoveryWaitOffer(sheet,env);
  if (combat) {
    battleGrowthRecord(sheet,env);
    if (nextEvening) env.actions.append(nextEvening);
  }
  if (!client.view.plan && !client.view.rest && !client.view.activity && (!combat || !combat.reaction && combat.next === client.view.seat)) {
    if (state.review) review(sheet,env,clarification); else speech=speechForm(sheet,env,clarification);
  }
  if (!client.view.pending && !state.review && !client.view.activity && !client.view.rest && !openBattle(client.view)) transfer=transferForm(sheet,env);
  if (free && !state.review && !needsSheet && speech && !growthDue) {
    const jump=(label,target)=>env.button(env.actions,label,()=>target.scrollIntoView?.({block:'center'}));
    env.button(env.actions,'toSpeech',focusReply);
    if(transfer) jump('toTransfer',transfer);
  }
  if (!combat && !growthDue) growthRecord(sheet,env);
  if (!needsSheet && !journeyActivity(client.view)) characterSheet(sheet,env);
  finishOption(sheet,env);
  showVocabulary(sheet,env);
  const detail = add(sheet,'details');
  add(detail,'summary',t('world'));
  world(detail,env);
  history(sheet,env);
  if ((free || clarification || sessionInSheet) && !state.review) env.button(sheet,'CONTINUE',() => env.send('CONTINUE'));
}
