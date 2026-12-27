// Isolated actual Chrome -> LAN preview -> verified packaged JVM -> SQLite.
// Scripted model and players only; physical-phone/live-AI/human acceptance are separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHash} from 'node:crypto';
import {modelFixture} from './campaign-fixtures.mjs';
import {startPreview,stopPreview,unusedPort} from './campaign-probe.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';

const [distribution,output,nic,checksum]=process.argv.slice(2);
assert.ok(distribution&&output&&nic&&/^[a-f0-9]{64}$/.test(checksum??''),
  'Usage: node verify-campaign-boot.mjs <distribution> <NEW evidence directory> <private NIC> <JAR SHA256>');
const root=resolve(output),home=resolve(distribution);
const address=networkInterfaces()[nic]?.find(row=>row.family==='IPv4'&&!row.internal)?.address;
assert.ok(address,'Select an active private NIC');
await mkdir(root,{mode:0o700});
const save=(name,value)=>writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
const results=[],providerErrors=[];
let preview,browser,page,modelCalls=0,current='startup';
const model=createServer(async(req,res)=>{
  try {
    const chunks=[];for await(const chunk of req) chunks.push(chunk);
    const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    modelCalls++;
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(modelFixture(input))}}]}));
  } catch(error) {providerErrors.push(error.message);res.writeHead(500).end();}
});
model.listen(0,'127.0.0.1');await once(model,'listening');
const port=await unusedPort(address),origin=`http://${address}:${port}`;
const env={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME?{JAVA_HOME:process.env.JAVA_HOME}:{}),
  AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),AETHERION_AI_PORT:String(model.address().port),
  AETHERION_AI_MODEL:'campaign-http-contract',AETHERION_RECALL:'0'};

async function ready() {
  await page.locator('#stage[aria-busy="false"]').waitFor();
  assert.equal(await page.locator('#campaign-reload').count(),0,'Successful render replaces bootstrap action');
  assert.equal(await page.locator('#campaign-boot').count(),0,'Successful render replaces bootstrap text');
}
async function resume(action) {
  const waiting=page.waitForResponse(response=>response.url()===origin+'/api/campaign');
  const [,response]=await Promise.all([action(),waiting]);
  assert.equal(response.status(),200);
  assert.deepEqual(response.request().postDataJSON(),{},'Only read current state; never resend an operation');
  const body=await response.json();await ready();return body;
}
async function fallback(name,language='RU') {
  await page.screenshot({path:join(root,name+'.png'),fullPage:true});
  assert.equal(await page.getByRole('link').count(),1,'Module failure has one usable browser-native recovery link');
  const link=page.locator('#campaign-reload');
  assert.equal(await link.getAttribute('href'),'','Native same-document URL navigation');
  assert.equal(await link.isVisible(),true);
  assert.equal(await page.locator('#stage').getAttribute('aria-busy'),'false','No permanent busy subtree');
  for(const locale of ['ru','en']) {
    assert.ok((await link.locator(`[lang=${locale}]`).textContent()).trim());
    assert.ok((await page.locator(`#campaign-boot [lang=${locale}]`).textContent()).trim());
  }
  assert.equal(await page.locator('html').getAttribute('lang'),language.toLowerCase());
  for (const selector of ['#campaign-boot','#campaign-reload','#lang']) {
    const visible=await page.locator(selector).innerText();
    assert.ok(visible.trim());
    assert.doesNotMatch(visible,language==='RU'?/\p{Script=Latin}/u:/\p{Script=Cyrillic}/u);
  }
  const box=await link.boundingBox();assert.ok(box.width>=48&&box.height>=48,'Reachable touch target');
  assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=390&&box.y+box.height<=844,'Visible phone action');
  await page.keyboard.press('Tab');
  assert.equal(await link.evaluate(node=>node===document.activeElement),true,'First enabled action works by keyboard');
  await save(name+'.json',{text:await page.locator('#stage').innerText(),box,accessible:await page.locator('#stage').ariaSnapshot()});
}
async function moduleFailure(locale,path) {
  current=`${locale}-failed-${path.split('/').at(-1)}`;
  const sent=[],failed=[],errors=[];
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  page=await context.newPage();
  await page.addInitScript(value=>localStorage.setItem('p2locale',value),locale);
  page.on('request',request=>{if(request.url()===origin+'/api/campaign') sent.push(request.postDataJSON());});
  page.on('requestfailed',request=>failed.push({path:new URL(request.url()).pathname,error:request.failure()?.errorText}));
  page.on('pageerror',error=>errors.push(error.message));
  const target=origin+path;
  await page.route(target,route=>route.abort('internetdisconnected'));
  await page.goto(origin+'/campaign',{waitUntil:'networkidle'});
  assert.deepEqual(sent,[],'Failed module means CampaignClient has not started');
  assert.ok(failed.some(row=>row.path===path&&row.error==='net::ERR_INTERNET_DISCONNECTED'));
  await fallback(current,locale);
  await page.unroute(target);
  await resume(()=>page.keyboard.press('Enter'));
  assert.equal(page.url(),origin+'/campaign');
  assert.equal(await page.locator('html').getAttribute('lang'),locale.toLowerCase());
  assert.equal(sent.length,1,'User recovery causes exactly one RESUME');
  assert.deepEqual(errors,[]);
  results.push(structuredClone({case:current,failed,sent,restored:true}));
  await handoffAndPending(locale,sent);
  assert.deepEqual(errors,[],'No runtime error after recovery');
  assert.deepEqual(failed.map(row=>row.path),[path,'/api/campaign','/client/campaign-fact-log.mjs'],
    'Only explicitly injected network failures are permitted');
  await context.close();
}
async function api(body) {
  const response=await page.request.post(origin+'/api/campaign',{headers:{Origin:origin,'X-Preview':'1'},data:body});
  const result=await response.json();assert.equal(response.status(),200,JSON.stringify(result));return result;
}
async function handoffAndPending(locale,sent) {
  const company={starter:'p1',premise:'Fictional coastal library',heroes:[
    {seat:'p1',character:'Fixture One',basis:'FIGHTER',skin:null},
    {seat:'p2',character:'Fixture Two',basis:'FIGHTER',skin:null}]};
  let body=await api({operation:randomBytes(16).toString('hex'),expected:0,seat:'p1',verb:'CREATE',input:company});
  body=await api({operation:randomBytes(16).toString('hex'),expected:body.view.revision,
    seat:'p1',verb:'ACCEPT',input:{},gameId:body.gameId});
  await resume(()=>page.reload());
  await page.locator('[name=next]').selectOption('p2');
  const apiPath=origin+'/api/campaign';let pending,committed;
  await page.route(apiPath,async route=>{
    pending=route.request().postDataJSON();assert.equal(pending.verb,'PASS');
    committed=await (await route.fetch()).json();assert.equal(committed.view.phase,'HANDOFF');
    await route.abort('internetdisconnected');
  });
  await page.getByRole('button',{name:words[locale].pass,exact:true}).click();
  await page.getByRole('button',{name:words[locale].retry,exact:true}).waitFor();
  await page.unroute(apiPath);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation'))),pending);
  await pausedHandoff(locale,sent,pending,committed);
}
async function pausedHandoff(locale,sent,pending,committed) {
  current=`${locale}-pending-handoff-module-failure`;
  const target=origin+'/client/campaign-fact-log.mjs';
  await page.route(target,route=>route.abort('internetdisconnected'));
  const count=sent.length,calls=modelCalls;
  await page.reload({waitUntil:'networkidle'});
  assert.equal(sent.length,count,'No campaign command before initial modules finish');
  await fallback(current,locale);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('p2campaignOperation'))),pending);
  await page.unroute(target);
  const restored=await resume(()=>page.locator('#campaign-reload').click());
  assert.deepEqual(restored,committed,'Exact canonical closed handoff survives lost reply and failed module');
  assert.equal(sent.length,count+1,'Recovery must not replay PASS automatically');
  assert.equal(modelCalls,calls,'Recovery must not call model');
  await page.locator('.handoff-title').waitFor();
  assert.equal(await page.locator('#campaign-sheet').innerText().then(text=>text.includes('Fixture One')),false);
  await page.screenshot({path:join(root,current+'-restored.png'),fullPage:true});
  results.push({case:current,revision:restored.view.revision,phase:restored.view.phase,
    seat:restored.view.seat,gameIdentityPreserved:restored.gameId===committed.gameId,automaticReplay:false});
}
async function noJavaScript(path) {
  current='no-javascript-'+(path==='/'?'root':path.slice(1));
  const context=await browser.newContext({viewport:{width:390,height:844},javaScriptEnabled:false,hasTouch:true});
  page=await context.newPage();let apiCount=0;
  page.on('request',request=>{if(request.url()===origin+'/api/campaign') apiCount++;});
  const response=await page.goto(origin+path);
  assert.match(response.headers()['content-security-policy'],/default-src 'self'/);
  await fallback(current);
  await Promise.all([page.waitForNavigation(),page.keyboard.press('Enter')]);
  assert.equal(page.url(),origin+path,'Current entry URL preserved without JavaScript');
  assert.equal(apiCount,0);results.push({case:current,nativeReload:true,apiCount});
  await context.close();
}
try {
  preview=await startPreview(process.execPath,[fileURLToPath(new URL('./preview.mjs',import.meta.url)),home,
    join(root,'samples'),nic,checksum],env,origin,join(root,'server.log'));
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/google-chrome',
    args:['--no-sandbox','--no-proxy-server']});
  for(const locale of ['RU','EN']) await moduleFailure(locale,'/client/campaign.mjs');
  for(const path of ['/','/join','/campaign']) await noJavaScript(path);
  assert.deepEqual(providerErrors,[]);
  const html=await readFile(fileURLToPath(new URL('../../../pilot-v2/mobile-shell/src/browser/campaign.html',import.meta.url)));
  await save('result.json',{status:'PASS',actor:'isolated actual Chrome + source LAN preview + packaged JVM + scripted provider',
    boundary:'No physical phone, live AI or human acceptance',jarSha256:checksum,
    campaignHtmlSha256:createHash('sha256').update(html).digest('hex'),results,modelCalls,providerErrors});
  console.log(JSON.stringify({status:'PASS',root,cases:results.length}));
} catch(error) {
  await save('failure.json',{status:'FAIL',current,error:error.message,results,providerErrors});
  if(page) await page.screenshot({path:join(root,'failure.png'),fullPage:true}).catch(()=>{});
  throw error;
} finally {
  if(browser) await browser.close();await stopPreview(preview);
  await new Promise(resolve=>model.close(resolve));
}
