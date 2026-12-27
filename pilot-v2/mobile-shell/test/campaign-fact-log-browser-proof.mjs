// Isolated synthetic HTTP projections drive the production browser client, not server acceptance.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const output=process.env.FACT_PROOF_DIR;if(!output)throw Error('FACT_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const gameId='b'.repeat(32),company={starter:'p1',premise:'Fixture',heroes:[{seat:'p1',character:'Hero One',basis:'FIGHTER'},{seat:'p2',character:'Hero Two',basis:'ROGUE'}]};
const world={place:'Current district',person:'Current resident',need:'Need',opening:'Opening',central:'Opportunity',side:'Side'};
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const quote='I help <without losing these words> & preserve this exact quote.';
const purchase=number=>({kind:'PURCHASE',number,person:'Private seller '+number,place:'Old district',weapon:'weapon:dagger',priceCp:200});
const aid=number=>({kind:'AID',number,person:'Private recipient '+number,place:'Other district',words:quote});
const log=page=>({page,pages:2,total:8,entries:page===1?[aid(8),purchase(7),aid(6),purchase(5),aid(4),purchase(3)]:[aid(2),purchase(1)]});
const service=page=>({page,pages:2,total:7,running:0,entries:Array.from({length:page===1?6:1},(_,i)=>({kind:'HIRE',number:7-(page-1)*6-i,person:'Private worker',work:'Records',place:'Port',minute:1,remainingMinutes:1400,priceCp:200}))});
const play=(factPage=1,servicePage=1,seat='p1')=>({phase:'PLAY',revision:seat==='p1'?4:6,seat,company,world,sheet,recent:[],decisions:{},...(seat==='p1'?{factLog:log(factPage),serviceLog:service(servicePage)}:{})});
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
try{
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915},{width:1440,height:900},{width:1920,height:1080}]){
    const context=await browser.newContext({viewport,hasTouch:viewport.width<900}),page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let canonical=play(),failure=null,release,offline=false;
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error'&&!/Failed to load resource: the server responded with a status of (503|409)/.test(message.text()))errors.push(message.text());});
    await page.route('http://facts.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign'){
        const body=route.request().postDataJSON();sent.push(body);
        if(offline)throw Error('LOADED_PAGE_SHOULD_NOT_FETCH');
        if(body.factPage||body.servicePage){
          const kind=body.factPage?'fact':'service';assert.deepEqual(Object.keys(body).sort(),['expected',kind+'Page','gameId','seat'].sort());
          assert.equal(body.gameId,gameId);assert.equal(body.seat,'p1');assert.equal(body.expected,4);
          if(failure){const status=failure;failure=null;if(status===409)canonical={phase:'HANDOFF',revision:5,seat:'p2'};return route.fulfill({status,json:{status,error:'fixture'}});}
          if(release===null)await new Promise(resolve=>release=resolve);
          return route.fulfill({json:{status:200,gameId,view:play(body.factPage??1,body.servicePage??1)}});
        }
        if(body.verb==='PASS')canonical={phase:'HANDOFF',revision:5,seat:'p2'};
        if(body.verb==='REVEAL')canonical=play(1,1,'p2');
        return route.fulfill({json:{status:200,gameId,view:canonical}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);await route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://facts.test/');await page.locator('#fact-record summary').waitFor();if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const draft='My unsent action stays mine '+locale;await page.locator('textarea[name=words]').fill(draft);
    offline=true;const reads=sent.length;await page.locator('#fact-record summary').click();assert.equal(await page.locator('[data-fact-kind]').count(),6);
    assert.equal(await page.locator('[data-fact-kind="AID"][data-fact-number="8"] blockquote').textContent(),quote);
    assert.ok((await page.locator('#fact-record').innerText()).includes('Other district'));assert.ok((await page.locator('#fact-record').innerText()).includes(t['weapon:dagger']));
    assert.equal(sent.length,reads);offline=false;assert.equal(await page.locator('#fact-page-prev').isDisabled(),true);
    await page.locator('#service-record summary').click();await page.locator('#service-page-next').click();await page.waitForFunction(()=>document.getElementById('service-page-status')?.textContent.includes('2 / 2'));
    assert.equal(await page.locator('#fact-record').getAttribute('open'),'');assert.equal(await page.locator('textarea[name=words]').inputValue(),draft);
    release=null;await page.locator('#fact-page-next').click();await page.waitForFunction(()=>document.getElementById('stage').getAttribute('aria-busy')==='true');
    assert.equal(await page.locator('#fact-page-next').isDisabled(),true);assert.equal(await page.locator('#service-page-prev').isDisabled(),true);assert.equal(await page.locator('#lang').isDisabled(),true);
    while(!release)await new Promise(resolve=>setTimeout(resolve,10));release();
    await page.waitForFunction(()=>document.getElementById('fact-page-status')?.textContent.includes('2 / 2'));
    assert.equal(await page.locator('#fact-record').getAttribute('open'),'');assert.equal(await page.locator('#service-record').getAttribute('open'),'');assert.equal(await page.locator('[data-fact-kind]').count(),2);
    assert.ok((await page.locator('#service-page-status').innerText()).includes('1 / 2'));assert.equal(await page.locator('textarea[name=words]').inputValue(),draft);
    const text=await page.locator('#fact-record').innerText();assert.equal(text.includes('Private recipient 8'),false);assert.equal(text.includes('Private seller 7'),false);
    const storage=await page.evaluate(()=>({session:{...sessionStorage},local:{...localStorage}}));assert.equal(JSON.stringify(storage).includes('Private'),false);assert.equal(JSON.stringify(storage).includes(draft),false);
    await page.locator('#fact-record summary').scrollIntoViewIfNeeded();const box=await page.locator('#fact-page-prev').boundingBox();assert.ok(box.height>=40&&box.width>=40);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-facts-visible.png',fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    await page.locator('#fact-page-prev').click();await page.waitForFunction(()=>document.getElementById('fact-page-status')?.textContent.includes('1 / 2'));
    failure=503;await page.locator('#fact-page-next').click();await page.locator('#fact-page-retry').waitFor();assert.equal(await page.locator('[data-fact-kind]').count(),6);assert.equal(await page.locator('textarea[name=words]').inputValue(),draft);
    await page.locator('#fact-page-retry').click();await page.waitForFunction(()=>document.getElementById('fact-page-status')?.textContent.includes('2 / 2'));
    await page.locator('#lang').click();assert.ok((await page.locator('#fact-page-status').innerText()).includes('2 / 2'));assert.equal(await page.locator('textarea[name=words]').inputValue(),draft);await page.locator('#lang').click();
    await page.reload();await page.locator('#fact-record summary').waitFor();await page.locator('#fact-record summary').click();assert.ok((await page.locator('#fact-page-status').innerText()).includes('1 / 2'));
    failure=409;await page.locator('#fact-page-next').click();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();assert.equal(await page.locator('#fact-record').count(),0);assert.equal(await page.locator('#service-record').count(),0);assert.equal((await page.locator('#stage').innerText()).includes('Private'),false);
    await page.reload();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();assert.equal(await page.locator('#fact-record').count(),0);
    await page.getByRole('button',{name:t.reveal,exact:true}).click();await page.locator('textarea[name=words]').waitFor();assert.equal(await page.locator('#fact-record').count(),0);assert.equal(await page.locator('#service-record').count(),0);assert.equal(await page.locator('textarea[name=words]').inputValue(),'');
    assert.ok(sent.filter(body=>body.factPage||body.servicePage).every(body=>!Object.hasOwn(body,'operation')));assert.deepEqual(errors,[]);
    cases.push({locale,viewport,exactRead:true,pages:true,loadedOfflineRead:true,originalQuote:true,independentJournals:true,speechRetained:true,reloadFirstPage:true,fact503Retry:true,conflictHandoffReveal:true,noStorage:true,noDuplicate:true,noOverflow:true});await context.close();
  }
  await writeFile(output+'/mobile-fact-log-browser.json',JSON.stringify({kind:'synthetic_browser_fixture',cases},null,2));console.log(JSON.stringify({status:'PASS',cases:cases.length}));
}finally{await browser.close();}
