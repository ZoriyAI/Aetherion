// Renderer-only WebKit check. This does not claim JVM/gameplay acceptance.
// Usage: PLAYWRIGHT_MODULE=/abs/playwright-core node test/fifth-growth-browser.mjs NEW_OUTPUT_DIR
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
    const page=await context.newPage(),errors=[];page.on('pageerror',error=>{errors.push(error.message);process.stderr.write(error.stack+'\n');});
    for(const basis of ['FIGHTER','MONK','PALADIN','BARD','WARLOCK','SORCERER','WIZARD']) {
      const url='http://127.0.0.1:'+server.address().port+'/test/fixtures/fifth-growth-browser.html?locale='+locale+'&basis='+basis;
      await page.goto(url+'&mode=CHOOSE');await page.waitForFunction(()=>window.fixtureReady);
      assert.equal(await page.locator('#growth-fifth').count(),1);
      assert.equal(await page.locator('#growth-fifth-roll-table tr').count(),1+await page.evaluate(()=>window.fixtureView.growth.die));
      assert.equal(await page.locator('#growth-fifth').innerText().then(text=>/\+\d+/.test(text)),true);
      const fixed=page.locator('[data-action="growth-fifth-fixed"]'),roll=page.locator('[data-action="growth-fifth-roll"]');
      for(const control of [fixed,roll])assert.ok((await control.boundingBox()).height>=48);
      assert.deepEqual(await page.evaluate(()=>window.sent),[]);
      await roll.click();assert.deepEqual(await page.evaluate(()=>window.sent),[{verb:'GROWTH',input:{decision:'ROLL'}}]);
      await page.locator('#growth-fifth h3').scrollIntoViewIfNeeded();
      await page.screenshot({path:resolve(out,locale+'-'+basis+'-choose.png'),fullPage:true});
      await page.locator('#growth-fifth-roll-table').evaluate(node=>{node.open=true;});
      await page.locator('#growth-fifth-roll-table tr').last().scrollIntoViewIfNeeded();
      const visible=await page.locator('#growth-fifth-roll-table tr').last().evaluate(node=>{
        const r=node.getBoundingClientRect(),s=document.querySelector('#campaign-sheet').getBoundingClientRect(),f=document.querySelector('#campaign-actions').getBoundingClientRect();
        return r.top>=s.top&&r.bottom<=s.bottom&&r.bottom<f.top;
      });assert.equal(visible,true);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.reload();await page.waitForFunction(()=>window.fixtureReady);assert.deepEqual(await page.evaluate(()=>window.sent),[]);
      await fixed.click();assert.deepEqual(await page.evaluate(()=>window.sent),[{verb:'GROWTH',input:{decision:'FIXED'}}]);
      await page.goto(url+'&mode=EARNED');await page.waitForFunction(()=>window.fixtureReady);
      assert.equal(await page.locator('[data-action^="growth-fifth-"]').count(),0);
      const receipt=await page.locator('#growth-fifth-result').innerText();assert.ok(receipt.includes('+'+await page.evaluate(()=>window.fixtureView.growth.fifth.fixedGain)));
      await page.reload();await page.waitForFunction(()=>window.fixtureReady);assert.equal(await page.locator('#growth-fifth-result').innerText(),receipt);
      await page.locator('#growth-fifth h3').scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,locale+'-'+basis+'-earned.png'),fullPage:true});
      await page.evaluate(()=>{window.fixtureView={phase:'HANDOFF',revision:13,seat:'p2'};window.ctx.client.view=window.fixtureView;window.ctx.draw();});
      assert.equal(await page.locator('#growth-record').count(),0);assert.equal(await page.locator('#growth-fifth').count(),0);
      results.push({locale,basis,width,height,rollRowsVisible:visible,receiptReplay:true,handoffPrivate:true,explicitChoice:true});
    }
    for(const [scenario,basis]of [['font','BARD'],['font-battle','BARD'],['healing','CLERIC'],['beams','WARLOCK'],['beams-stop','WARLOCK']]) {
      await page.goto('http://127.0.0.1:'+server.address().port+'/test/fixtures/fifth-growth-browser.html?mode=EARNED&locale='+locale+'&basis='+basis+'&scenario='+scenario);
      await page.waitForFunction(()=>window.fixtureReady);assert.deepEqual(await page.evaluate(()=>window.sent),[]);
      if(scenario!=='font') {
        const history=page.locator('#growth-history');assert.equal(await history.count(),1);
        assert.equal(await history.evaluate(node=>node.open),false);
        assert.equal(await page.locator('#growth-record').count(),0);
        assert.equal(await history.locator('[data-earned-level]').count(),4);
        assert.equal(await history.locator('h4').first().isVisible(),false);
      }
      if(scenario==='font') {
        await page.locator('#font-controls summary').click();
        const separateCircle=await page.locator('[data-font-circle="3"]').evaluate(node=>{
          const range=document.createRange();range.selectNodeContents(node.firstChild);
          return node.querySelector('span').getBoundingClientRect().top>=range.getBoundingClientRect().bottom;
        });assert.equal(separateCircle,true);
        await page.screenshot({path:resolve(out,locale+'-font-ready.png'),fullPage:true});
        await page.locator('[data-font-circle="3"]').click();
        assert.deepEqual(await page.evaluate(()=>window.sent),[{verb:'FONT_OF_INSPIRATION',input:{circle:3}}]);
      }
      if(scenario==='font-battle') {
        assert.equal(await page.locator('#font-controls').count(),0);
        const selected=page.locator('#campaign-actions [data-font-circle="3"]');
        assert.ok((await selected.innerText()).includes(words[locale].circle+': 3'));
        assert.ok((await selected.innerText()).includes(words[locale].fontBattleSpend));
        assert.ok((await selected.boundingBox()).height>=48);
        assert.ok(!(await selected.innerText()).includes('undefined'));
        await page.screenshot({path:resolve(out,locale+'-font-battle-ready.png'),fullPage:true});
        await selected.click();assert.deepEqual(await page.evaluate(()=>window.sent),[{verb:'BATTLE',input:{order:'FONT_OF_INSPIRATION:3'}}]);
      }
      if(scenario==='healing') {
        const form=page.locator('#healing-CURE'),selects=form.locator('select'),submit=form.locator('button');
        assert.ok(await submit.isDisabled());await selects.nth(0).selectOption('3');assert.ok(await submit.isDisabled());
        await selects.nth(1).selectOption('p2');assert.ok(await submit.isEnabled());assert.deepEqual(await page.evaluate(()=>window.sent),[]);
        await form.locator('h4').evaluate(node=>node.scrollIntoView({block:'start'}));
        await page.screenshot({path:resolve(out,locale+'-healing-ready.png'),fullPage:true});
        await submit.click();assert.deepEqual(await page.evaluate(()=>window.sent),[{verb:'BATTLE',input:{order:'CURE:3:p2'}}]);
      }
      if(scenario.startsWith('beams')) {
        if(scenario==='beams') {
        assert.ok((await page.locator('#ELDRITCH_BLAST-cost').innerText()).includes(words[locale].eldritchContinuationCost));
        const beam=page.locator('[data-beam-continuation]');
        assert.ok((await beam.innerText()).includes(words[locale].eldritchNextBeam));
        assert.ok(!(await beam.innerText()).includes(words[locale].eldritchContinuationCost));
        const iconClear=await beam.evaluate(node=>{
          const box=node.getBoundingClientRect(),icon=getComputedStyle(node,'::before');
          return node.querySelector('.order-cost').getBoundingClientRect().left>=box.left+parseFloat(icon.left)+parseFloat(icon.width);
        });assert.equal(iconClear,true);
        await page.screenshot({path:resolve(out,locale+'-beams-ready.png'),fullPage:true});
        } else {
          assert.equal(await page.locator('[data-beam-continuation]').count(),0);
          assert.equal(await page.locator('#eldritch-no-target').innerText(),words[locale].eldritchNoTarget);
          assert.ok(await page.locator('#eldritch-no-target').isVisible());
          const history=page.locator('#growth-history');await history.locator('summary').click();
          assert.ok(await history.locator('h4').first().isVisible());assert.deepEqual(await page.evaluate(()=>window.sent),[]);
          await history.locator('summary').click();
        }
        const end=page.getByRole('button',{name:words[locale].END_ELDRITCH_BLAST});
        if(scenario==='beams-stop')assert.equal(await end.getAttribute('aria-describedby'),'eldritch-no-target');
        await end.click();
        assert.deepEqual(await page.evaluate(()=>window.sent),[{verb:'BATTLE',input:{order:'END_ELDRITCH_BLAST'}}]);
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.screenshot({path:resolve(out,locale+'-'+scenario+'.png'),fullPage:true});
      await page.evaluate(()=>{window.fixtureView={phase:'HANDOFF',revision:13,seat:'p2'};window.ctx.client.view=window.fixtureView;window.ctx.draw();});
      assert.equal(await page.locator('#font-controls,#healing-CURE,#ELDRITCH_BLAST-cost,#growth-history,#eldritch-no-target,[data-font-circle]').count(),0);
      results.push({locale,scenario,width,height,explicitChoice:true,handoffPrivate:true});
    }
    assert.deepEqual(errors,[]);await context.close();
  }
  await writeFile(resolve(out,'proof.json'),JSON.stringify({boundary:'Renderer fixture only; no JVM, live GM or human acceptance',results},null,2));
  process.stdout.write(JSON.stringify({cases:results.length,browser:browserName,output:out})+'\n');
} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
