import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {observeGrowthNetwork} from './verify-growth.mjs';

function fixture() {
  const page=new EventEmitter(),origin='http://127.0.0.1:9001';let now=10000;
  const trace=observeGrowthNetwork(page,origin,()=>now);
  const request=(path,kind='script',error='net::ERR_NETWORK_CHANGED')=>({
    url:()=>origin+path,resourceType:()=>kind,failure:()=>({errorText:error}),
    timing:()=>({responseStart:4,responseEnd:7}),
  });
  trace.begin('RESUME','RESTART');
  return {page,trace,request,tick:()=>now+=10};
}

test('module network failure before startup is distinct from an unanswered RESUME',()=>{
  const {page,trace,request,tick}=fixture();
  const module=request('/client/private-name.mjs?secret=private-value');
  page.emit('request',module);tick();page.emit('requestfailed',module);
  const snapshot=trace.snapshot();
  assert.equal(snapshot.signal,'CLIENT_MODULE_FAILED_BEFORE_CAMPAIGN');
  assert.equal(snapshot.events.at(-1).code,'NETWORK_CHANGED');
  assert.equal(snapshot.elapsedMs,10);
  const serialized=JSON.stringify(snapshot);
  for(const secret of ['127.0.0.1','private-name','secret','private-value','net::','/client/']) assert.ok(!serialized.includes(secret));
  assert.equal(page.listenerCount('request'),1);
});

test('issued campaign request without response remains a failure, without retry',()=>{
  const {page,trace,request}=fixture();
  page.emit('request',request('/api/campaign','fetch'));
  assert.equal(trace.snapshot().signal,'CAMPAIGN_RESPONSE_NOT_OBSERVED');
  assert.equal(trace.snapshot().events.length,1);
});

test('response headers, body transfer and UI readiness remain separate evidence',()=>{
  const {page,trace,request,tick}=fixture(),req=request('/api/campaign','fetch');
  page.emit('request',req);tick();
  page.emit('response',{request:()=>req,status:()=>200,headers:()=>({date:new Date(10000).toUTCString(),cookie:'private'})});
  trace.phase('WAIT_UI');page.emit('requestfinished',req);
  let snapshot=trace.snapshot();
  assert.equal(snapshot.signal,'UI_READY_NOT_OBSERVED');
  assert.equal(snapshot.events.find(event=>event.event==='RESPONSE').serverClockDeltaMs,-10);
  assert.equal(snapshot.events.at(-1).responseEndMs,7);
  trace.phase('UI_READY');snapshot=trace.snapshot();
  assert.equal(snapshot.signal,'CAMPAIGN_RESPONSE_OBSERVED');
  assert.ok(!JSON.stringify(snapshot).includes('private'));
});

test('wrong endpoint and old command events cannot satisfy current recovery evidence',()=>{
  const {page,trace,request}=fixture(),old=request('/api/campaign','fetch');
  page.emit('request',old);trace.begin('RESUME','RELOAD');
  page.emit('requestfailed',old);
  const wrong=request('/api/campaign?private-query','fetch','a private error with /private/path');
  page.emit('request',wrong);page.emit('requestfailed',wrong);
  const snapshot=trace.snapshot();
  assert.equal(snapshot.signal,'CAMPAIGN_REQUEST_NOT_OBSERVED');
  assert.equal(snapshot.events.length,2);
  assert.equal(snapshot.events.at(-1).code,'OTHER');
  assert.ok(!JSON.stringify(snapshot).includes('private'));
});
