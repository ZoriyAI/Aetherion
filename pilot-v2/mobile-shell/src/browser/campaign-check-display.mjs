import {orderAnswer} from './campaign-order-words.mjs';
import {skills,words} from './campaign-words.mjs';
import {fact} from './campaign-forms.mjs';

export function spellSaveResult(parent, combat, env) {
  if (!combat.spellSave) return;
  const {target,ability,dc,success,automaticFailure} = combat.spellSave;
  const {t} = env;
  fact(parent,'spellSave',[
    combat.members.find(member => member.id === target).name,t(ability),t('dc') + ' ' + dc,
    t(automaticFailure ? 'saveAutomaticFailure' : success ? 'saveSuccess' : 'saveFailure'),
  ].join(' · '),env);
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
