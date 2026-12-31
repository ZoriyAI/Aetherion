// LAN owns diagnostic levels and vocabulary. Never serialize a request, error or context.
import { RequestError } from './access.mjs';
const causes = new Set(['NONE','UNKNOWN','CANCELLED','TIMEOUT','OFFLINE','TRANSPORT','PARSE','INVALID_DATA',
  'INVALID_INPUT','FORBIDDEN','CONFLICT','BUSY','UPSTREAM_4XX','UPSTREAM_5XX','JVM_503','CHILD_EXIT',
  'CHILD_IO','CHILD_OUTPUT','CHILD_PROTOCOL','STORAGE','UNAVAILABLE','DEGRADED']);
const components = new Set(['STT','TTS','ARCHITECT','CAMPAIGN','LAN']);
const stages = new Set(['REQUEST','HTTP','UPSTREAM','PROCESS','PLAN','SOCIETY','SPECIES','APPEARANCES',
  'PROPOSAL','PROOFREAD','OPTIONS']);
const outcomes = new Set(['STARTED','COMPLETED','CANCELLED','REJECTED','FAILED','RETRY','DEGRADED','RECOVERED']);
const owned = new WeakMap();
export function operatorError(status, cause) {
  const error = new RequestError(status);
  owned.set(error, causes.has(cause) ? cause : 'UNKNOWN');
  return error;
}
export function failureCause(error, signal) {
  if (owned.has(error)) return owned.get(error);
  if (signal?.aborted) return signal.reason?.name === 'TimeoutError' ? 'TIMEOUT' : 'CANCELLED';
  if (error?.name === 'TimeoutError') return 'TIMEOUT';
  if (error?.name === 'AbortError') return 'CANCELLED';
  if (error instanceof SyntaxError) return 'PARSE';
  if (['ECONNREFUSED','ENETUNREACH','EHOSTUNREACH'].includes(error?.cause?.code)) return 'OFFLINE';
  if (['ECONNRESET','EPIPE','UND_ERR_SOCKET'].includes(error?.cause?.code)) return 'TRANSPORT';
  if (['EACCES','EPERM','ENOENT','ENOSPC','EROFS','EIO','EDQUOT'].includes(error?.code)) return 'STORAGE';
  if (error instanceof RequestError) return statusCause(error.status);
  return 'UNKNOWN';
}
function statusCause(status) {
  if (status === 403) return 'FORBIDDEN';
  if (status === 409) return 'CONFLICT';
  if (status === 429) return 'BUSY';
  if (status >= 400 && status < 500) return 'INVALID_INPUT';
  return status >= 500 ? 'UNKNOWN' : 'NONE';
}
const societyField=/^(?:setting|world|era|sources|principles(?:\.[0-3])?|peoples(?:\.[0-5])?|(?:origins|communities)(?:\.[0-5](?:\.(?:people|life|example|background|id))?)?)$/u;
const societyReasons=new Set(['TEXT','LANGUAGE','COUNT','DUPLICATE','SHAPE','REFERENCE','BACKGROUND','TRAINING']);
const societyProseField=/^(?:principles\.[0-3]|(?:origins|communities)\.[0-5]\.(?:life|example))$/u;
const societyTextField=/^(?:world|era|principles\.[0-3]|peoples\.[0-5]|communities\.[0-5]\.people|(?:origins|communities)\.[0-5]\.(?:life|example))$/u;
function societyConstraint(issue,outcome,field,reason) {
  // Match world-setting's closed text evidence, not an upstream error or draft.
  // The response is bounded at 128 KiB; saved text ceilings never exceed 160.
  if(!['REJECTED','FAILED'].includes(outcome) || reason!=='TEXT' || !societyTextField.test(field) ||
      !['field','reason','constraint','actualLength','maxLength'].every(key=>Object.hasOwn(issue,key)))return null;
  const {constraint,actualLength,maxLength}=issue;
  if(!Number.isInteger(actualLength) || actualLength<1 || actualLength>131072 ||
      !Number.isInteger(maxLength) || maxLength<1 || maxLength>160)return null;
  if(constraint==='MAX_LENGTH' ? actualLength<=maxLength :
      constraint!=='INCOMPLETE_THOUGHT' || actualLength>maxLength || !societyProseField.test(field))return null;
  return {constraint,actualLength,maxLength};
}
export function operatorLog(level, component, stage, cause, outcome, status, attempt, issue) {
  // A broken console must not change a committed result or interrupt cleanup.
  try {
    if (!['INFO','WARN','ERROR'].includes(level) || !components.has(component) || !stages.has(stage) ||
        !causes.has(cause) || !outcomes.has(outcome)) return;
    const row = {time:new Date().toISOString(),component,stage,cause,outcome};
    if (Number.isInteger(status) && status >= 100 && status <= 599) row.status = status;
    if (Number.isInteger(attempt) && attempt >= 1 && attempt <= (component==='ARCHITECT' && stage==='SOCIETY'?3:2)) row.attempt = attempt;
    if(component==='ARCHITECT' && stage==='SOCIETY') {
      const field=issue?.field,reason=issue?.reason;
      if(typeof field==='string' && societyField.test(field) && societyReasons.has(reason)) {
        row.field=field;
        row.reason=reason;
        const constraint=societyConstraint(issue,outcome,field,reason);
        if(constraint)Object.assign(row,constraint);
      }
    }
    console.error(level+' OPERATOR '+JSON.stringify(row));
  } catch { /* Observability is best effort; the operation's result remains authoritative. */ }
}
export function operatorResult(component, stage, status, cause = statusCause(status)) {
  operatorLog(status >= 500 ? 'ERROR' : status >= 400 ? 'WARN' : 'INFO',component,stage,cause,
    status >= 500 ? 'FAILED' : status >= 400 ? 'REJECTED' : 'COMPLETED',status);
}
export function operatorFailure(component, stage, error, signal) {
  const cause = failureCause(error,signal);
  if (cause === 'CANCELLED') operatorLog('INFO',component,stage,cause,'CANCELLED');
  else operatorResult(component,stage,error instanceof RequestError ? error.status : 503,cause);
}
export async function loggedOperation(component, stage, operation, signal) {
  operatorLog('INFO',component,stage,'NONE','STARTED');
  try {
    const result = await operation();
    operatorResult(component,stage,result?.status ?? 200,
      component==='CAMPAIGN' && stage==='PROCESS' && result?.status===503?'JVM_503':undefined);
    return result;
  } catch (error) { operatorFailure(component,stage,error,signal); throw error; }
}
// Compatibility diagnostics retain exact JVM fields; callers supply only validated lines.
function operatorDiagnostic(level, line, maxLength=256) {
  try {
    if (!['INFO','WARN','ERROR'].includes(level) || typeof line!=='string' || line.length>maxLength || /[\r\n]/u.test(line)) return;
    console.error(level+' '+line);
  } catch { /* Never fail an accepted operation. */ }
}
// Every recognized HTTP request finishes once, including rejected framing and dropped clients.
export function observeOperatorHttp(req,res) {
  const component = req.url === '/api/campaign' ? 'CAMPAIGN' : req.url === '/api/architect/roles' ? 'ARCHITECT' :
    req.url === '/api/voice/stt' ? 'STT' : ['/api/voice/tts','/api/voice/sample'].includes(req.url) ? 'TTS' : null;
  if (!component) return {error(){},result(){}};
  operatorLog('INFO',component,'HTTP','NONE','STARTED');
  let cause, status, complete = false;
  const finish = cancelled => {
    if (complete) return;
    complete = true;
    if (cancelled) operatorLog('INFO',component,'HTTP','CANCELLED','CANCELLED');
    else operatorResult(component,'HTTP',status ?? res.statusCode,cause);
  };
  res.once('finish',()=>finish(false));
  res.once('close',()=>finish(!res.writableFinished));
  return {error(error,signal){ cause=failureCause(error,signal); status=error instanceof RequestError?error.status:503; },
    result(value){status=value;if(component==='CAMPAIGN' && value===503 && !cause)cause='JVM_503';}};
}

// Optional features may report fixed status codes only. Never forward private JVM stderr.
export function recallDiagnostics(stderr) {
  const degraded = /^EPISODE_RECALL status=DEGRADED reason=(?:VECTOR_LIBRARY_UNAVAILABLE|PYTHON_UNAVAILABLE|MODEL_UNAVAILABLE|TOKENIZER_UNAVAILABLE|SEARCH_FAILED)$/u;
  const reference = /^(?:REFERENCE|GM_REFERENCE|KNOWLEDGE) status=DISABLED reason=(?:INVALID_CONFIG|LOOKUP_FAILED)$/u;
  return stderr.split(/\r?\n/u).filter(line => degraded.test(line) || reference.test(line));
}

const narrationReasons = '(?:REPLY_LIMIT|DEVELOPMENT_LIMIT|REPLY_FORMAT|DEVELOPMENT_FORMAT|MIXED_OFFER|HERO_ACTION|REPEATED_EXCHANGE|INVALID_PROPOSAL)';

// Forward only a fixed vocabulary and decimal counts. Arbitrary JVM stderr stays private.
export function campaignMetrics(stderr) {
  const tool = /^KNOWLEDGE_TOOL role=(?:GM|ARCHITECT) tool=(?:MCP_RULES|MCP_CATALOG|LOCAL_IDEAS|OPEN5E|DND5E_API|NONE|SKIP) status=(?:OK|UNKNOWN|INVALID|SKIPPED|UNAVAILABLE)$/u;
  const sample = /^STORY_METRICS role=(?:GM|ARCHITECT|ACTIVITY|CHECK|TACTIC|ADVANCEMENT|SERVICE_INTENT|ACCOUNT_REVIEW) (?:calls=1 transportRetries=0|calls=2 transportRetries=1) ms=[0-9]{1,19} completed=(?:true|false) input=(?:null|[0-9]{1,19}) output=(?:null|[0-9]{1,19})$/;
  const review = new RegExp(`^NARRATION_REJECT attempt=[12] reason=${narrationReasons}$`,'u');
  return stderr.split(/\r?\n/u).filter(line => sample.test(line) || jevMetric(line) || tool.test(line) || review.test(line));
}

// Transport and acceptance are separate. An unavailable provider can leave usage unknown.
function jevMetric(line) {
  if (line.length > 220) return false;
  if (/^JEV_ADVICE (?:accepted|abstained|unavailable)$/u.test(line)) return true;
  const fields = /^JEV_METRIC calls=1 outcome=(success|transport_failure) latencyMs=(0|[1-9]\d{0,7}) inputTokens=(null|0|[1-9]\d{0,9}) outputTokens=(null|0|[1-9]\d{0,9}) cost=(null|(?:0|[1-9]\d{0,6})(?:\.\d{1,18})?) noulAnswers=(null|0|[1-9]\d{0,3})$/u.exec(line);
  if (!fields) return false;
  const [, outcome, latency, input, output, cost, answers] = fields;
  const bounded = (value, max) => value === 'null' || Number(value) <= max;
  if (Number(latency) > 86400000 || !bounded(input, 1e9) || !bounded(output, 1e9) || !bounded(answers, 1024)) return false;
  if (cost !== 'null' && (Number(cost) > 1e6 || cost.startsWith('1000000.'))) return false;
  return outcome === 'success' || [input, output, cost, answers].every(value => value === 'null');
}


// The game never sends raw JVM diagnostics to the phone. An identical allowlist protects both launchers.
// The JVM's fixed codes are the entire public vocabulary. Never forward arbitrary logger text.
// Solver transport success alone cannot establish that Kotlin accepted an improved selection.
function reportOptimizer(line,metrics) {
  if (line.length>180) return;
  const data=line.replace(/^(?:INFO|WARNING|SEVERE): /u,'');
  const selection=/^component=optimizer scope=(?:ARCHITECT|CATALOG|GM|NARRATION) reason=(IMPROVED|UNCHANGED|INVALID|INVALID_BASELINE|BUSY_OR_CANCELLED|NO_SOLUTION_AVAILABLE|CANCELLED|CAPACITY|ADAPTER_FAILED) candidates=(0|[1-9]\d{0,8}) selected=(0|[1-9]\d?)$/u.exec(data);
  if (selection) {
    const [,reason,size,count]=selection;
    if (Number(count)>Math.min(12,Number(size))) return;
    if (reason==='IMPROVED' || reason==='UNCHANGED') {
      if (metrics && Number(count)>0) operatorDiagnostic('INFO',data);
    } else operatorDiagnostic(reason==='ADAPTER_FAILED'?'ERROR':'WARN',data);
  } else if (data==='component=portfolio_solver stage=cleanup reason=CLEANUP_FAILED outcome=unavailable') {
    operatorDiagnostic('ERROR',data);
  } else if (data==='component=optimizer stage=CONFIG reason=INTERPRETER_UNAVAILABLE outcome=OFFLINE' ||
    /^component=portfolio_solver stage=solve reason=(?:INVALID_INPUT|INVALID_PYTHON|RESOURCE_UNAVAILABLE|PROCESS_FAILED|BUSY|OUTPUT_LIMIT|DEADLINE|CANCELLED|INVALID_RESPONSE|UNKNOWN|FEASIBLE|INFEASIBLE|MODEL_INVALID|UNAVAILABLE|ERROR) outcome=unavailable$/u.test(data)) {
    operatorDiagnostic('WARN',data);
  }
}

// ADR-0151: exact ordered fields, finite counts and stage evidence, never arbitrary JVM fields or text.
const recoveryReasons=new Set(['HTTP_STATUS','CONNECT_REFUSED','CONNECTION_RESET','EOF','DEADLINE','CANCELLED','INVALID_RESPONSE','UNKNOWN']);
const recoveryFields=new RegExp('^component=model_transport stage=recovery request_id=([1-9]\\d{0,18}) '+
  'reason=(WAITING|RETRYING|RECOVERED|UNAVAILABLE|CANCELLED) first_reason=([A-Z_]+) first_status=(null|5\\d{2}) '+
  'final_reason=([A-Z_]+) final_status=(null|5\\d{2}) first_post_ms=(null|0|[1-9]\\d{0,7}) '+
  'readiness_ms=(null|0|[1-9]\\d{0,7}) readiness_polls=(0|[1-9]\\d{0,3}) '+
  'readiness_outcome=(null|READY|DEADLINE|FAILED|CANCELLED) retry_ms=(null|0|[1-9]\\d{0,7})$','u');
function recoveryDiagnostic(line) {
  if(line.length>512 || /[\u0000-\u001f\u007f]/u.test(line))return null;
  const data=line.replace(/^(?:INFO|WARNING|SEVERE): /u,'');
  const old=/^component=model_transport stage=recovery reason=(WAITING|RETRYING|RECOVERED|UNAVAILABLE|CANCELLED)$/u.exec(data);
  if(old)return {reason:old[1],data};
  const match=recoveryFields.exec(data);
  if(!match)return null;
  const [,id,reason,first,firstStatus,final,finalStatus,firstMs,readinessMs,polls,readiness,retryMs]=match;
  const evidence=(code,status)=>recoveryReasons.has(code) && (code==='HTTP_STATUS'?status!=='null':status==='null');
  if(BigInt(id)>9223372036854775807n || !evidence(first,firstStatus) ||
    !(final==='NONE'?finalStatus==='null':evidence(final,finalStatus)))return null;
  if([firstMs,readinessMs,retryMs].some(value=>value!=='null' && Number(value)>86400000) || Number(polls)>1024)return null;
  if(readiness==='null' ? readinessMs!=='null' || polls!=='0' || retryMs!=='null' : readinessMs==='null')return null;
  if(readiness==='READY' && Number(polls)<2 || retryMs!=='null' && readiness!=='READY')return null;
  if(reason==='WAITING' || reason==='RETRYING' || reason==='RECOVERED') {
    if(final!=='NONE' || firstMs==='null' || !['HTTP_STATUS','CONNECT_REFUSED','CONNECTION_RESET','EOF'].includes(first) ||
      first==='HTTP_STATUS' && !['500','502','503','504'].includes(firstStatus))return null;
    if(reason==='WAITING' ? readiness!=='null' : readiness!=='READY')return null;
    if(reason==='RECOVERED' ? retryMs==='null' : retryMs!=='null')return null;
  } else {
    if(final==='NONE' || (reason==='CANCELLED')!==(final==='CANCELLED'))return null;
    if(['DEADLINE','FAILED'].includes(readiness) && reason!=='UNAVAILABLE' || readiness==='CANCELLED' && reason!=='CANCELLED')return null;
  }
  return {reason,data};
}

export function reportCampaign(stderr, env) {
  const failure = new RegExp(`^CAMPAIGN_FAILURE reason=(?:PROVIDER_(?:TIMEOUT|CONNECT|RESPONSE|IO|FAILURE)|NARRATION_${narrationReasons}|PROPOSAL_(?:JSON|REJECTED)|INTEGRITY|DICE_REPLAY|DATABASE|IO|UNAVAILABLE|UNEXPECTED) lastRole=(?:NONE|GM|ARCHITECT|ACTIVITY|CHECK|TACTIC|ADVANCEMENT|SERVICE_INTENT|ACCOUNT_REVIEW)$`,'u');
  for (const issue of recallDiagnostics(stderr)) operatorDiagnostic('WARN',issue);
  for (const line of stderr.split(/\r?\n/u)) {
    const recovery = recoveryDiagnostic(line);
    if (recovery) {
      const {reason,data} = recovery;
      operatorDiagnostic(reason === 'WAITING' ? 'WARN' : reason === 'UNAVAILABLE' ? 'ERROR' : 'INFO',
        data,512);
    } else if (failure.test(line)) operatorDiagnostic('ERROR',line);
    else reportOptimizer(line,env.AETHERION_STORY_METRICS==='1');
  }
  for (const sample of campaignMetrics(stderr)) {
    if (sample.startsWith('NARRATION_REJECT ')) operatorDiagnostic('WARN',sample);
    else if (env.AETHERION_STORY_METRICS === '1') operatorDiagnostic('INFO',sample);
  }
}


// Discard rejected upstream bodies without turning their status into a transport retry.
export async function discardResponse(response,component) {
  try { await response?.body?.cancel(); }
  catch { operatorLog('WARN',component,'UPSTREAM','TRANSPORT','DEGRADED'); }
}
