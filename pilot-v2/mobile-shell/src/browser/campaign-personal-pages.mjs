import {CampaignAttempt,requireTime} from './campaign-operation.mjs';
// Personal journal reads are ephemeral projections, never replayable commands.
export const personalJournals = ['service','fact','active','chronicle'];
export function resetPersonalPages(client,previous,view) {
  const changed = !previous || previous.seat !== view?.seat || previous.revision !== view?.revision || view?.phase !== 'PLAY';
  for (const kind of personalJournals) if (changed || !view?.[kind+'Log']) {
    client[kind+'Open'] = false; client[kind+'Fault'] = null; client[kind+'Target'] = null;
  }
}
export function validatePersonalPages(input,view) {
  for (const kind of personalJournals) {
    if (!Object.hasOwn(input,kind+'Page') && view?.[kind+'Log'] && view[kind+'Log'].page !== 1) throw Error('INVALID_RESPONSE');
  }
}
export async function readPersonalPage(client,kind,page,request) {
  const view = client.view, gameId = client.gameId, log = view?.[kind+'Log'];
  if (client.busy || client.pending || client.fault || !client.loaded || view?.phase !== 'PLAY'
    || !gameId || !log || !Number.isSafeInteger(page) || page < 1 || page > log.pages) return false;
  const current = () => client.view === view && client.gameId === gameId;
  const attempt = new CampaignAttempt(client);
  client[kind+'Fault'] = null; client[kind+'Target'] = page; client[kind+'Open'] = true;
  try {
    attempt.start();
    const result = await request({gameId,seat:view.seat,expected:view.revision,[kind+'Page']:page},client.fetcher,attempt.signal);
    requireTime(attempt.signal);
    if (!current()) return false;
    if (result.gameId !== gameId || result.view?.phase !== 'PLAY' || result.view.seat !== view.seat
      || result.view.revision !== view.revision || result.view[kind+'Log']?.page !== page) throw Error('INVALID_RESPONSE');
    validateReadCounts(view,result.view);
    client.adopt(result.view,result.gameId);
    return true;
  } catch (error) {
    if (!current()) return false;
    await personalReadFailure(client,kind,attempt.failure(error),attempt.signal,current,gameId,view.seat);
    return false;
  } finally {
    attempt.finish();
  }
}
function validateReadCounts(previous,view) {
  for (const kind of personalJournals) {
    const before = previous[kind+'Log'], after = view[kind+'Log'];
    if (Boolean(before) !== Boolean(after) || before && (before.total !== after.total
      || before.running !== after.running)) throw Error('INVALID_RESPONSE');
  }
}
async function personalReadFailure(client,kind,code,signal,current,gameId,seat) {
  if (code !== '409') { client[kind+'Fault'] = code; return; }
  const refreshed = await client.refreshAfterConflict(signal,current);
  if (refreshed && client.gameId === gameId && client.view?.phase === 'PLAY'
    && client.view.seat === seat && client.view[kind+'Log']) client[kind+'Fault'] = '409';
}
export function personalRecord(parent,env,kind,title,renderEntry) {
  const {client,add} = env, log = client.view[kind+'Log'];
  const detail = add(parent,'details'); detail.id = kind+'-record'; detail.open = Boolean(client[kind+'Open']);
  detail.ontoggle = () => { client[kind+'Open'] = detail.open; };
  add(detail,'summary',title);
  const entries = add(detail,'div'); entries.id = kind+'-log-entries';
  for (const entry of log.entries) renderEntry(entries,entry,env);
  personalControls(detail,env,kind,log);
}
function personalControls(detail,env,kind,log) {
  const {client,add,t,button} = env;
  const read = page => client[kind+'Page'](page);
  const status = add(detail,'p',t('servicePage')+' '+log.page+' / '+log.pages);
  status.id = kind+'-page-status'; status.setAttribute('aria-live','polite');
  if (client[kind+'Fault']) {
    const fault = client[kind+'Fault'];
    add(detail,'p',t(({'409':'conflict',INVALID_RESPONSE:'unknown',TIMEOUT:'requestTimeout',RENDER_FAILED:'renderFailed'})[fault] ?? 'fault')).setAttribute('role','alert');
    const retry = button(detail,'retry',() => read(fault === '409' ? log.page : client[kind+'Target']));
    retry.id = kind+'-page-retry';
  }
  if (log.pages < 2) return;
  const controls = add(detail,'div','','form-actions');
  for (const [id,key,page,disabled] of [['prev','servicePrevious',log.page-1,log.page===1],['next','serviceNext',log.page+1,log.page===log.pages]]) {
    const control = button(controls,key,() => read(page));
    control.id = kind+'-page-'+id; control.disabled = disabled;
  }
}
