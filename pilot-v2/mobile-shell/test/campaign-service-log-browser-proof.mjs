// Synthetic HTTP responses exercise the real client. The packaged server is checked by campaign-service-history.py.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const output=process.env.SERVICE_PROOF_DIR;if(!output)throw Error('SERVICE_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const gameId='b'.repeat(32),company={starter:'p1',premise:'Fixture',heroes:[{seat:'p1',character:'Hero One',basis:'FIGHTER'},{seat:'p2',character:'Hero Two',basis:'ROGUE'}]};
const world={place:'Port',person:'Keeper',need:'Need',opening:'Opening',central:'Opportunity',side:'Side'};
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const hire=(number)=>({kind:'HIRE',number,person:'Private provider '+number,work:'Arrange records',place:'Port',minute:1,remainingMinutes:1400,priceCp:200});
const work=(number,status='RUNNING')=>({kind:'WORK',number,person:'Private provider '+number,work:'Arrange records',place:'Port',minute:2,beneficiary:'Keeper',minutes:10,remainingMinutes:status==='RUNNING'?10:0,status});
const log=(page)=>({page,pages:2,total:8,running:2,entries:page===1?[work(1),work(2),hire(4),hire(3),hire(2),hire(1)]:[work(3,'DONE'),work(4,'INTERRUPTED')]});
const play=(page=1,revision=4)=>({phase:'PLAY',revision,seat:'p1',company,world,sheet,recent:[],decisions:{},minute:41,serviceLog:log(page),activeLog:{page:1,pages:1,total:4,entries:[1,2,3,4].map(hire)},lastHire:{person:hire(4).person,work:hire(4).work,priceCp:200,remainingMinutes:1400},lastWork:{person:work(2).person,work:work(2).work,beneficiary:'Keeper',status:'RUNNING',remainingMinutes:10}});
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
try{
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915},{width:1440,height:900},{width:1920,height:1080}]){
    const context=await browser.newContext({viewport,hasTouch:viewport.width<900}),page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let canonical=play(),failure=null,release;
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error'&&!/Failed to load resource: the server responded with a status of (503|409)/.test(message.text()))errors.push(message.text());});
    await page.route('http://service.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign'){
        const body=route.request().postDataJSON();sent.push(body);
        if(body.servicePage){
          assert.deepEqual(Object.keys(body).sort(),['expected','gameId','seat','servicePage']);
          assert.equal(body.gameId,gameId);assert.equal(body.seat,'p1');assert.equal(body.expected,4);
          if(failure){const status=failure;failure=null;if(status===409)canonical={phase:'HANDOFF',revision:5,seat:'p2'};return route.fulfill({status,json:{status,error:'fixture'}});}
          if(release===null)await new Promise(resolve=>release=resolve);
          return route.fulfill({json:{status:200,gameId,view:play(body.servicePage)}});
        }
        return route.fulfill({json:{status:200,gameId,view:canonical}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);await route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://service.test/');await page.locator('#service-record summary').waitFor();if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const initialRequests=sent.length;
    await context.setOffline(true);
    await page.locator('#active-record summary').click();
    assert.equal(await page.locator('#active-record summary').textContent(),t.activeLog+' · 4');
    assert.equal(await page.locator('#active-log-entries [data-active-number]').count(),4);
    assert.ok(await page.locator('[data-active-number="1"]').isVisible());
    assert.ok((await page.locator('[data-active-number="1"]').textContent()).includes(hire(1).person));
    assert.equal(await page.locator('#active-record').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    assert.equal(sent.length,initialRequests);
    await page.locator('#active-record summary').click();
    await context.setOffline(false);
    await page.locator('#service-record summary').click();assert.equal(await page.locator('[data-service-kind]').count(),6);
    assert.equal(await page.locator('[data-service-kind="WORK"][data-service-number="2"]').count(),1);
    assert.equal((await page.locator('#service-record').innerText()).includes(t.lastWork),false);
    assert.equal(await page.locator('#service-page-prev').isDisabled(),true);
    release=null;await page.locator('#service-page-next').click();await page.waitForFunction(()=>document.getElementById('stage').getAttribute('aria-busy')==='true');
    assert.equal(await page.locator('#service-page-next').isDisabled(),true);assert.equal(await page.locator('#lang').isDisabled(),true);
    while(!release)await new Promise(resolve=>setTimeout(resolve,10));release();
    await page.waitForFunction(()=>document.getElementById('service-page-status')?.textContent.includes('2 / 2'));
    assert.equal(await page.locator('#service-record').getAttribute('open'),'');assert.equal(await page.locator('[data-service-kind]').count(),2);
    const text=await page.locator('#service-record').innerText();assert.ok(text.includes(t.WORK_DONE));assert.ok(text.includes(t.WORK_INTERRUPTED));assert.equal(text.includes(t.workLeft),false);assert.equal(text.includes('Private provider 1'),false);
    const storage=await page.evaluate(()=>({session:{...sessionStorage},local:{...localStorage}}));assert.equal(JSON.stringify(storage).includes('Private provider'),false);
    await page.locator('#service-record summary').scrollIntoViewIfNeeded();
    const controlBox=await page.locator('#service-page-prev').boundingBox();assert.ok(controlBox.height>=40&&controlBox.width>=40);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-history-visible.png',fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    await page.locator('#service-page-prev').click();await page.waitForFunction(()=>document.getElementById('service-page-status')?.textContent.includes('1 / 2'));
    failure=503;await page.locator('#service-page-next').click();await page.locator('#service-page-retry').waitFor();assert.equal(await page.locator('[data-service-kind]').count(),6);
    await page.locator('#service-page-retry').click();await page.waitForFunction(()=>document.getElementById('service-page-status')?.textContent.includes('2 / 2'));
    await page.reload();await page.locator('#service-record summary').waitFor();await page.locator('#service-record summary').click();assert.ok((await page.locator('#service-page-status').innerText()).includes('1 / 2'));
    failure=409;await page.locator('#service-page-next').click();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();assert.equal(await page.locator('#active-record,#service-record').count(),0);assert.equal((await page.locator('#stage').innerText()).includes('Private provider'),false);
    await page.reload();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();assert.equal(await page.locator('#active-record,#service-record').count(),0);
    assert.ok(sent.every(body=>!Object.hasOwn(body,'operation')));assert.deepEqual(errors,[]);cases.push({locale,viewport,offlineCurrentHires:true,exactRead:true,pages:true,reloadFirstPage:true,service503Retry:true,conflictHandoff:true,noStorage:true,noDuplicate:true,noOverflow:true});await context.close();
  }
  await writeFile(output+'/mobile-service-log-browser.json',JSON.stringify({kind:'synthetic_browser_fixture',cases},null,2));console.log(JSON.stringify({status:'PASS',cases:cases.length}));
}finally{await browser.close();}
