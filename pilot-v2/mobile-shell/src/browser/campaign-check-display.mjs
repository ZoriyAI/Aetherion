import {sceneConsequence,sharedScene,addressedMessage} from './campaign-appearance.mjs';
import {spellRiderActions} from './campaign-spellwords.mjs';
import {rebukeWindow} from './campaign-validation.mjs';
import {orderAnswer} from './campaign-order-words.mjs';
import {skills,words} from './campaign-words.mjs';
import {fact} from './campaign-forms.mjs';
import {frenzyResultKey} from './campaign-frenzy.mjs';

export function narration(parent, value, env) {
  const {add,t} = env;
  add(parent,'h3',t(value.kind));
  sceneParagraphs(parent,value,env);
}

// The dialogue precedes class resources, but a forced decision or a combat
// result retains its priority. Never fill an empty turn from another screen.
export function conversationLead(env,free,clarification) {
  const {client:{view:v},state,sheet,add,t}=env;
  if(v.battle || v.bardicOffer || state.review || !(free || clarification))return false;
  const scene=free && sharedScene(v);
  const opening=free && v.sheet && !v.recent?.length && v.world?.opening;
  if(!v.answer && !scene && !opening)return false;
  const lead=add(sheet,'section','','current-scene');
  if(v.answer)narration(lead,displayAnswer(v,state.locale,t),env);
  else if(scene){
    add(lead,'h3',t('sharedScene'));
    const message=addressedMessage(v);
    if(message) addressedQuote(lead,message,env);
    sceneParagraphs(lead,scene,env);
  } else fact(lead,'opening',opening,env);
  return true;
}

// Keep one verbatim text node for reading and speech. Expansion is a local view change only.
function addressedQuote(lead,message,{add,t}) {
  lead.setAttribute('data-addressed','');
  add(lead,'strong',message.speaker);
  const quote=add(lead,'blockquote',message.words);
  if([...message.words].length<=190)return;
  quote.id='addressed-words';
  const toggle=add(lead,'button',t('readQuote'),'quote-toggle');
  toggle.type='button';
  toggle.setAttribute('aria-controls',quote.id);
  let expanded=false;
  toggle.setAttribute('aria-expanded','false');
  toggle.onclick=()=>{
    expanded=!expanded;
    toggle.setAttribute('aria-expanded',String(expanded));
    toggle.textContent=t(expanded?'collapseQuote':'readQuote');
  };
}

export function displayAnswer(view,locale,t) {
  return view.ruleAnswer?{...view.answer,reply:view.ruleAnswer[locale]}:combatAnswer(view,t);
}

// The server already resolved every modifier. Keep each explanation with its confirmed damage.
export function attackResult(facts,combat,env) {
  const {t,add}=env;
  spellSaveResult(facts,combat,env);
  if (combat.hit != null) fact(facts,'attackOutcome',t(combat.hit ? 'hit' : 'miss'),env);
  if (combat.damage != null) fact(facts,'damage',combat.damage,env);
  if (combat.frenzyDice !== undefined) add(facts,'p',t(frenzyResultKey(combat)));
  if (combat.potentCantrip === true) fact(facts,'potentCantrip',t('potentCantripResult'),env);
}

// Keep answer, chronicle and ending consistent with the server's public speech projection.
export function sceneParagraphs(parent,record,{add,t}) {
  add(parent,'p',record.reply);
  const extra=sceneConsequence(record);
  if (extra) add(parent,'p',checkDevelopment(extra,t));
}

export function checkResult(parent, env) {
  const result = env.client.view.lastRoll;
  if (!result) return;
  env.add(parent,'h3',env.t('lastRoll'));
  if (Array.isArray(result.dice)) fact(parent,'dice',result.dice.join(' · '),env);
  for (const [label,key] of [['die','roll'],['total','total'],['dc','dc'],['outcome','outcome']]) fact(parent,label,result[key],env);
  env.add(parent,'p',env.t(result.success ? 'success' : 'failure'));
}

export function spellSaveResult(parent, combat, env) {
  if (!combat.spellSave) return;
  const {target,ability,dc,success,automaticFailure} = combat.spellSave;
  const {t} = env;
  fact(parent,'spellSave',[
    combat.members.find(member => member.id === target).name,t(ability),t('dc') + ' ' + dc,
    t(automaticFailure ? 'saveAutomaticFailure' : success ? 'saveSuccess' : 'saveFailure'),
  ].join(' · '),env);
}

function rebukeName(view, combat, id) {
  return combat.members?.find(member => member.id === id)?.name
    ?? (id === 'npc' ? (combat.person ?? view.world.person) : view.company.heroes.find(hero => hero.seat === id)?.character);
}
export function rebukeOffer(parent, env) {
  const {client,add,t,button,actions,send} = env;
  if (!rebukeWindow(client.view)) return;
  const combat = client.view.battle;
  actions.setAttribute('data-rebuke-actions','');
  const section=add(parent,'section','','rebuke-focus'); section.id='rebuke-offer';
  section.setAttribute('aria-labelledby','rebuke-title');
  add(section,'h3',t('spell:hellish-rebuke')).id='rebuke-title';
  add(section,'p',t('rebukeAttacker')+': '+rebukeName(client.view,combat,combat.rebuke.attacker)+' · '+t('rebukeIncomingDamage')+': '+combat.rebuke.damage);
  const slots=client.view.runtime?.slots?.find(slot=>[1,2,3].includes(slot.circle) && slot.used < slot.maximum);
  const left=slots?.maximum-slots?.used;
  const change=Number.isSafeInteger(left) && left>0 ? ' '+t('rebukeRemaining')+' '+left+' → '+(left-1)+'.' : '';
  if (slots) add(section,'p',t('circle') + ': ' + slots.circle).id = 'rebuke-slot-circle';
  add(section,'p',t('rebukeDecision')+change).id = 'rebuke-decision';
  add(section,'p',t(slots?.circle === 3 ? 'rebukeEffectThird' : slots?.circle === 2 ? 'rebukeEffectSecond' : 'rebukeEffect')+' '+combat.rebuke.dc+'.').id = 'rebuke-effect';
  const details=add(section,'details'); add(details,'summary',t('rebukeMore'));
  add(details,'p',t('HELLISH_REBUKEHelp')).id = 'rebuke-help';
  for (const [accept,key] of [[true,'castRebuke'],[false,'declineRebuke']]) {
    button(actions,key,() => send('REACT',{accept,spell:'spell:hellish-rebuke'}))
      .setAttribute('aria-describedby','rebuke-title rebuke-decision rebuke-effect');
  }
}
export function rebukeResult(parent, combat, env) {
  if (!combat.rebukeResult) return;
  const {client,add,t} = env, result = combat.rebukeResult;
  const section = add(parent,'section','','rebuke-focus'); section.id = 'rebuke-result'; section.setAttribute('role','status');
  add(section,'h3',t('rebukeResultTitle'));
  add(section,'p',t('spell:hellish-rebuke')+' · '+t('target')+': '+rebukeName(client.view,combat,result.target));
  add(section,'p',t('damage')+': '+result.damage+' · '+t('rebukeFire'),'rebuke-damage');
  add(section,'p',t(result.automaticFailure ? 'saveAutomaticFailure' : result.success ? 'rebukeHalfDamage' : 'rebukeFullDamage')+' '+t('dc')+' '+result.dc+'.');
  add(section,'p',combat.ended ? t(combat.outcome) : t('battleNext')+': '+(combat.members?.find(member => member.id === combat.acting)?.name ?? t(combat.next)));
}
export function rebukePresentation(parent, env) {
  const {client,add,t}=env, combat=client.view.battle;
  if (!rebukeWindow(client.view) && !combat?.rebukeResult) return parent;
  const details=add(parent,'details'); add(details,'summary',t('rebukeBattleDetails')); return details;
}
export function rebukeContext(parent, {client,add,t}) {
  if (!rebukeWindow(client.view) && !client.view.battle?.rebukeResult) return parent;
  const detail=add(parent,'details'); add(detail,'summary',t('rebukeContext')); return detail;
}
// The save stores a locale-independent skill key in a resolved check. Match only
// the complete mechanical line, never user names, quotes or arbitrary narration.
export function checkDevelopment(text,t) {
  const match = /^([A-Z_]+) · (-?\d+ \/ \d+)$/u.exec(text);
  return match && skills.includes(match[1]) ? t(match[1]) + ' · ' + match[2] : text;
}

export function concentrationName(id,t) {
  if (id == null) return t('none');
  if (id.startsWith('spell:') && Object.hasOwn(words.RU,id) && Object.hasOwn(words.EN,id)) return t(id);
  return t('activeEffect');
}

export function spellSlots(parent,slots,kit,t,value) {
  kit.add(parent,'strong',t('slots'));
  if (!slots.length) kit.add(parent,'p',t('none'));
  for (const slot of slots) {
    value('circle',slot.circle); value('usedSlots',slot.used + ' / ' + slot.maximum);
    value('shortRestRecovery',t(slot.shortRestRecovery ? 'recovers' : 'doesNotRecover'));
  }
}

// Translate complete pairs of server announcements in old and current journals.
// The GM's prose, proper names and the player's original words stay untouched.
const duelEnds = ['duelWon','duelLost','duelStable','duelPeace'];
const partyEnds = ['partyWon','partyLost','partyStable','partyPeace','lastFoePeace'];
export function combatEntry(event,t) {
  const record = event.gm;
  if (record?.kind !== 'SCENE' || event.hero?.kind !== 'FREE' || typeof record.development !== 'string') return record;
  const closed = record.reply === words.RU.fightEnded;
  const party = closed || record.reply === words.RU.challengeOpening;
  if (!party && record.reply !== words.RU.duelOpening) return record;
  const label = party ? 'partyOpponents' : 'duelOpponent';
  const development = record.development;
  if (!development.startsWith(words.RU[label]) || !development.endsWith('.') || development.includes('\n')) return record;
  const ending = (party ? partyEnds : duelEnds).find(key => development.endsWith('. ' + words.RU[key]));
  if (party && closed !== Boolean(ending)) return record;
  const names = development.slice(words.RU[label].length, ending ? -2-words.RU[ending].length : -1);
  if (!names.trim()) return record;
  return {...record,reply:t(closed ? 'fightEnded' : party ? 'challengeOpening' : 'duelOpening'),
    development:t(label) + names + '.' + (ending ? ' ' + t(ending) : '')};
}

export function combatAnswer(view,t) {
  const {answer} = view;
  const order = orderAnswer(view,t);
  if (order) return order;
  if (view.phase === 'PLAY' && answer.kind === 'ASK' && answer.development === '' && !view.pending
    && view.company?.heroes?.find(hero => hero.seat === view.seat)?.basis === 'PALADIN'
    && ['RU','EN'].some(locale => answer.reply === words[locale].handsClarify)) return {...answer,reply:t('handsClarify')};
  if (answer.kind === 'ASK' && view.pending?.kind === 'FREE' && answer.development === '') {
    const label = ['clarifyTarget','clarifySeller','clarifyAid'].find(key => words.RU[key] === answer.reply);
    if (label) return {...answer,reply:t(label)};
  }
  const last = view.recent?.at(-1);
  if (!last?.gm || last.gm.kind !== answer.kind || last.gm.reply !== answer.reply
    || last.gm.development !== answer.development) return answer;
  return combatEntry(last,t);
}

export function spellRiders(parent,combat,env) {
  if (!combat.spellRiders?.length) return;
  const {add,t}=env,detail=add(parent,'details');
  add(detail,'summary',t('spellRiders'));
  for (const rider of combat.spellRiders) {
    const row=add(detail,'section','','fact');
    add(row,'strong',t(rider.spell));
    fact(row,'effectSource',combat.members.find(member => member.id === rider.source).name,env);
    fact(row,'target',combat.members.find(member => member.id === rider.target).name,env);
    add(row,'p',t(spellRiderActions[rider.spell]+'Rider'));
  }
}

// A result exists only when the server projects the resolved Help attempt.
// Never infer success from a die face or the member's down flag.
export function stabilizationResult(parent,combat,env) {
  if (!combat.stabilization) return;
  const {add,t}=env,result=combat.stabilization;
  const section=add(parent,'section','','fact');section.id='stabilization-result';section.setAttribute('role','status');
  add(section,'strong',t('stabilizationResult'));
  fact(section,'target',combat.members.find(member => member.id === result.target).name,env);
  fact(section,'stabilizationCheck',t('WIS') + ' · ' + t('MEDICINE'),env);
  fact(section,'dc',result.dc,env);fact(section,'total',result.total,env);
  add(section,'p',t(result.success ? 'stabilizationSuccess' : 'stabilizationFailure'));
}
