import {serviceLogRecord} from './campaign-service-log.mjs';
import {hireReceipt} from './campaign-hire.mjs';
import {fact,personLabel} from './campaign-forms.mjs';
const recipients = ['resident:opening','resident:second','resident:third'];
const durations = [1,10,30,60];
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const text = (value,maximum) => typeof value === 'string' && Boolean(value.trim()) && value.length <= maximum;
export const workFields = input => input != null && ['hire','recipient','minutes'].some(key => Object.hasOwn(input,key));
export function workInput(input) {
  return exact(input,'hire,minutes,recipient') && typeof input.hire === 'string'
    && /^hire:[0-9a-f]{32}$/.test(input.hire) && recipients.includes(input.recipient) && durations.includes(input.minutes);
}
export function legalWork(view,input) {
  const offer = view?.activity;
  return view?.phase === 'PLAY' && offer?.kind === 'WORK' && workInput(input)
    && offer.hire === input.hire && offer.recipient === input.recipient && offer.minutes === input.minutes;
}
export const workDecision = (view,verb,input) => ['CANCEL','CONTINUE'].includes(verb) && exact(input,'')
  || verb === 'CONFIRM' && legalWork(view,input);
export function validateWorkView(view) {
  if (Object.hasOwn(view,'lastWork')) validateReceipt(view);
  const offer = view.activity;
  if (offer?.kind !== 'WORK') {
    if (offer && Object.hasOwn(offer,'hire')) throw Error('INVALID_RESPONSE');
    return;
  }
  const people = view.people ?? (view.world ? [view.world] : []);
  if (view.phase !== 'PLAY' || !view.sheet || !exact(offer,'beneficiary,hire,kind,minutes,person,recipient,words,work')
    || !workInput({hire:offer.hire,recipient:offer.recipient,minutes:offer.minutes})
    || !text(offer.person,60) || !text(offer.work,120) || !text(offer.beneficiary,offer.recipient === recipients[0] ? 600 : 120)
    || people[recipients.indexOf(offer.recipient)]?.person !== offer.beneficiary
    || typeof offer.words !== 'string' || !offer.words.trim()
    || view.pending?.seat !== view.seat || view.pending.kind !== 'FREE' || view.pending.words !== offer.words
    || view.rest || view.rally || view.plan || view.parley || view.pack?.offer
    || view.battle && !view.battle.ended) throw Error('INVALID_RESPONSE');
}
function validateReceipt(view) {
  const receipt = view.lastWork;
  if (view.phase !== 'PLAY' || !view.sheet || !exact(receipt,'beneficiary,person,remainingMinutes,status,work')
    || !text(receipt.person,60) || !text(receipt.beneficiary,600) || !text(receipt.work,120)
    || !['RUNNING','DONE','INTERRUPTED'].includes(receipt.status)
    || !Number.isSafeInteger(receipt.remainingMinutes) || receipt.remainingMinutes < 0 || receipt.remainingMinutes > 60
    || (receipt.status === 'RUNNING' ? receipt.remainingMinutes === 0 : receipt.remainingMinutes !== 0)) throw Error('INVALID_RESPONSE');
}
export function workOffer(parent,env) {
  const {client,add,t,button,actions,send} = env;
  const {hire,person,work,recipient,beneficiary,words,minutes} = client.view.activity;
  for (const [key,value] of [['hirePerson',person],['hireWork',work],['workBeneficiary',personLabel(client.view,beneficiary,recipient)],['workMinutes',minutes]]) fact(parent,key,value,env);
  add(parent,'blockquote',words);
  add(parent,'p',t('workHelp')).id = 'work-help';
  add(parent,'p',t('workPrivate'));
  const input = {hire,recipient,minutes};
  button(actions,'confirmWork',() => {
    if (legalWork(client.view,input)) send('CONFIRM',input);
  }).setAttribute('aria-describedby','work-help');
}
function workReceipt(detail,receipt,kit,t) {
  if (!receipt) return;
  kit.add(detail,'strong',t('lastWork'));
  kit.add(detail,'p',receipt.person+' — '+receipt.work);
  kit.add(detail,'p',t('workBeneficiary')+' · '+receipt.beneficiary);
  kit.add(detail,'p',t('WORK_'+receipt.status));
  if (receipt.status === 'RUNNING') kit.add(detail,'p',t('workLeft')+' · '+receipt.remainingMinutes);
}

// The active seat can read the accepted record even while the model or network is unavailable.
export function serviceRecord(parent,env) {
  const {client,add,t} = env;
  if (client.view.phase !== 'PLAY') return;
  if (client.view.serviceLog) return serviceLogRecord(parent,env);
  const {lastHire,lastWork} = client.view;
  if (!lastHire && !lastWork) return;
  const detail = add(parent,'details');
  detail.id = 'service-record';
  const label = lastWork ? t('WORK_'+lastWork.status) : t('lastHire');
  const remaining = lastWork?.status === 'RUNNING' ? ' · '+lastWork.remainingMinutes+' '+t('workUnit') : '';
  add(detail,'summary',label+remaining);
  workReceipt(detail,lastWork,env,t);
  hireReceipt(detail,lastHire,env,t);
}
