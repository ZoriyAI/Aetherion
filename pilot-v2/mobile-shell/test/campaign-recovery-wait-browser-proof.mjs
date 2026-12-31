// Production browser modules and isolated server projections; no engine or human acceptance claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {surgeView,gameId} from './campaign-surge-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const {webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
assert.ok(process.argv[2],'Provide a new directory for retained synthetic evidence');
const output=resolve(process.argv[2]);await mkdir(output,{mode:0o700});
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const browser=await webkit.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}),cases=[];
try {
  for(const locale of ['RU','EN'])for(const width of [320,390,412])for(const ended of [false,true]) {
    const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true}),page=await context.newPage();
    page.setDefaultTimeout(8000);const sent=[],errors=[];let current=surgeView();
    if(ended)Object.assign(current.battle,{ended:true,outcome:'HERO_STABLE',legal:[]});else delete current.battle;
    current.canWaitForRecovery=true;
    Object.assign(current.runtime,{currentHp:0,conditions:['UNCONSCIOUS'],death:{successes:0,failures:0,stable:true,dead:false}});
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://recovery-wait.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON();
        if(body.verb) {
          assert.equal(body.expected,current.revision);assert.equal(body.seat,current.seat);
          assert.equal(body.verb,'WAIT_FOR_RECOVERY');assert.deepEqual(body.input,{});sent.push(body);
          current={...current,revision:current.revision+1,recoveryWait:{minutes:137,count:2}};delete current.canWaitForRecovery;
          current.runtime={...current.runtime,currentHp:1,conditions:[],death:{successes:0,failures:0,stable:false,dead:false}};
        }
        return route.fulfill({json:{status:200,gameId,view:current}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      return route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[url.pathname.split('.').at(-1)]});
    });
    await page.goto('http://recovery-wait.test/');await page.getByRole('button',{name:words.RU.recoveryWaitTitle,exact:true}).waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const offer=()=>page.getByRole('button',{name:t.recoveryWaitTitle,exact:true});
    await offer().scrollIntoViewIfNeeded();await offer().tap();
    assert.equal(sent.length,0);assert.equal(await page.locator('#recovery-wait-help').innerText(),t.recoveryWaitHelp);
    const confirm=()=>page.getByRole('button',{name:t.recoveryWaitConfirm,exact:true});
    const bounds=await confirm().boundingBox();assert.ok(bounds.height>=44);assert.ok(bounds.width>=44);
    assert.equal(await confirm().getAttribute('aria-describedby'),'recovery-wait-help');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
    assert.equal(await page.locator('#campaign-actions').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
    const stem=locale+'-'+width+'-'+(ended?'ended':'free');await page.screenshot({path:output+'/'+stem+'-confirm.png'});
    await page.getByRole('button',{name:t.recoveryWaitCancel,exact:true}).tap();assert.equal(sent.length,0);
    await offer().tap();await page.locator('#lang').click();await page.locator('#lang').click();assert.equal(sent.length,0);
    await page.reload();await offer().waitFor();assert.equal(await confirm().count(),0);assert.equal(sent.length,0);
    await offer().tap();await confirm().evaluate(el=>{el.click();el.click();});
    await page.locator('#recovery-wait-result').waitFor();assert.equal(sent.length,1);
    assert.equal(await page.locator('#recovery-wait-result').innerText(),t.recoveryWaitResult.replace('{0}','137').replace('{1}','2'));
    assert.equal(await offer().count(),0);await page.screenshot({path:output+'/'+stem+'-result.png'});
    await page.reload();await page.locator('#recovery-wait-result').waitFor();assert.equal(sent.length,1);
    current={phase:'HANDOFF',seat:'p2',revision:current.revision+1};await page.reload();
    await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    assert.equal(await page.locator('#recovery-wait-result').count(),0);assert.equal(await offer().count(),0);
    assert.equal(await confirm().count(),0);assert.equal(sent.length,1);assert.deepEqual(errors,[]);
    cases.push({locale,width,ended,explicitConsent:true,emptyInput:true,noDuplicate:true,minutes:137,count:2,
      noAutoReload:true,privateHandoff:true,touchControls:true,noHorizontalOverflow:true,consoleErrors:0});
    await context.close();
  }
  await writeFile(output+'/report.json',JSON.stringify({evidence:'Synthetic server projections in production WebKit modules',cases},null,2)+'\n');
  console.log(JSON.stringify({cases:cases.length,report:output+'/report.json'}));
} finally {await browser.close();}
