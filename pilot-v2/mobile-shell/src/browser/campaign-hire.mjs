import {fact,personLabel} from './campaign-forms.mjs';
const rates = {SKILLED:200,UNTRAINED:20,FAVOR:0};
const copper = value => Number.isSafeInteger(value) && value >= 0;
const text = (value,maximum,empty=false) => typeof value === 'string' && value.length <= maximum
  && (empty || Boolean(value.trim()));
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
export const hireFields = input => input != null && Object.hasOwn(input,'contact');
export function hireInput(input) {
  return exact(input,'contact,priceCp') && typeof input.contact === 'string'
    && /^service:[0-9a-f]{32}$/.test(input.contact) && copper(input.priceCp);
}
export function legalHire(view,input) {
  const offer = view?.activity;
  return view?.phase === 'PLAY' && offer?.kind === 'HIRE' && hireInput(input)
    && offer.contact === input.contact && offer.priceCp === input.priceCp
    && (offer.rate === 'FAVOR' && offer.priceCp === 0 || copper(view.purseCp) && view.purseCp >= offer.priceCp);
}
export function hireDecision(view,verb,input) {
  return ['CANCEL','CONTINUE'].includes(verb) && exact(input,'')
    || verb === 'CONFIRM' && legalHire(view,input);
}
export function validateHireView(view) {
  if (Object.hasOwn(view,'lastHire')) {
    const bill = view.lastHire;
    if (view.phase !== 'PLAY' || !view.sheet || !exact(bill,'person,priceCp,remainingMinutes,work')
      || !text(bill.person,60) || !text(bill.work,120) || !Object.values(rates).includes(bill.priceCp)
      || !copper(bill.remainingMinutes) || bill.remainingMinutes > 1440) throw Error('INVALID_RESPONSE');
  }
  const offer = view.activity;
  if (offer?.kind !== 'HIRE') {
    if (offer && hireFields(offer)) throw Error('INVALID_RESPONSE');
    return;
  }
  if (view.phase !== 'PLAY' || !view.sheet || !exact(offer,'asset,contact,kind,person,priceCp,rate,witness,work')
    || !hireInput({contact:offer.contact,priceCp:offer.priceCp})
    || typeof offer.witness !== 'string' || !offer.witness.trim()
    || !text(offer.person,60) || !text(offer.work,120) || !text(offer.asset,80,true)
    || offer.rate === 'UNTRAINED' && offer.asset !== ''
    || !Object.hasOwn(rates,offer.rate) || offer.priceCp !== rates[offer.rate]
    || offer.rate !== 'FAVOR' && !copper(view.purseCp)
    || view.rest || view.rally || view.plan || view.parley || view.pack?.offer
    || view.battle && !view.battle.ended) throw Error('INVALID_RESPONSE');
}
export function hireOffer(parent,env) {
  const {client,add,t,button,actions,send} = env;
  const {contact,witness,person,work,asset,rate,priceCp} = client.view.activity;
  for (const [key,value] of [['hireWitness',personLabel(client.view,witness)],['hirePerson',person],['hireWork',work],['hireRate',t('HIRE_'+rate)]]) fact(parent,key,value,env);
  if (asset) fact(parent,'hireAsset',asset,env);
  fact(parent,'hirePriceCp',priceCp,env);
  const input = {contact,priceCp}, enough = legalHire(client.view,input);
  if (copper(client.view.purseCp)) {
    fact(parent,'purseCp',client.view.purseCp,env);
    fact(parent,enough ? 'remainingCp' : 'missingCp',Math.abs(client.view.purseCp-priceCp),env);
  }
  add(parent,'p',t('hireDay')).id = 'hire-day';
  if (asset) add(parent,'p',t('hireAssetHelp'));
  add(parent,'p',t('hirePrivate'));
  add(parent,'p',t(rate === 'FAVOR' ? 'hireFavorHelp' : enough ? 'hireHelp' : 'insufficientFunds')).id = 'hire-help';
  const confirm = button(actions,rate === 'FAVOR' ? 'confirmFavor' : 'confirmHire',() => {
    if (legalHire(client.view,input)) send('CONFIRM',input);
  });
  confirm.disabled = !enough;
  confirm.setAttribute('aria-describedby','hire-day hire-help');
}
export function hireReceipt(detail,hire,kit,t) {
  if (hire) {
    kit.add(detail,'strong',t('lastHire'));
    kit.add(detail,'p',hire.person+' — '+hire.work);
    kit.add(detail,'p',t('paidCp')+' · '+hire.priceCp);
    kit.add(detail,'p',hire.remainingMinutes ? t('hireLeft')+' · '+hire.remainingMinutes : t('hireOver'));
  }
}
