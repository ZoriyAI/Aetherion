// Renderer-only WebKit check. This does not claim JVM/gameplay acceptance.
// Usage: PLAYWRIGHT_MODULE=/abs/playwright-core node test/fourth-growth-browser.mjs NEW_OUTPUT_DIR
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,extname,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {words} from '../src/browser/campaign-words.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),out=resolve(process.argv[2]);
await mkdir(out,{recursive:false});
const lanRoot=resolve(root,'../../ops/pilot-2.0/lan');
const mime={'.png':'image/png','.jpg':'image/jpeg','.html':'text/html','.mjs':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname,base=path.startsWith('/art/')||path==='/launch.css'?lanRoot:root;
  const file=resolve(base,'.'+path);
  if(relative(base,file).startsWith('..')) {res.writeHead(403).end();return;}
  try{res.setHeader('Content-Type',mime[extname(file)]??'application/octet-stream');res.end(await readFile(file));}
  catch{res.writeHead(404).end();}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const browserName=process.env.PLAYWRIGHT_BROWSER??'webkit';
const browserType=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE)[browserName];
const browser=await browserType.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
const results=[];
try {
  for(const [locale,width,height] of [['RU',390,844],['EN',412,915]]) {
    const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
    const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
    for(const basis of ['FIGHTER','PALADIN','SORCERER','WIZARD']) {
      const url='http://127.0.0.1:'+server.address().port+'/test/fixtures/fourth-growth-browser.html?locale='+locale+'&basis='+basis;
      await page.goto(url+'&mode=CHOOSE');await page.waitForFunction(()=>window.fixtureReady);
      const fixed=page.locator('[data-action="growth-fourth-fixed"]'),roll=page.locator('[data-action="growth-fourth-roll"]');
      const first=page.locator('input[name="growthFirstAbility"]'),second=page.locator('input[name="growthSecondAbility"]');
      const clear=page.locator('#growth-fourth-clear');
      assert.equal(await page.evaluate(()=>window.fixtureView.growth.fourth.options.length),21);
      assert.equal(await first.count(),6);assert.equal(await second.count(),6);assert.ok(await fixed.isDisabled());assert.ok(await roll.isDisabled());
      await page.locator('#growth-fourth-first-choices').scrollIntoViewIfNeeded();
      await page.screenshot({path:resolve(out,locale+'-'+basis+'-abilities.png'),fullPage:true});
      const touch=await first.first().evaluate(node=>node.closest('label').getBoundingClientRect().height);assert.ok(touch>=44);
      await first.last().check();assert.ok(await roll.isDisabled());assert.ok(await second.first().isEnabled());
      await second.first().check();await fixed.click();
      assert.deepEqual(await page.evaluate(()=>window.sent),[{verb:'GROWTH',input:{decision:'FIXED',abilities:['STR','CHA']}}]);
      await clear.click();assert.ok(await roll.isDisabled());
      await first.nth(1).check();assert.ok(await roll.isDisabled());
      await page.locator('#growth-fourth-partners').scrollIntoViewIfNeeded();
      await page.screenshot({path:resolve(out,locale+'-'+basis+'-partners.png'),fullPage:true});
      await second.nth(2).check();assert.ok(!await roll.isDisabled());
      await page.locator('#growth-fourth-change-second').click();assert.ok(await roll.isDisabled());
      await second.nth(2).check();assert.deepEqual(await page.evaluate(()=>window.sent.length),1);
      const projected=await page.evaluate(()=>window.fixtureView.growth.fourth.options.find(option=>option.abilities.join(',')==='DEX,CON'));
      const preview=await page.locator('#growth-fourth-preview').innerText();
      assert.ok(preview.includes('+'+projected.fixedGain));assert.ok(preview.includes('14 → 15'));assert.ok(preview.includes('13 → 14'));
      const statLines=await page.locator('#growth-fourth-preview p').evaluateAll(nodes=>nodes.filter(n=>n.querySelector('strong')).map(n=>n.getBoundingClientRect().top));
      assert.equal(statLines.length,2);assert.ok(statLines[1]>statLines[0]);
      for(const control of [fixed,roll])assert.ok((await control.boundingBox()).height>=48);
      await page.locator('#growth-fourth-preview').scrollIntoViewIfNeeded();
      await page.screenshot({path:resolve(out,locale+'-'+basis+'-options.png'),fullPage:true});
      await roll.click();assert.deepEqual(await page.evaluate(()=>window.sent[1]),{verb:'GROWTH',input:{decision:'ROLL',abilities:['DEX','CON']}});
      await page.locator('#growth-fourth-roll-table').evaluate(node=>{node.open=true;});
      await page.locator('#growth-fourth-roll-table tr').last().scrollIntoViewIfNeeded();
      const visible=await page.locator('#growth-fourth-roll-table tr').last().evaluate(node=>{
        const r=node.getBoundingClientRect(),s=document.querySelector('#campaign-sheet').getBoundingClientRect(),f=document.querySelector('#campaign-actions').getBoundingClientRect();
        return r.top>=s.top&&r.bottom<=s.bottom&&r.bottom<f.top;
      });assert.equal(visible,true);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.reload();await page.waitForFunction(()=>window.fixtureReady);assert.ok(await roll.isDisabled());assert.equal(await first.last().isChecked(),false);
      await page.goto(url+'&mode=EARNED');await page.waitForFunction(()=>window.fixtureReady);
      assert.equal(await page.locator('[data-action^="growth-fourth-"]').count(),0);
      const receipt=await page.locator('#growth-fourth-result').innerText();assert.ok(receipt.includes('+'+projected.fixedGain));
      await page.reload();await page.waitForFunction(()=>window.fixtureReady);assert.equal(await page.locator('#growth-fourth-result').innerText(),receipt);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.locator('#growth-fourth').scrollIntoViewIfNeeded();
      await page.screenshot({path:resolve(out,locale+'-'+basis+'-earned.png'),fullPage:true});
      await page.evaluate(()=>{window.fixtureView={phase:'HANDOFF',revision:12,seat:'p2'};window.ctx.client.view=window.fixtureView;window.ctx.draw();});
      assert.equal(await page.locator('#growth-fourth').count(),0);assert.equal(await page.locator('#growth-record').count(),0);
      results.push({locale,basis,width,height,projectedOptions:21,firstAbilityChoices:6,partnerChoices:6,touchHeight:touch,reversibleChoice:true,canonicalReverseSelection:true,rollRowsVisible:visible,receiptReplay:true,handoffPrivate:true,fixedGain:projected.fixedGain});
    }
    assert.deepEqual(errors,[]);await context.close();
  }
  await writeFile(resolve(out,'proof.json'),JSON.stringify({boundary:'Renderer fixture only; no JVM, live GM or human acceptance',results},null,2));
  process.stdout.write(JSON.stringify({cases:results.length,browser:browserName,output:out})+'\n');
} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
