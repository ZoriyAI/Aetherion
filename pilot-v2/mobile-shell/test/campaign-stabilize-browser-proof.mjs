// Production browser modules with isolated API projections; no JVM or human acceptance claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {surgeView,gameId} from './campaign-surge-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const {webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
assert.ok(process.argv[2],'Provide a new directory for synthetic evidence');
const output=resolve(process.argv[2]);await mkdir(output,{mode:0o700});
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const browser=await webkit.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
const cases=[];
try {
  for(const locale of ['RU','EN'])for(const viewport of [{width:320,height:844},{width:390,height:844},{width:412,height:915}])for(const success of [true,false]) {
    const context=await browser.newContext({viewport,isMobile:true,hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(8000);
    const sent=[],errors=[],target=locale==='RU'?'Ника $& {0}':'Nika $& {0}',order='HELP_STABILIZE:p2';
    let current=surgeView(true);
    current.company.heroes.push({seat:'p2',character:target,basis:'WIZARD'});
    current.battle.members.push({id:'p2',name:target,x:0,y:5,down:true});
    Object.assign(current.battle,{canAct:true,legal:[order,'END_TURN']});
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://stabilize.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON();
        if(body.verb) {
          assert.equal(body.expected,current.revision);assert.equal(body.seat,current.seat);assert.equal(body.verb,'BATTLE');
          assert.deepEqual(body.input,{order});sent.push(body);
          current={...current,revision:current.revision+1,battle:{...current.battle,canAct:false,legal:['END_TURN'],dice:[success?10:9],
            stabilization:{target:'p2',dc:10,total:success?10:9,success},
            members:current.battle.members.map(member=>member.id==='p2'&&success?{...member,stable:true}:member)}};
        }
        return route.fulfill({json:{status:200,view:current,gameId}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      return route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[url.pathname.split('.').at(-1)]});
    });
    await page.goto('http://stabilize.test/');await page.locator('#HELP_STABILIZE-help').waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const action=()=>page.getByRole('button').filter({hasText:t.HELP_STABILIZE});
    assert.equal(await action().count(),1);assert.ok((await action().innerText()).includes(target));assert.equal(sent.length,0);
    assert.equal(await action().getAttribute('aria-describedby'),'HELP_STABILIZE-help');
    assert.equal(await page.locator('#HELP_STABILIZE-help').innerText(),t.HELP_STABILIZEHelp);
    await page.locator('#HELP_STABILIZE-help').scrollIntoViewIfNeeded();
    await action().scrollIntoViewIfNeeded();const bounds=await action().boundingBox();assert.ok(bounds.height>=44);assert.ok(bounds.width>=44);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
    assert.equal(await page.locator('#campaign-actions').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
    const hit=await action().evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));});assert.equal(hit,true);
    const stem=locale+'-'+viewport.width+'-'+(success?'success':'failure');
    await page.screenshot({path:output+'/'+stem+'-offer.png'});
    await action().tap();await page.locator('#stabilization-result').waitFor();assert.equal(sent.length,1);
    assert.equal(await action().count(),0);assert.equal(await page.locator('#stabilization-result').getAttribute('role'),'status');
    const result=await page.locator('#stabilization-result').innerText();assert.ok(result.includes(target));assert.ok(result.includes(t[success?'stabilizationSuccess':'stabilizationFailure']));
    await page.locator('#stabilization-result').scrollIntoViewIfNeeded();await page.screenshot({path:output+'/'+stem+'-result.png'});
    await page.locator('#lang').click();await page.locator('#lang').click();assert.equal(sent.length,1);
    await page.reload();await page.locator('#stabilization-result').waitFor();assert.equal(sent.length,1);
    if(success) {
      await page.getByText(t.combatMembers,{exact:true}).click();
      await page.getByText(t.stableUnconscious,{exact:true}).scrollIntoViewIfNeeded();
      assert.equal(await page.getByText(t.stableUnconscious,{exact:true}).isVisible(),true);
      await page.screenshot({path:output+'/'+stem+'-stable.png'});
    }
    current={phase:'HANDOFF',revision:current.revision+1,seat:'p2'};await page.reload();
    await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();assert.equal(await page.locator('#stabilization-result,#HELP_STABILIZE-help').count(),0);
    assert.equal(sent.length,1);assert.deepEqual(errors,[]);
    cases.push({locale,viewport,success,commands:sent.length,button:bounds,hit,pass:true});await context.close();
  }
} finally {await browser.close();}
await writeFile(output+'/report.json',JSON.stringify({boundary:'WebKit production-module synthetic API fixtures; no JVM, physical phone or owner evidence',cases},null,2));
console.log(JSON.stringify({cases:cases.length,pass:cases.every(item=>item.pass),output}));
