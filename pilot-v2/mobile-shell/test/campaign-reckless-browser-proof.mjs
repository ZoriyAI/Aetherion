// Actual production modules and isolated API projections; no rules-engine or human acceptance claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {fixture} from './campaign-reckless-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const output=process.env.RECKLESS_PROOF_DIR;if(!output)throw Error('RECKLESS_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url),gameId='b'.repeat(32);
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
try {
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915}])for(const grouped of [false,true]) {
    const context=await browser.newContext({viewport,hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let current=fixture(grouped);
    const alias=locale==='RU'?'Шаг навстречу буре':'Step into the storm';
    if(grouped)current.company.worldTerms={locale,names:{RECKLESS_ATTACK:alias}};
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://reckless.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON();
        if(body.verb) {
          assert.equal(body.expected,current.revision);assert.equal(body.seat,current.seat);assert.equal(body.verb,'BATTLE');
          assert.deepEqual(Object.keys(body.input),['order']);assert.ok(current.battle.legal.includes(body.input.order));
          sent.push(body);current={...current,revision:current.revision+1};
        }
        return route.fulfill({json:{status:200,view:current,gameId}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);return route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://reckless.test/');await page.locator('#reckless-choice').waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const toggle=()=>page.getByRole('checkbox',{name:grouped?alias+' · '+t.RECKLESS_ATTACK:t.RECKLESS_ATTACK,exact:true});
    const action=order=>page.getByRole('button',{name:t[order.split(':')[0]]+(grouped?' · '+t.target+': Keeper':''),exact:true});
    assert.equal(await toggle().isChecked(),false);assert.equal(sent.length,0);
    await toggle().scrollIntoViewIfNeeded();const bounds=await toggle().locator('..').boundingBox();assert.ok(bounds.height>=48);
    assert.equal(await toggle().getAttribute('aria-describedby'),'reckless-help reckless-choice-status');
    assert.equal(await page.locator('#reckless-help').textContent(),t.recklessHelp);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-'+(grouped?'group':'solo')+'.png',fullPage:true});
    const ordinary=current.battle.legal.filter(order=>!order.startsWith('RECKLESS_')&&order!=='END_TURN');
    for(const order of ordinary) {
      assert.equal(await action(order).count(),1);await toggle().check();assert.equal(sent.length,ordinary.indexOf(order));
      await action(order).click();await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');
      assert.equal(sent.at(-1).input.order,'RECKLESS_'+order);assert.equal(await toggle().isChecked(),false);
    }
    await toggle().check();await toggle().uncheck();const count=sent.length;
    await action(ordinary[0]).click();await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');
    assert.equal(sent.length,count+1);assert.equal(sent.at(-1).input.order,ordinary[0]);
    await toggle().check();await page.locator('#lang').click();await page.locator('#lang').click();assert.equal(await toggle().isChecked(),true);
    const commands=sent.length;await page.reload();await toggle().waitFor();assert.equal(await toggle().isChecked(),false);assert.equal(sent.length,commands);
    current={...current,revision:current.revision+1,battle:{...current.battle,reckless:true,legal:['END_TURN']}};
    await page.reload();await page.locator('#reckless-active').waitFor();assert.equal(await toggle().count(),0);
    assert.equal(await page.locator('#reckless-active').textContent(),t.recklessActive);
    current={phase:'HANDOFF',revision:current.revision+1,seat:'p2'};
    await page.reload();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    assert.equal(await page.locator('#reckless-active,#reckless-choice,#reckless-help').count(),0);
    assert.equal(sent.length,commands);assert.deepEqual(errors,[]);
    cases.push({locale,viewport,grouped,attacks:ordinary.length,commands:sent.length,pass:true});await context.close();
  }
} finally {await browser.close();}
await writeFile(output+'/report.json',JSON.stringify({boundary:'Chromium production-module fixtures; no real JVM or human evidence',cases},null,2));
console.log(JSON.stringify(cases));
