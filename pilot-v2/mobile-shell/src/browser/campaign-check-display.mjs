import {skills,words} from './campaign-words.mjs';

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

// Older campaigns persist these two server announcements as text. Match the
// full pair only in recent events. Never change recorded prompts or player words.
export function combatEntry(event,t) {
  const record = event.gm;
  if (record?.kind !== 'SCENE' || event.hero?.kind !== 'FREE' || typeof record.development !== 'string') return record;
  const party = record.reply === 'Вызов брошен.';
  if (!party && record.reply !== 'Началась схватка.') return record;
  const match = (party ? /^Противники — (.+)\.$/u : /^Противник — (.+)\.$/u).exec(record.development);
  if (!match || !match[1].trim()) return record;
  return {...record,reply:t(party ? 'challengeOpening' : 'duelOpening'),
    development:t(party ? 'partyOpponents' : 'duelOpponent') + match[1] + '.'};
}
