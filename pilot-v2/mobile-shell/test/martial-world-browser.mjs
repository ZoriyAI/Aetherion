// ADR0130 renderer-only WebKit check. This does not claim JVM/gameplay acceptance.
// Usage: PLAYWRIGHT_MODULE=/abs/playwright-core node test/martial-world-browser.mjs NEW_OUTPUT_DIR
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
  for(const key of ['MARTIAL_ARTS','FLURRY_OF_BLOWS','weapon:longsword','OLD_WORLD']){
   const old=key==='OLD_WORLD',url='http://127.0.0.1:'+server.address().port+'/test/fixtures/martial-world-browser.html?locale='+locale+'&key='+encodeURIComponent(key)+(old?'&old=1':'');
   await page.goto(url);await page.waitForFunction(()=>window.fixtureReady);
   if(old){assert.equal(await page.locator('.action-description').count(),0);assert.equal(await page.evaluate(()=>window.fixtureSpeech()),'');}
   else{
    const name=await page.locator('.action-description h3').innerText(),appearance=await page.locator('.action-description p').innerText();
    const speech=await page.evaluate(()=>window.fixtureSpeech());assert.ok(speech.startsWith(name+'. '+appearance));assert.ok(speech.endsWith(locale==='RU'?' Урон — 7.':' Damage — 7.'));
    await page.locator('.action-description').scrollIntoViewIfNeeded();
    await page.screenshot({path:resolve(out,locale+'-'+key.replace(':','-')+'.png'),fullPage:true});
    await page.evaluate(()=>{window.ctx.state.bookNames=true;window.ctx.draw();});
    assert.equal(await page.locator('.action-description h3').innerText(),words[locale][key]);
    await page.evaluate(()=>{window.ctx.state.locale=window.ctx.state.locale==='RU'?'EN':'RU';window.ctx.draw();});
    assert.equal(await page.locator('.action-description').count(),0);assert.equal(await page.evaluate(()=>window.fixtureSpeech()),'');
   }
   assert.deepEqual(await page.evaluate(()=>window.sent),[]);
   await page.evaluate(()=>{window.ctx.client.view={phase:'HANDOFF',revision:99,seat:'p1'};window.ctx.draw();});
   assert.equal(await page.locator('.action-description').count(),0);assert.equal(await page.evaluate(()=>window.fixtureSpeech()),'');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(key==='MARTIAL_ARTS')await page.screenshot({path:resolve(out,locale+'-handoff.png'),fullPage:true});
   results.push({locale,width,height,key,oldWorld:old,worldAndCanonical:!old,voiceChecked:true,localeIsolated:true,handoff:true,noCommands:true});
  }
  assert.deepEqual(errors,[]);await context.close();
 }
 await writeFile(resolve(out,'proof.json'),JSON.stringify({boundary:'Renderer and speech-string fixture only; no real JVM, TTS synthesis or human acceptance',results},null,2));
 process.stdout.write(JSON.stringify({cases:results.length,browser:'WebKit',output:out})+'\n');
} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
