// Node 24. Inputs are the synthetic proof and matching recorded views from campaign-frenzy.py.
// A real WebKit page receives read-only replies through Playwright interception. No LAN server,
// live GM, credentials, physical device or player observations are involved in this test.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename,extname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

assert.ok([4,5].includes(process.argv.length),'Usage: node verification/verify-frenzy-browser.mjs FRENZY_PROOF_DIR NEW_OUTPUT [UNPACKED_LAN_DIR]');
const [input,output,packed]=process.argv.slice(2).map(p=>resolve(p));
const read=async file=>JSON.parse(await readFile(join(input,file),'utf8'));
const proof=await read('proof.json');
assert.equal(proof.status,'PASS');
assert.equal(proof.provider,'SCRIPTED');
const lang=proof.locale;
assert.ok(['RU','EN'].includes(lang));
const ru=lang==='RU',die=ru?'к6':'d6';
const history=(await read('campaign/views.json')).map(x=>x.response).filter(r=>r.status===200);
const find=predicate=>{
  const reply=history.find(r=>predicate(r.view));
  assert.ok(reply,'Missing campaign projection');
  assert.equal(reply.gameId,proof.ordinaryNextTurn.command.gameId);
  return reply;
};
const offered=v=>v.phase==='PLAY'&&v.seat==='p1'&&v.battle?.legal?.some(x=>x.startsWith('RECKLESS_'));
const hit=find(v=>v.battle?.frenzyDice);
const cases={
  before:find(v=>offered(v)&&!v.rage?.active),
  ready:find(v=>offered(v)&&v.rage?.active),
  hit,
  curtain:find(v=>v.phase==='HANDOFF'&&v.revision>hit.view.revision),
  ordinary:find(v=>v.revision===proof.ordinaryNextTurn.command.expected+1&&v.phase==='PLAY')
};
assert.deepEqual(Object.keys(cases.curtain.view).sort(),['phase','revision','seat']);
assert.equal(cases.ordinary.view.battle.frenzyDice,undefined);
const origin='http://127.0.0.1:18772';
const client=packed?join(packed,'browser'):fileURLToPath(new URL('../mobile-shell/src/browser/',import.meta.url));
const lan=packed??fileURLToPath(new URL('../../ops/pilot-2.0/lan/',import.meta.url));
const types={'.png':'image/png','.jpg':'image/jpeg','.webmanifest':'application/manifest+json',
  '.css':'text/css','.woff2':'font/woff2','.mjs':'text/javascript','.html':'text/html'};

// A silent PCM fixture keeps real Web Audio playing until the next seat takes over.
// This tests cancellation, not speech quality or the availability of a synthesis service.
function silentWave() {
  const rate=16000,size=rate*2*15,wave=Buffer.alloc(44+size);
  wave.write('RIFF');wave.writeUInt32LE(size+36,4);wave.write('WAVEfmt ',8);
  wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);
  wave.writeUInt32LE(rate,24);wave.writeUInt32LE(rate*2,28);wave.writeUInt16LE(2,32);
  wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(size,40);
  return wave;
}

async function render(page,name,reply,width,height) {
  const errors=[],writes=[];
  const voiceViews=[];
  let current=reply;
  page.setDefaultTimeout(9000);
  page.on('pageerror',error=>errors.push(error.name));
  await page.addInitScript(locale=>localStorage.setItem('p2locale',locale),lang);
  if(name==='hit')await page.addInitScript(()=>{
    window.audioEvents=[];
    for(const key of ['start','stop']) {
      const native=AudioBufferSourceNode.prototype[key];
      AudioBufferSourceNode.prototype[key]=function(...args) {
        const result=native.apply(this,args);
        window.audioEvents.push(key);
        return result;
      };
    }
  });
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==origin)return route.abort();
    if(path==='/api/campaign') {
      if(Object.keys(req.postDataJSON()).length){writes.push('unexpected command');return route.abort();}
      return route.fulfill({json:current});
    }
    if(path==='/api/voice/tts') {
      voiceViews.push(req.headers()['x-table-view']);
      return route.fulfill({body:silentWave(),contentType:'audio/wav',headers:{'X-Voice-Parts':'1'}});
    }
    if(!/^\/(?:campaign|launch\.css|campaign\.webmanifest|(?:client|art)\/[a-z0-9.-]+)$/.test(path))return route.fulfill({status:404});
    const file=path==='/campaign'?join(client,'campaign.html'):path.startsWith('/client/')?join(client,basename(path)):join(lan,path);
    try {
      const body=path==='/campaign'&&name==='hit'
        ?(await readFile(file,'utf8')).replace('<body data-mode=','<body data-voice="local" data-mode=')
        :await readFile(file);
      return await route.fulfill({body,contentType:types[extname(file)]});
    } catch(error) {
      errors.push(error.code??error.name);
      return route.abort();
    }
  });
  await page.goto(origin+'/campaign');
  const offer=name==='before'||name==='ready';
  const locator=page.locator(offer?'#reckless-help':name==='curtain'?'.handoff-seat':'.battle-facts').first();
  await locator.waitFor({state:'visible'});
  await page.evaluate(()=>document.fonts.ready);
  await locator.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const report={name,width,height,revision:reply.view.revision,errors,writes};
  if(offer) {
    const label=page.locator('.reckless-choice label.check'),box=page.locator('#reckless-choice');
    assert.equal(await box.isChecked(),false);
    assert.ok((await page.locator('#frenzy-help').innerText()).includes('2'+die));
    const bounds=await label.boundingBox();
    assert.ok(bounds.height>=44&&bounds.width>=44);
    report.labelHeight=bounds.height;
    const status=page.locator('#reckless-choice-status'),initial=await status.innerText();
    // Hit the text, away from the small native checkbox. This must never submit a command.
    const title=label.locator('span').first();
    await title.tap();
    assert.equal(await box.isChecked(),true);
    assert.notEqual(await status.innerText(),initial);
    await title.tap();
    assert.equal(await box.isChecked(),false);
    assert.equal(await status.innerText(),initial);
    report.textTaps=2;
    await page.locator('.reckless-choice').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    report.fullyVisible=await page.evaluate(()=>['#reckless-choice','#reckless-help','#frenzy-help','#reckless-choice-status'].map(selector=>{
      const element=document.querySelector(selector),rect=element.getBoundingClientRect();
      const visible=[rect.top+2,rect.bottom-2].every(y=>element.contains(document.elementFromPoint(rect.left+rect.width/2,y)));
      return {selector,visible};
    }));
  } else if(name==='curtain') {
    assert.equal(await page.locator('.battle-facts,#reckless-choice,#frenzy-help').count(),0);
    assert.doesNotMatch(await page.locator('#campaign-sheet').innerText(),/[24][кd]6/);
  } else {
    const matches=(await locator.innerText()).match(/[24][кd]6/g)??[];
    assert.deepEqual(matches,name==='hit'?[reply.view.battle.frenzyDice+die]:[]);
  }
  Object.assign(report,await page.evaluate(()=>{
    const sheet=document.querySelector('#campaign-sheet');
    return {pageWidth:document.documentElement.scrollWidth,sheetWidth:sheet.clientWidth,contentWidth:sheet.scrollWidth};
  }));
  assert.ok(report.pageWidth<=width+1&&report.contentWidth<=report.sheetWidth+1,'Horizontal overflow');
  await page.screenshot({path:join(output,width+'-'+name+'.png')});
  if(name==='hit') {
    assert.deepEqual(voiceViews,[]);
    const play=page.locator('[data-voice-action="play"]');
    await play.tap();
    await page.waitForFunction(()=>window.audioEvents.includes('start'));
    current=cases.curtain;
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('.handoff-seat').first().waitFor({state:'visible'});
    assert.equal(await page.locator('.battle-facts,.voice-controls,#reckless-choice,#frenzy-help').count(),0);
    assert.doesNotMatch(await page.locator('#campaign-sheet').innerText(),/[24][кd]6/);
    report.audioEvents=await page.evaluate(()=>window.audioEvents);
    assert.deepEqual(report.audioEvents,['start','stop']);
    assert.deepEqual(voiceViews,[[reply.gameId,reply.view.revision,reply.view.seat].join('/')]);
    report.handoffRevision=current.view.revision;
  }
  if(offer)assert.ok(report.fullyVisible.every(r=>r.visible),JSON.stringify(report.fullyVisible));
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  return report;
}

assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE to the local playwright-core installation');
const {webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
await mkdir(output,{mode:0o700});
const browser=await webkit.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,headless:true});
const results=[];
try {
  for(const [width,height] of [[320,640],[390,844],[412,915]])for(const [name,reply] of Object.entries(cases)) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,locale:ru?'ru-RU':'en-US',serviceWorkers:'block'});
    try {
      results.push(await render(page,name,reply,width,height));
    } catch(error) {
      console.error('WebKit check failed',width,name,error.name);
      await page.screenshot({path:join(output,'failure.png')}).catch(()=>console.error('Failure screenshot unavailable'));
      throw error;
    } finally { await page.close(); }
  }
} finally {
  await browser.close();
  await writeFile(join(output,'results.json'),JSON.stringify({engine:browser.version(),scope:'RECORDED_JVM_VIEWS',assets:packed?'PACKED':'SOURCE',lang,results},null,2),
    {flag:'wx',mode:0o600});
}
console.log('WebKit',browser.version(),lang,'PASS',results.length,'screens',results.reduce((n,r)=>n+(r.textTaps??0),0),'label taps');
