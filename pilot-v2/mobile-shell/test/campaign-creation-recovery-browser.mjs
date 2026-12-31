// Real mobile renderer and reload, isolated intercepted API; no live model or phone.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {rosterWords} from '../src/browser/campaign-roster-words.mjs';
const engines=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const engine=process.env.PLAYWRIGHT_ENGINE??'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const browser=await engines[engine].launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
const checks=[];
try{
 for(const locale of ['RU','EN']){
  const premise=locale==='RU'?'На рассвете море затихло. У пристани качается пустая лодка.':'At dawn the sea fell silent. An empty boat rocks by the pier.';
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page=await context.newPage(),calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.addInitScript(locale=>localStorage.setItem('p2locale',locale),locale);
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());assert.equal(url.origin,'http://creation.test');
   if(url.pathname==='/')return route.fulfill({body:await readFile(new URL('campaign.html',files)),contentType:'text/html'});
   if(url.pathname.startsWith('/client/'))return route.fulfill({body:await readFile(new URL(url.pathname.slice(8),files)),contentType:url.pathname.endsWith('.css')?'text/css':'text/javascript'});
   if(url.pathname==='/launch.css')return route.fulfill({body:await readFile(new URL('launch.css',assets)),contentType:'text/css'});
   if(/^\/art\/[a-z0-9.-]+\.(?:woff2|jpg|png)$/.test(url.pathname)){
    const type=url.pathname.endsWith('.woff2')?'font/woff2':url.pathname.endsWith('.jpg')?'image/jpeg':'image/png';
    return route.fulfill({body:await readFile(new URL(url.pathname.slice(1),assets)),contentType:type});
   }
   if(url.pathname==='/api/campaign'){
    const body=JSON.parse(route.request().postData());calls.push({path:url.pathname,body});assert.deepEqual(body,{});
    return route.fulfill({json:{status:200,view:null}});
   }
   if(url.pathname==='/api/architect/roles'){
    calls.push({path:url.pathname,body:JSON.parse(route.request().postData())});
    return route.fulfill({json:{mode:'model',sourceStatus:'offline',roles:[{basis:'WIZARD',title:locale==='RU'?'Знаток моря':'Sea scholar',path:locale==='RU'?'Школа приливов':'Tide school',hook:locale==='RU'?'Изучает волны.':'Studies waves.'}]}});
   }
   return route.fulfill({status:204});
  });
  await page.goto('http://creation.test/');
  await page.locator('[name=premise]').fill(premise);
  await page.locator('.seat-buttons').getByRole('button',{name:'2',exact:true}).click();
  await page.getByRole('button',{name:rosterWords[locale].explore,exact:true}).click();
  await page.locator('[data-world-accept]').click();
  await page.locator('[data-class-choice=WIZARD]').click();
  await page.locator('[name=p1character]').fill('First typed hero');
  await page.locator('.hero-portrait:visible summary').click();
  await page.locator('[name=p1skin]').fill('My private pregame concept');
  await page.locator('[data-setup-next]').click();
  assert.equal(await page.locator('[data-setup-page=classes]').isVisible(),true);
  const before=calls.length;
  await page.reload();await page.locator('[data-setup-page=introduction]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('.setup-resume h3').innerText(),locale==='RU'?'Игрок 2 из 2':'Player 2 of 2');
  assert.equal(await page.locator('.world-premise-text').innerText(),premise);
  assert.equal(await page.locator('[data-world-accept]').innerText(),locale==='RU'?'Я игрок 2':'I’m player 2');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.PROOF_CAPTURE)await page.screenshot({path:process.env.PROOF_CAPTURE+'/'+locale+'-resumed.png'});
  assert.deepEqual(calls.slice(before),[{path:'/api/campaign',body:{}}]);
  assert.equal(await page.getByText('First typed hero',{exact:true}).isVisible().catch(()=>false),false);
  assert.equal(await page.getByText('My private pregame concept',{exact:true}).isVisible().catch(()=>false),false);
  await page.locator('[data-world-accept]').click();
  assert.match(await page.locator('.setup-title').innerText(),/2/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.PROOF_CAPTURE)await page.screenshot({path:process.env.PROOF_CAPTURE+'/'+locale+'-second.png'});
  await page.locator('[data-class-choice=BARD]').click();
  await page.locator('[name=p2character]').fill('Second typed hero');
  await page.locator('[data-setup-next]').click();
  assert.equal(await page.locator('.party-member').count(),2);
  await page.locator('.party-member').first().click();
  assert.equal(await page.locator('[name=p1character]').inputValue(),'First typed hero');
  assert.equal(await page.locator('[name=p1basis]').inputValue(),'WIZARD');
  assert.equal(await page.locator('[name=p1skin]').inputValue(),'My private pregame concept');
  await page.reload();await page.locator('[data-setup-page=introduction]').waitFor();
  await page.locator('[data-world-edit]').click();
  await page.reload();await page.locator('[data-setup-page=world]').waitFor();
  assert.equal(await page.locator('[name=premise]').inputValue(),premise);
  await page.locator('[name=premise]').fill('');
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('p2campaignCreationDraft')),'null');
  await page.reload();await page.locator('[data-setup-page=world]').waitFor();
  assert.equal(await page.locator('[name=premise]').inputValue(),'');
  assert.deepEqual(errors,[]);checks.push(locale+' role-result reload, next-seat privacy, authored identity, world-back reload and empty reset');
  await context.close();
 }
 console.log(JSON.stringify({status:'PASS',engine,checks,liveModel:false,physicalPhone:false,humanAcceptance:false}));
}finally{await browser.close();}
