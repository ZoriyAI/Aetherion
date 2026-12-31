import {publicLineText} from './campaign-appearance.mjs';
import {personalRecord} from './campaign-personal-pages.mjs';
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const positive = value => Number.isSafeInteger(value) && value > 0;
// Public ordinals describe the filtered table chronicle, never private event positions.
export function validateChronicleLog(view) {
  if (!Object.hasOwn(view,'chronicleLog')) return;
  const log = view.chronicleLog;
  if (view.phase !== 'PLAY' || !exact(log,'entries,page,pages,total')
    || !positive(log.total) || !positive(log.page) || log.pages !== Math.ceil(log.total / 6) || log.page > log.pages
    || !Array.isArray(log.entries) || log.entries.length !== Math.min(6,log.total - (log.page - 1) * 6)) throw Error('INVALID_RESPONSE');
  for (const [index,entry] of log.entries.entries()) {
    if (!exact(entry,'development,number,reply,seat,words') || !positive(entry.number)
      || !view.company?.heroes?.some(hero => hero.seat === entry.seat)
      || !publicLineText(entry.words,512) || !publicLineText(entry.reply,600) || !publicLineText(entry.development,600)
      || entry.number !== log.total - (log.page - 1) * 6 - index) throw Error('INVALID_RESPONSE');
  }
}
export function chronicleLogRecord(parent,env) {
  const {client,t} = env, log = client.view?.chronicleLog;
  if (client.view?.phase !== 'PLAY' || !log) return;
  personalRecord(parent,env,'chronicle',t('chronicleLog')+' · '+log.total,renderEntry);
}
function renderEntry(parent,entry,{client,add,t}) {
  const hero = client.view.company.heroes.find(hero => hero.seat === entry.seat);
  const item = add(parent,'section','','fact');
  item.setAttribute('data-chronicle-number',String(entry.number));
  item.setAttribute('data-chronicle-seat',entry.seat);
  add(item,'strong',t('factNumber')+' '+entry.number+' · '+hero.character);
  for (const [field,label] of [['words','chronicleAction'],['reply','chronicleReply'],['development','chronicleDevelopment']]) {
    add(item,'p',t(label));
    add(item,'blockquote',entry[field]);
  }
}
