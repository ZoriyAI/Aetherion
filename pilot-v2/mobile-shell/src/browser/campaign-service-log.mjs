import {hireReceipt} from './campaign-hire.mjs';
const exact = (value,keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const integer = value => Number.isSafeInteger(value) && value >= 0;
const text = (value,maximum) => typeof value === 'string' && Boolean(value.trim()) && value.length <= maximum;
export function validateServiceLog(view) {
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
export async function readServicePage(client,page,request) {
  const view = client.view, gameId = client.gameId;
  if (client.busy || client.pending || client.fault || !client.loaded || view?.phase !== 'PLAY'
    || !gameId || !view.serviceLog || !Number.isSafeInteger(page) || page < 1 || page > view.serviceLog.pages) return false;
  const current = () => client.view === view && client.gameId === gameId;
  client.busy = true; client.serviceFault = null; client.serviceTarget = page; client.serviceOpen = true;
  client.changed(client);
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(),client.timeoutMs);
  try {
    const result = await request({gameId,seat:view.seat,expected:view.revision,servicePage:page},client.fetcher,controller.signal);
    if (!current()) return false;
    if (result.view?.phase !== 'PLAY' || result.view.seat !== view.seat || result.view.revision !== view.revision
      || result.view.serviceLog?.page !== page) throw Error('INVALID_RESPONSE');
    client.adopt(result.view,result.gameId);
    return true;
  } catch (error) {
    if (!current()) return false;
    if (error.message === '409') {
      await client.refreshAfterConflict(controller.signal);
      if (client.view?.phase === 'PLAY') client.serviceFault = '409';
    } else client.serviceFault = error.message;
    return false;
  } finally {
    clearTimeout(timeout); client.busy = false; client.changed(client);
  }
}
export function serviceLogRecord(parent,env) {
  const {client,add,t,button} = env, log = client.view.serviceLog;
  const detail = add(parent,'details'); detail.id = 'service-record'; detail.open = Boolean(client.serviceOpen);
  detail.ontoggle = () => { client.serviceOpen = detail.open; };
  add(detail,'summary',t('serviceLog')+' · '+log.total+' · '+t('serviceRunning')+' '+log.running);
  const entries = add(detail,'div'); entries.id = 'service-log-entries';
  for (const entry of log.entries) renderEntry(entries,entry,env);
  const status = add(detail,'p',t('servicePage')+' '+log.page+' / '+log.pages);
  status.id = 'service-page-status'; status.setAttribute('aria-live','polite');
  if (client.serviceFault) {
    add(detail,'p',t(client.serviceFault === '409' ? 'conflict' : client.serviceFault === 'INVALID_RESPONSE' ? 'unknown' : 'fault')).setAttribute('role','alert');
    const retry = button(detail,'retry',() => client.servicePage(client.serviceFault === '409' ? log.page : client.serviceTarget));
    retry.id = 'service-page-retry';
  }
  if (log.pages < 2) return;
  const controls = add(detail,'div','','form-actions');
  for (const [id,key,page,disabled] of [['prev','servicePrevious',log.page-1,log.page===1],['next','serviceNext',log.page+1,log.page===log.pages]]) {
    const control = button(controls,key,() => client.servicePage(page));
    control.id = 'service-page-'+id; control.disabled = disabled;
  }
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
