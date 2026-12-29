// Renderer-only WebKit check. This does not claim JVM/gameplay acceptance.
// Usage: PLAYWRIGHT_MODULE=/abs/playwright-core node test/third-growth-browser.mjs NEW_OUTPUT_DIR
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
const {webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
const browser=await webkit.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
const results=[];
try {
  for(const [locale,width,height]of [['RU',390,844],['EN',412,915]]){
    const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
    const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
    for(const basis of ['BARBARIAN','BARD','CLERIC','DRUID','FIGHTER','MONK','PALADIN','RANGER','ROGUE','SORCERER','WARLOCK','WIZARD']){
      const url='http://127.0.0.1:'+server.address().port+'/test/fixtures/third-growth-browser.html?locale='+locale+'&basis='+basis;
      await page.goto(url+'&mode=CHOOSE');await page.waitForFunction(()=>window.fixtureReady);
      const fixed=page.locator('[data-action="growth-third-fixed"]'),roll=page.locator('[data-action="growth-third-roll"]');
      assert.ok(await fixed.isDisabled());assert.ok(await roll.isDisabled());
      await page.locator('#growth-third').scrollIntoViewIfNeeded();
      const radio=page.locator('input[name="growthSubclass"]'),step=page.locator('#growth-subclass-step'),clear=page.locator('#growth-subclass-clear');
      assert.equal(await radio.isChecked(),false);assert.equal(await step.innerText(),words[locale].growthSubclassPending);assert.equal(await clear.isVisible(),false);
      await radio.check();assert.equal(await fixed.isDisabled(),false);assert.equal(await roll.isDisabled(),false);
      assert.equal(await step.innerText(),words[locale].growthSubclassReady);assert.deepEqual(await page.evaluate(()=>window.sent),[]);
      await clear.click();assert.equal(await radio.isChecked(),false);assert.ok(await fixed.isDisabled());assert.ok(await roll.isDisabled());
      assert.equal(await step.innerText(),words[locale].growthSubclassPending);assert.deepEqual(await page.evaluate(()=>window.sent),[]);
      await radio.check();assert.equal(await step.innerText(),words[locale].growthSubclassReady);
      await roll.click();assert.equal((await page.evaluate(()=>window.sent)).length,1);
      assert.deepEqual(await page.evaluate(()=>window.sent[0]),{verb:'GROWTH',input:{decision:'ROLL',subclass:await radio.inputValue()}});
      const chosen=await page.evaluate(()=>({width:document.documentElement.scrollWidth,inner:innerWidth,text:document.querySelector('#growth-third').innerText}));
      assert.ok(chosen.width<=width,'page overflow '+basis+' '+locale);
      const touch=await radio.evaluate(node=>node.closest('label').getBoundingClientRect().height);assert.ok(touch>=44);
      for(const control of [fixed,roll]) assert.ok((await control.boundingBox()).height>=48);
      await page.locator('#growth-third').evaluate(node=>{const sheet=document.querySelector('#campaign-sheet');sheet.scrollTop+=node.getBoundingClientRect().top-sheet.getBoundingClientRect().top;});
      const radioVisible=await radio.evaluate(node=>{const r=node.closest('label').getBoundingClientRect(),s=document.querySelector('#campaign-sheet').getBoundingClientRect();return r.top>=s.top && r.bottom<=s.bottom;});assert.equal(radioVisible,true,'subclass near title '+basis+' '+locale);
      if(['FIGHTER','SORCERER','WARLOCK'].includes(basis))await page.screenshot({path:resolve(out,locale+'-'+basis+'-choose.png'),fullPage:true});
      await page.locator('#growth-roll-table').evaluate(node=>{node.open=true;});
      await page.locator('#growth-roll-table tr').last().scrollIntoViewIfNeeded();
      const tableVisible=await page.locator('#growth-roll-table tr').last().evaluate(node=>{const r=node.getBoundingClientRect(),s=document.querySelector('#campaign-sheet').getBoundingClientRect(),f=document.querySelector('#campaign-actions').getBoundingClientRect();return r.top>=s.top&&r.bottom<=s.bottom&&r.bottom<f.top;});assert.equal(tableVisible,true);
      const bottom=await page.evaluate(()=>{const s=document.querySelector('#campaign-sheet'),f=document.querySelector('#campaign-actions');s.scrollTop=s.scrollHeight;const a=s.getBoundingClientRect(),b=f.getBoundingClientRect(),l=s.lastElementChild.getBoundingClientRect();return {sheetBottom:a.bottom,footerTop:b.top,lastBottom:l.bottom,gap:b.top-a.bottom,padding:getComputedStyle(s).paddingBottom};});
      assert.ok(bottom.gap>=12,'separate footer '+basis+' '+locale);assert.ok(bottom.lastBottom<=bottom.footerTop-40,'readable last line '+basis+' '+locale);
      if(['FIGHTER','SORCERER'].includes(basis))await page.screenshot({path:resolve(out,locale+'-'+basis+'-bottom.png'),fullPage:true});
      await page.reload();await page.waitForFunction(()=>window.fixtureReady);assert.equal(await radio.isChecked(),false);assert.ok(await fixed.isDisabled());
      await page.goto(url+'&mode=EARNED');await page.waitForFunction(()=>window.fixtureReady);
      assert.equal(await page.locator('[data-action^="growth-third-"]').count(),0);
      const firstAward=await page.locator('#growth-result').innerText(),thirdAward=await page.locator('#growth-third-result').innerText();
      assert.ok(firstAward);assert.ok(thirdAward);
      await page.reload();await page.waitForFunction(()=>window.fixtureReady);
      assert.equal(await page.locator('#growth-result').innerText(),firstAward);assert.equal(await page.locator('#growth-third-result').innerText(),thirdAward);
      assert.equal(await page.locator('[data-action^="growth-third-"]').count(),0);assert.deepEqual(await page.evaluate(()=>window.sent),[]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      if(['FIGHTER','SORCERER','WARLOCK'].includes(basis)){await page.locator('#growth-third').evaluate(node=>{const sheet=document.querySelector('#campaign-sheet');sheet.scrollTop+=node.getBoundingClientRect().top-sheet.getBoundingClientRect().top;});await page.screenshot({path:resolve(out,locale+'-'+basis+'-earned.png'),fullPage:true});}
      results.push({locale,width,height,basis,touchHeight:touch,radioNearTitle:radioVisible,reversibleSelection:true,footerClearance:bottom,lastTableRowVisible:tableVisible,earnedReplay:true,choose:chosen.text,earned:await page.locator('#growth-third').innerText()});
    }
    assert.deepEqual(errors,[]);await context.close();
  }
  await writeFile(resolve(out,'proof.json'),JSON.stringify({boundary:'Renderer fixture only; no real JVM, GM or human acceptance',results},null,2));
  process.stdout.write(JSON.stringify({cases:results.length,browser:'WebKit',output:out})+'\n');
} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
