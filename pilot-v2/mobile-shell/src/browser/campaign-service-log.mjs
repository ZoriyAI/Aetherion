import {personalRecord} from './campaign-personal-pages.mjs';
import {hireReceipt} from './campaign-hire.mjs';
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const integer = value => Number.isSafeInteger(value) && value >= 0;
const text = (value,maximum) => typeof value === 'string' && Boolean(value.trim()) && value.length <= maximum;
export function validateServiceLog(view) {
  if (Object.hasOwn(view,'activeLog')) validateActive(view);
  if (!Object.hasOwn(view,'serviceLog')) return;
  const log = view.serviceLog;
  if (view.phase !== 'PLAY' || !view.sheet || !exact(log,'entries,page,pages,running,total')
    || !integer(log.total) || log.total < 1 || !integer(log.running) || log.running > log.total
    || !integer(log.page) || log.page < 1 || log.pages !== Math.ceil(log.total / 6) || log.page > log.pages
    || !Array.isArray(log.entries) || log.entries.length !== Math.min(6,log.total - (log.page - 1) * 6)) throw Error('INVALID_RESPONSE');
  for (const entry of log.entries) validateEntry(entry);
  if (log.entries.filter(entry => entry.status === 'RUNNING').length !== Math.max(0,Math.min(6,log.running - (log.page - 1) * 6))) throw Error('INVALID_RESPONSE');
  let previous = null;
  for (const entry of log.entries) {
    if (entry.status === 'RUNNING' && previous && (previous.status !== 'RUNNING'
      || previous.minute + previous.minutes > entry.minute + entry.minutes)) throw Error('INVALID_RESPONSE');
    previous = entry;
  }
}
function validateActive(view) {
  const {activeLog:log,serviceLog,minute} = view;
  if (!serviceLog || !integer(minute) || !exact(log,'entries,page,pages,total')
    || !integer(log.total) || log.total < 1 || log.total > serviceLog.total - serviceLog.running
    || !integer(log.page) || log.page < 1 || log.pages !== Math.ceil(log.total / 6) || log.page > log.pages
    || !Array.isArray(log.entries) || log.entries.length !== Math.min(6,log.total - (log.page - 1) * 6)) throw Error('INVALID_RESPONSE');
  let number = (log.page - 1) * 6, started = 0;
  for (const entry of log.entries) {
    validateEntry(entry);
    if (entry.kind !== 'HIRE' || entry.number <= number || entry.number > serviceLog.total - serviceLog.running
      || entry.minute < started || entry.minute > minute || !entry.remainingMinutes
      || entry.remainingMinutes !== 1440 - (minute - entry.minute)) throw Error('INVALID_RESPONSE');
    number = entry.number; started = entry.minute;
  }
}
function validateEntry(entry) {
  if (!entry || !['HIRE','WORK'].includes(entry.kind)
    || !exact(entry,entry.kind === 'HIRE' ? 'kind,minute,number,person,place,priceCp,remainingMinutes,work'
      : 'beneficiary,kind,minute,minutes,number,person,place,remainingMinutes,status,work')
    || !integer(entry.number) || entry.number < 1 || !integer(entry.minute)
    || !text(entry.person,60) || !text(entry.work,120) || !text(entry.place,600)
    || !integer(entry.remainingMinutes)) throw Error('INVALID_RESPONSE');
  if (entry.kind === 'HIRE') {
    if (![0,20,200].includes(entry.priceCp) || entry.remainingMinutes > 1440) throw Error('INVALID_RESPONSE');
  } else if (!text(entry.beneficiary,600) || ![1,10,30,60].includes(entry.minutes)
    || !['RUNNING','DONE','INTERRUPTED'].includes(entry.status) || entry.remainingMinutes > entry.minutes
    || (entry.status === 'RUNNING' ? entry.remainingMinutes === 0 : entry.remainingMinutes !== 0)) throw Error('INVALID_RESPONSE');
}
export function serviceLogRecord(parent,env) {
  const {client,t} = env, log = client.view.serviceLog;
  if (client.view.activeLog) personalRecord(parent,env,'active',t('activeLog')+' · '+client.view.activeLog.total,renderActive);
  personalRecord(parent,env,'service',t('serviceLog')+' · '+log.total+' · '+t('serviceRunning')+' '+log.running,renderEntry);
}
function renderActive(parent,entry,{add,t}) {
  const item = add(parent,'section','','fact');
  item.setAttribute('data-active-number',String(entry.number));
  add(item,'strong',entry.person+' · '+t('serviceNumber')+' '+entry.number);
  add(item,'p',entry.work+' · '+entry.place);
  add(item,'p',t('hireLeft')+' · '+entry.remainingMinutes);
}
function renderEntry(parent,entry,env) {
  const {add,t} = env, item = add(parent,'section','','fact');
  item.setAttribute('data-service-kind',entry.kind); item.setAttribute('data-service-number',String(entry.number));
  add(item,'strong',t(entry.kind === 'HIRE' ? 'serviceHire' : 'serviceWork')+' · '+t('serviceNumber')+' '+entry.number);
  if (entry.kind === 'HIRE') hireReceipt(item,entry,env,key => t(key === 'lastHire' ? 'serviceHire' : key));
  else {
    add(item,'p',entry.person+' — '+entry.work);
    add(item,'p',t('workBeneficiary')+' · '+entry.beneficiary);
    add(item,'p',t('WORK_'+entry.status));
    add(item,'p',t('workMinutes')+' · '+entry.minutes);
    if (entry.status === 'RUNNING') add(item,'p',t('workLeft')+' · '+entry.remainingMinutes);
  }
  add(item,'p',t('place')+' · '+entry.place);
  add(item,'p',t('serviceMinute')+' · '+entry.minute);
}
