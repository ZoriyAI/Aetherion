// One preparation owns one transport-recovery budget. No prompt, credential or response is retained here.
import {setTimeout as pause} from 'node:timers/promises';
import {operatorError,operatorLog,failureCause} from './operator-log.mjs';

const transientStatuses=new Set([500,502,503,504]);
const networkCodes=new Set(['ECONNREFUSED','ECONNRESET','EPIPE','ENETUNREACH','EHOSTUNREACH','UND_ERR_SOCKET']);
const networkFailure=error=>networkCodes.has(error?.cause?.code) || networkCodes.has(error?.code);

export function modelRecoveryWindow(env={}) {
  const value=env.AETHERION_MODEL_RECOVERY_MS;
  if(value===undefined)return 0;
  if(typeof value!=='string' || !/^(0|[1-9][0-9]*)$/.test(value) || Number(value)>120000)
    throw Error('BAD_MODEL_RECOVERY');
  return Number(value);
}

function releaseBody(response) {
  if(!response?.body || response.bodyUsed)return;
  try {void Promise.resolve(response.body.cancel()).catch(()=>operatorLog('WARN','ARCHITECT','UPSTREAM','TRANSPORT','DEGRADED'));}
  catch {operatorLog('WARN','ARCHITECT','UPSTREAM','TRANSPORT','DEGRADED');}
}

// A misbehaving adapter cannot keep a preparation alive beyond its caller's signal.
async function interrupted(signal,work,late) {
  signal.throwIfAborted();
  let stop;
  const aborted=new Promise((_,reject)=>{stop=()=>reject(signal.reason);signal.addEventListener('abort',stop,{once:true});});
  const pending=Promise.resolve().then(()=>{signal.throwIfAborted();return work();});
  try {
    const result=await Promise.race([pending,aborted]);
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener('abort',stop);
    if(signal.aborted && late)void pending.then(late,()=>{});
  }
}

// Both model-list and POST bodies have a byte bound and relinquish their reader on every path.
export async function readLocalModelJson(response,limit,signal) {
  signal.throwIfAborted();
  if(!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('application/json') ||
    Number(response.headers.get('content-length'))>limit || !response.body?.getReader)
    throw operatorError(503,'INVALID_DATA');
  const reader=response.body.getReader(),chunks=[];
  let size=0,complete=false;
  try {
    for(;;) {
      const {done,value}=await interrupted(signal,()=>reader.read());
      if(done) {complete=true;break;}
      size+=value.byteLength;
      if(size>limit)throw operatorError(503,'INVALID_DATA');
      chunks.push(value);
    }
    signal.throwIfAborted();
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  } finally {
    if(!complete) {
      try {void Promise.resolve(reader.cancel()).catch(()=>operatorLog('WARN','ARCHITECT','UPSTREAM','TRANSPORT','DEGRADED'));}
      catch {operatorLog('WARN','ARCHITECT','UPSTREAM','TRANSPORT','DEGRADED');}
    }
    reader.releaseLock();
  }
}

async function attempt(fetcher,url,init,decode) {
  const {signal}=init;
  let response,completed=false;
  try {
    response=await interrupted(signal,()=>fetcher(url,init),releaseBody);
    if(!response.ok)throw operatorError(503,response.status>=400 && response.status<500?'UPSTREAM_4XX':'UPSTREAM_5XX');
    const value=await interrupted(signal,()=>decode(response),()=>releaseBody(response));
    signal.throwIfAborted();
    completed=true;
    return {ok:true,value};
  } catch(error) {
    signal.throwIfAborted();
    return {ok:false,error,retryable:transientStatuses.has(response?.status) || networkFailure(error)};
  } finally {if(!completed)releaseBody(response);}
}

async function ready(fetcher,{port,model},headers,signal,windowMs) {
  const expiry=new AbortController();
  const timer=setTimeout(()=>expiry.abort(new DOMException('MODEL_RECOVERY_TIMEOUT','TimeoutError')),windowMs);
  const bounded=AbortSignal.any([signal,expiry.signal]);
  const confirmationMs=Math.min(1000,Math.max(1,windowMs/4));
  let consecutiveReady=0;
  const authorization=headers.authorization;
  const probe={method:'GET',redirect:'error',signal:bounded,headers:{accept:'application/json',
    ...(authorization?{authorization}:{})}};
  try {
    for(;;) {
      bounded.throwIfAborted();
      const result=await attempt(fetcher,'http://127.0.0.1:'+port+'/v1/models',probe,
        response=>readLocalModelJson(response,32768,bounded));
      if(result.ok) {
        const data=result.value?.data;
        if(!Array.isArray(data) || data.length>128 || data.some(item=>typeof item?.id!=='string' || item.id.length>180))
          throw operatorError(503,'INVALID_DATA');
        consecutiveReady=data.some(item=>item.id===model)?consecutiveReady+1:0;
        if(consecutiveReady===2)return;
      } else {
        consecutiveReady=0;
        if(!result.retryable)throw result.error;
      }
      await pause(consecutiveReady?confirmationMs:250,undefined,{signal:bounded});
    }
  } catch(error) {bounded.throwIfAborted();throw error;}
  finally {clearTimeout(timer);}
}

export function createLocalModelRecovery({env={},fetcher=fetch}={}) {
  const windowMs=modelRecoveryWindow(env);
  let spent=false;
  return {
    async post(config,init,decode) {
      const url='http://127.0.0.1:'+config.port+'/v1/chat/completions';
      const first=await attempt(fetcher,url,init,decode);
      if(first.ok)return first.value;
      if(!windowMs || spent || !first.retryable)throw first.error;
      spent=true;
      const cause=failureCause(first.error,init.signal);
      operatorLog('WARN','ARCHITECT','UPSTREAM',cause,'DEGRADED');
      try {
        await ready(fetcher,config,init.headers,init.signal,windowMs);
        init.signal.throwIfAborted();
        operatorLog('WARN','ARCHITECT','UPSTREAM',cause,'RETRY',undefined,2);
        const retried=await attempt(fetcher,url,init,decode);
        if(!retried.ok)throw retried.error;
        operatorLog('INFO','ARCHITECT','UPSTREAM','NONE','RECOVERED',undefined,2);
        return retried.value;
      } catch(error) {
        const reason=failureCause(error,init.signal);
        operatorLog(reason==='CANCELLED'?'INFO':'ERROR','ARCHITECT','UPSTREAM',reason,
          reason==='CANCELLED'?'CANCELLED':'FAILED');
        throw error;
      }
    },
  };
}
