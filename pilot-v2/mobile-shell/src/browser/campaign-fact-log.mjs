import {weaponId} from './campaign-purchase.mjs';
import {personalRecord} from './campaign-personal-pages.mjs';
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const positive = value => Number.isSafeInteger(value) && value > 0;
const text = (value,maximum) => typeof value === 'string' && Boolean(value.trim()) && value.length <= maximum;
export function validateFactLog(view) {
  if (!Object.hasOwn(view,'factLog')) return;
  const log = view.factLog;
  if (view.phase !== 'PLAY' || !view.sheet || !exact(log,'entries,page,pages,total')
    || !positive(log.total) || !positive(log.page) || log.pages !== Math.ceil(log.total / 6) || log.page > log.pages
    || !Array.isArray(log.entries) || log.entries.length !== Math.min(6,log.total - (log.page - 1) * 6)) throw Error('INVALID_RESPONSE');
  for (const [index,entry] of log.entries.entries()) {
    validateEntry(entry);
    if (entry.number !== log.total - (log.page - 1) * 6 - index) throw Error('INVALID_RESPONSE');
  }
}
function validateEntry(entry) {
  if (!entry || !['PURCHASE','AID'].includes(entry.kind)
    || !exact(entry,entry.kind === 'PURCHASE' ? 'kind,number,person,place,priceCp,weapon' : 'kind,number,person,place,words')
    || !positive(entry.number) || !text(entry.person,600) || !text(entry.place,600)) throw Error('INVALID_RESPONSE');
  if (entry.kind === 'PURCHASE' ? !positive(entry.priceCp) || !weaponId(entry.weapon)
    : !text(entry.words,512)) throw Error('INVALID_RESPONSE');
}
export function factLogRecord(parent,env) {
  const {client,t} = env, log = client.view?.factLog;
  if (client.view?.phase !== 'PLAY' || !log) return;
  personalRecord(parent,env,'fact',t('factLog')+' · '+log.total,renderEntry);
}
function renderEntry(parent,entry,{add,t}) {
  const item = add(parent,'section','','fact');
  item.setAttribute('data-fact-kind',entry.kind); item.setAttribute('data-fact-number',String(entry.number));
  add(item,'strong',t(entry.kind === 'PURCHASE' ? 'factPurchase' : 'factAid')+' · '+t('factNumber')+' '+entry.number);
  add(item,'p',t(entry.kind === 'PURCHASE' ? 'seller' : 'factRecipient')+' · '+entry.person);
  add(item,'p',t('place')+' · '+entry.place);
  if (entry.kind === 'PURCHASE') {
    add(item,'p',t('purchaseWeapon')+' · '+t(entry.weapon));
    add(item,'p',t('factPaid')+' · '+entry.priceCp);
  } else add(item,'blockquote',entry.words);
}
