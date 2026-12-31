// Real mobile modules; retained synthetic cases and optional unchanged JVM DTO pairs.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {crossView} from './campaign-cross-fixture.mjs';
import {gameId} from './campaign-surge-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {validateCampaignView} from '../src/browser/campaign-client.mjs';
import {crossOrder} from '../src/browser/campaign-step-contract.mjs';
const engines=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const engine=process.env.PROOF_BROWSER||'webkit';assert.ok(process.argv[2],'Supply a fresh retained directory');
const output=resolve(process.argv[2]);await mkdir(output,{mode:0o700});
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const browser=await engines[engine].launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
const cases=[],scenarios=[];let sourceSha256=null;
for(const locale of ['RU','EN'])for(const width of [320,390])for(const steps of [true,false]) {
  const crawl=width===320,view=crossView(locale,steps,crawl);
  if(width===320) {
    view.company.heroes[1].character=locale==='RU'?'Марина, хранительница северной башни':'Marina, keeper of the northern tower';
    view.battle.members.find(member=>member.id==='p2').name=view.company.heroes[1].character;
    const name=locale==='RU'?'Александра, страж старого моста':'Alexandra, guardian of the old bridge';
    view.world.person=name;view.battle.person=name;view.battle.members.find(member=>member.id==='resident:opening').name=name;
  }
  scenarios.push({locale,width,steps,crawl,original:{status:200,gameId,view},order:'CROSS_N_E',via:'p2',kind:'fixture'});
}
if(process.env.DTO_SOURCE) {
  const bytes=await readFile(process.env.DTO_SOURCE),records=JSON.parse(bytes);sourceSha256=createHash('sha256').update(bytes).digest('hex');
  for(const record of records)validateCampaignView(record.response.view);
  const index=records.findIndex(record=>record.verb==='BATTLE' && crossOrder(record.input?.order));assert.ok(index>0);
  const original=records[index-1].response,after=records[index].response,order=records[index].input.order;
  const via=original.view.battle.crossOptions.find(option=>option.order===order).via;
  for(const locale of ['RU','EN'])for(const width of [320,390])scenarios.push({locale,width,original,after,order,via,kind:'jvm-dto',beforeRecord:index-1,afterRecord:index});
}
try {
  for(const scenario of scenarios) {
    const {locale,width,original,order,via}=scenario,t=words[locale],viewport={width,height:844};
    validateCampaignView(original.view);
    const context=await browser.newContext({viewport,isMobile:true,hasTouch:true}),page=await context.newPage();
    page.setDefaultTimeout(10000);const sent=[],errors=[];let current=original;
    const stem=locale+'-'+scenario.kind+'-'+width+(scenario.kind==='fixture'?(scenario.steps?'-steps':'-cross-only'):'');
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('http://cross.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON();
        if(body.verb) {
          assert.equal(body.verb,'BATTLE');assert.deepEqual(body.input,{order});assert.equal(body.expected,original.view.revision);
          assert.equal(body.seat,original.view.seat);assert.equal(body.gameId,original.gameId);sent.push(body);
          current=scenario.after??{status:200,gameId,view:{phase:'HANDOFF',revision:original.view.revision+1,seat:'p2'}};
        }
        return route.fulfill({json:current});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      return route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[url.pathname.split('.').at(-1)]});
    });
    await page.goto('http://cross.test/');await page.locator('#step-compass').waitFor();
    if(locale==='EN')await page.locator('#lang').tap();
    await page.locator('#step-compass summary').tap();assert.equal(await page.locator('#step-confirm').isDisabled(),true);
    const ally=page.locator('input[name="cross-ally"][value="'+via+'"]');
    const exit=page.locator('input[name="cross-direction"][data-cross-exit="'+crossOrder(order).second+'"]');
    await ally.tap();assert.equal(await page.locator('#step-confirm').isDisabled(),true);
    await exit.tap();assert.equal(sent.length,0);
    const offered=original.view.battle.crossOptions.find(option=>option.order===order);
    const preview=await page.locator('#step-preview').innerText(),allyName=original.view.battle.members.find(member=>member.id===via).name;
    for(const text of [allyName,t.stepCost,offered.cost+' '+t.stepFeet])assert.ok(preview.includes(text),text);
    if(offered.reactors.length)for(const id of offered.reactors)assert.ok(preview.includes(original.view.battle.members.find(member=>member.id===id).name));
    else assert.ok(preview.includes(t.stepSafe));
    assert.ok(!preview.includes('CROSS_') && !preview.includes('resident:'));
    await exit.scrollIntoViewIfNeeded();const before=await page.locator('#step-confirm').boundingBox(),scrollBefore=await page.locator('#campaign-sheet').evaluate(el=>el.scrollTop);
    const alternate=page.locator('input[name="cross-direction"]:not(:disabled)').filter({visible:true});
    const other=await alternate.evaluateAll(nodes=>nodes.find(node=>!node.checked)?.getAttribute('data-cross-exit'));
    if(other) {
      await page.locator('input[name="cross-direction"][data-cross-exit="'+other+'"]').tap();
      const after=await page.locator('#step-confirm').boundingBox();
      assert.ok(Math.abs(before.y-after.y)<=1,'Preview must keep confirmation position');
      assert.ok(Math.abs(scrollBefore-await page.locator('#campaign-sheet').evaluate(el=>el.scrollTop))<=1);
      await exit.tap();
    }
    await page.locator('#lang').tap();assert.equal(sent.length,0);await page.locator('#lang').tap();
    assert.equal(await exit.isChecked(),true);assert.equal(await page.locator('#step-confirm').isDisabled(),false);
    const labels=await page.locator('.step-direction').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return {width:r.width,height:r.height};}));
    assert.ok(labels.every(r=>r.width>=44 && r.height>=44));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
    await page.locator('#step-confirm').scrollIntoViewIfNeeded();await page.screenshot({path:output+'/'+stem+'-preview.png'});
    await page.locator('#step-compass').screenshot({path:output+'/'+stem+'-compass.png'});
    await writeFile(output+'/'+stem+'-preview.html',await page.content());
    // A reload discards an uncommitted choice and never submits it.
    await page.reload();await page.locator('#step-compass').waitFor();
    if(locale==='EN')assert.equal(await page.locator('#step-compass summary').innerText(),t.crossCompass);
    await page.locator('#step-compass summary').tap();assert.equal(await page.locator('#step-confirm').isDisabled(),true);assert.equal(sent.length,0);
    await ally.tap();await exit.tap();await page.locator('#step-confirm').tap();
    await page.waitForFunction(()=>!document.getElementById('step-compass'));assert.equal(sent.length,1);
    await page.screenshot({path:output+'/'+stem+'-after.png'});await page.reload();await page.locator('#campaign-sheet').waitFor();
    assert.equal(sent.length,1);assert.equal(await page.locator('#step-compass').count(),0);assert.deepEqual(errors,[]);
    cases.push({locale,kind:scenario.kind,viewport,steps:scenario.steps,crawl:scenario.crawl,beforeRecord:scenario.beforeRecord,afterRecord:scenario.afterRecord,
      beforeRevision:original.view.revision,afterRevision:current.view.revision,preview,request:sent[0],labels,stablePreview:true,errors,pass:true});
    await context.close();
  }
} finally {await browser.close();}
await writeFile(output+'/report.json',JSON.stringify({boundary:'Production mobile modules in isolated WebKit route. Fixture projections are synthetic. JVM cases replay unchanged real packaged-JVM response pairs with recorded command; not a live server connection, live AI or physical-phone/human acceptance.',engine,dtoSource:process.env.DTO_SOURCE,sourceSha256,cases},null,2));
console.log(JSON.stringify({cases:cases.length,pass:cases.every(row=>row.pass),output}));
