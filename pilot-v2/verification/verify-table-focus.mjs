// Node 24. Read-only replay of retained campaign projections in actual WebKit.
// No live model, LAN service, physical phone, microphone or acoustic proof is claimed.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename,extname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

assert.ok([4,5].includes(process.argv.length),'Usage: node verification/verify-table-focus.mjs RECORDED_DUO_RUN NEW_OUTPUT [UNPACKED_LAN_DIR]');
const [input,output,packed]=process.argv.slice(2).map(p=>resolve(p));
const read=async name=>JSON.parse(await readFile(join(input,name),'utf8'));
assert.equal((await read('proof.json')).status,'PASS');
const projections=await Promise.all([4,5,8,9,6,11].map(n=>read('projection-'+n+'.json')));
const [opening,speak,newHero,cleric,curtain,clericCurtain]=projections;
assert.equal(speak.view.company.heroes.find(h=>h.seat===speak.view.seat).basis,'BARBARIAN');
assert.equal(speak.view.answer.kind,'SCENE');
assert.ok(newHero.view.sheet && newHero.view.recent.length && !newHero.view.answer);
for(const reply of projections)assert.equal(reply.gameId,speak.gameId);
for(const reply of [curtain,clericCurtain])assert.deepEqual(Object.keys(reply.view).sort(),['phase','revision','seat']);
const cases=[['barbarian-speak',speak,curtain],['barbarian-opening',opening,curtain],
  ['new-hero-opening',newHero,clericCurtain],['cleric-speak',cleric,clericCurtain]];
const origin='http://127.0.0.1:18773';
const client=packed?join(packed,'browser'):fileURLToPath(new URL('../mobile-shell/src/browser/',import.meta.url));
const lan=packed??fileURLToPath(new URL('../../ops/pilot-2.0/lan/',import.meta.url));
const types={'.png':'image/png','.jpg':'image/jpeg','.webmanifest':'application/manifest+json',
  '.css':'text/css','.woff2':'font/woff2','.mjs':'text/javascript','.html':'text/html'};
const failures=[],results=[];
const sourceHashes=Object.fromEntries(await Promise.all(['campaign-view.mjs','campaign-rage.mjs','campaign-voice.mjs','campaign-table.css']
  .map(async name=>[name,createHash('sha256').update(await readFile(join(client,name))).digest('hex')])));
function check(report,name,ok,details) {
  report.checks.push({name,pass:Boolean(ok),...(details===undefined?{}:{details})});
  if(!ok)failures.push({width:report.width,scenario:report.name,check:name});
}
function silentWave() {
  const rate=16000,size=rate*2*15,wave=Buffer.alloc(44+size);
  wave.write('RIFF');wave.writeUInt32LE(size+36,4);wave.write('WAVEfmt ',8);
  wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);
  wave.writeUInt32LE(rate,24);wave.writeUInt32LE(rate*2,28);wave.writeUInt16LE(2,32);
  wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(size,40);return wave;
}

// Inspect actual text-node glyphs rather than the empty centre of a wrapping paragraph.
async function textPixels(page,text,scroll=false) {
  return page.evaluate(({text,scroll})=>{
    const sheet=document.querySelector('#campaign-sheet');
    const displayed=el=>{
      for(let at=el;at;at=at.parentElement) {
        if(at.hidden || getComputedStyle(at).display==='none' || getComputedStyle(at).visibility==='hidden')return false;
        if(at.tagName==='DETAILS' && !at.open && !at.querySelector(':scope > summary')?.contains(el))return false;
      }return true;
    };
    const matches=[...sheet.querySelectorAll('p,blockquote')].filter(el=>el.textContent.trim()===text.trim() && displayed(el));
    if(!matches.length)return {count:0,lines:[],initialVisible:false};
    const el=matches[0];
    if(scroll)el.scrollIntoView({block:'start',behavior:'instant'});
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),nodes=[];
    for(let node=walker.nextNode();node;node=walker.nextNode())nodes.push(node);
    const glyphs=[];
    for(const node of nodes)for(let i=0;i<node.textContent.length;i++) {
      if(!node.textContent[i].trim())continue;
      const range=document.createRange();range.setStart(node,i);range.setEnd(node,i+1);
      for(const rect of range.getClientRects())if(rect.width>0 && rect.height>0)glyphs.push({node,offset:i,rect});
    }
    const lines=[];
    for(const glyph of glyphs)if(!lines.some(line=>Math.abs(line.y-glyph.rect.y)<2))lines.push({y:glyph.rect.y,glyph});
    const viewport=sheet.getBoundingClientRect();
    const sample=glyph=>{
      if(scroll) {
        const current=document.createRange();current.setStart(glyph.node,glyph.offset);current.setEnd(glyph.node,glyph.offset+1);
        const before=current.getBoundingClientRect();
        sheet.scrollTop+=before.y+before.height/2-(viewport.top+viewport.height/2);
        glyph={...glyph,rect:current.getBoundingClientRect()};
      }
      const {rect}=glyph;
      const x=rect.x+rect.width/2,y=rect.y+rect.height/2,hit=document.elementFromPoint(x,y);
      return {x,y,painted:x>=0 && x<innerWidth && y>=Math.max(0,viewport.top) && y<Math.min(innerHeight,viewport.bottom) && Boolean(hit && el.contains(hit))};
    };
    const rect=el.getBoundingClientRect(),first=lines[0]&&sample(lines[0].glyph);
    return {count:matches.length,initialVisible:Boolean(first?.painted),top:rect.top,bottom:rect.bottom,
      sheetTop:viewport.top,sheetBottom:viewport.bottom,scrollTop:sheet.scrollTop,
      lines:lines.map(line=>sample(line.glyph)),
      beforeSheet:[...sheet.querySelectorAll('summary')].filter(x=>/Лист героя|Character sheet/.test(x.textContent))
        .every(x=>Boolean(el.compareDocumentPosition(x)&Node.DOCUMENT_POSITION_FOLLOWING))};
  },{text,scroll});
}
async function controls(page,report) {
  const wanted=['[data-voice-action="play"]','select[name="voice-variant"]','textarea[name="words"]','#campaign-actions button'];
  for(const selector of wanted) {
    const el=page.locator(selector).first(),count=await el.count();
    if(!count){check(report,'control '+selector,false);continue;}
    await el.scrollIntoViewIfNeeded();
    const geometry=await el.evaluate(el=>{
      const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return {width:r.width,height:r.height,hit:Boolean(hit && el.contains(hit)),disabled:el.disabled};
    });
    check(report,'control '+selector,geometry.hit && !geometry.disabled,geometry);
  }
  const voice=page.locator('select[name="voice-variant"]');
  if(await voice.count()) {
    await voice.selectOption('second');
    check(report,'voice choice retained',await page.evaluate(()=>localStorage.getItem('p2voice-RU'))==='second');
    check(report,'two voice choices',(await voice.locator('option').count())===2);
    const choice=await voice.evaluate(el=>{
      const style=getComputedStyle(el),canvas=document.createElement('canvas'),context=canvas.getContext('2d');
      context.font=style.font;
      const label=el.closest('label'),rect=label.getBoundingClientRect();
      return {labelHeight:rect.height,selectedTextWidth:context.measureText(el.selectedOptions[0].textContent).width,
        availableWidth:el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)};
    });
    check(report,'voice choice fits closed control',choice.selectedTextWidth<=choice.availableWidth && choice.labelHeight>=44,choice);
  }
}
async function render(page,name,reply,handoff,width,height) {
  const report={name,width,height,revision:reply.view.revision,checks:[],errors:[],requests:[],voiceRequests:[]};
  let current=reply;
  page.setDefaultTimeout(9000);
  page.on('pageerror',error=>report.errors.push(error.name));
  await page.addInitScript(()=>{
    localStorage.setItem('p2locale','RU');window.audioEvents=[];
    for(const key of ['start','stop']) {
      const native=AudioBufferSourceNode.prototype[key];
      AudioBufferSourceNode.prototype[key]=function(...args){const result=native.apply(this,args);window.audioEvents.push(key);return result;};
    }
  });
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==origin){report.errors.push('blocked-external-request');return route.abort();}
    if(path==='/api/campaign') {
      const command=req.postDataJSON();
      if(Object.keys(command).length) {
        report.requests.push({verb:command.verb});
        if(command.verb!=='PASS' || command.expected!==reply.view.revision || command.seat!==reply.view.seat
          || command.input?.next!==handoff.view.seat)return route.abort();
        current=handoff;
      }
      return route.fulfill({json:current});
    }
    if(path==='/api/voice/tts') {
      report.voiceRequests.push({view:req.headers()['x-table-view'],variant:req.headers()['x-voice-variant']});
      return route.fulfill({body:silentWave(),contentType:'audio/wav',headers:{'X-Voice-Parts':'1'}});
    }
    if(!/^\/(?:campaign|launch\.css|campaign\.webmanifest|(?:client|art)\/[a-z0-9.-]+)$/.test(path))return route.fulfill({status:404});
    const file=path==='/campaign'?join(client,'campaign.html'):path.startsWith('/client/')?join(client,basename(path)):join(lan,path);
    try {
      const body=path==='/campaign'?(await readFile(file,'utf8')).replace('<body data-mode=','<body data-voice="local" data-mode='):await readFile(file);
      return await route.fulfill({body,contentType:types[extname(file)]});
    }catch(error){report.errors.push(error.code??error.name);return route.abort();}
  });
  await page.goto(origin+'/campaign');
  await page.locator('#campaign-sheet h2').first().waitFor({state:'visible'});
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(output,width+'-'+name+'-initial.png')});
  // An arriving observer gets the newest public SCENE already present in their own
  // projection. Showing the first opening after somebody changed the scene would be stale.
  const currentScene=reply.view.answer??reply.view.recent?.findLast(event=>event.gm?.kind==='SCENE')?.gm;
  const paragraphs=currentScene?[...new Set([currentScene.reply,currentScene.development].filter(Boolean))]:[reply.view.world.opening];
  report.textSource=reply.view.answer?'OWN_ANSWER':currentScene?'OBSERVER_RECENT_SCENE':'WORLD_OPENING';
  report.initialText=[];
  for(const [index,text] of paragraphs.entries()) {
    const pixels=await textPixels(page,text);report.initialText.push(pixels);
    check(report,'unique current paragraph '+index,pixels.count===1,{count:pixels.count});
    if(index===0)check(report,'GM text initially painted above sheet',pixels.initialVisible && pixels.beforeSheet,pixels);
    // Every line must remain reachable on the one parchment; long copy need not fit a single viewport.
    const read=await textPixels(page,text,true);
    check(report,'every GM text line reachable '+index,read.lines.length>0 && read.lines.every(line=>line.painted),read);
  }
  await controls(page,report);
  await page.screenshot({path:join(output,width+'-'+name+'-voice-choice.png')});
  if(reply.view.rage) {
    const passive=page.locator('#rage-facts details summary').first();
    if(await passive.count()) {
      await passive.tap();
      const long=await page.locator('#rage-facts details p').allTextContents();
      check(report,'long passive explanation available',long.join(' ').length>300);
      report.passive=[];
      for(const text of long) {
        const pixels=await textPixels(page,text,true);report.passive.push(pixels);
        check(report,'every passive text line reachable',pixels.lines.length>0 && pixels.lines.every(line=>line.painted));
      }
      await page.screenshot({path:join(output,width+'-'+name+'-passive.png')});
    }else check(report,'passive disclosure available',false);
  }
  report.overflow=await page.evaluate(()=>{
    const sheet=document.querySelector('#campaign-sheet');return {page:document.documentElement.scrollWidth,sheet:sheet.clientWidth,content:sheet.scrollWidth};
  });
  check(report,'no horizontal overflow',report.overflow.page<=width+1 && report.overflow.content<=report.overflow.sheet+1,report.overflow);
  const play=page.locator('[data-voice-action="play"]');
  if(await play.count()) {
    await play.tap();await page.waitForFunction(()=>window.audioEvents.includes('start'));
    check(report,'speaker uses selected voice',report.voiceRequests.at(-1)?.variant==='second');
  }
  // Use the real transfer form when the retained views are an adjacent PASS pair.
  // Opening views also cover the normal refresh-on-tab-return path in the same document.
  const documentToken=await page.evaluate(()=>window.focusDocumentToken=crypto.randomUUID());
  if(reply.view.revision+1===handoff.view.revision) {
    report.handoffTransition='VISIBLE_PASS';
    const next=page.locator('select[name="next"]');await next.selectOption(handoff.view.seat);
    await page.locator('form:has(select[name="next"]) button[type="submit"]').tap();
  }else {
    report.handoffTransition='TAB_RETURN_REFRESH';current=handoff;
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  }
  await page.locator('.handoff-seat').first().waitFor({state:'visible'});
  const handoffText=await page.locator('#campaign-sheet').innerText();
  check(report,'handoff removes GM text',paragraphs.every(text=>!handoffText.includes(text)));
  check(report,'handoff removes sheet voice forms and passives',await page.locator('#rage-facts,.voice-controls,textarea[name="words"],select[name="voice-variant"],#campaign-sheet details').count()===0);
  check(report,'handoff preserves one document',await page.locator('#app').count()===1);
  check(report,'handoff did not navigate',await page.evaluate(()=>window.focusDocumentToken)===documentToken);
  report.audioEvents=await page.evaluate(()=>window.audioEvents);
  check(report,'handoff stops audio',!report.audioEvents.includes('start') || report.audioEvents.at(-1)==='stop',report.audioEvents);
  check(report,'only isolated PASS command',report.handoffTransition==='VISIBLE_PASS'
    ?report.requests.length===1 && report.requests[0].verb==='PASS':report.requests.length===0,report.requests);
  check(report,'no runtime errors',report.errors.length===0,report.errors);
  await page.screenshot({path:join(output,width+'-'+name+'-handoff.png')});
  return report;
}

assert.ok(process.env.PLAYWRIGHT_MODULE,'Set PLAYWRIGHT_MODULE to the local playwright-core installation');
const {webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
await mkdir(output,{mode:0o700});
const browser=await webkit.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,headless:true});
try {
  for(const [width,height] of [[320,640],[390,844],[412,915]])for(const [name,reply,handoff] of cases) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,locale:'ru-RU',serviceWorkers:'block'});
    try { results.push(await render(page,name,reply,handoff,width,height)); }
    catch(error) {
      failures.push({width,scenario:name,error:error.name});
      await page.screenshot({path:join(output,width+'-'+name+'-failure.png')})
        .catch(()=>failures.push({width,scenario:name,error:'ScreenshotUnavailable'}));
    }finally {await page.close();}
  }
}finally {
  await browser.close();
  await writeFile(join(output,'results.json'),JSON.stringify({status:failures.length?'FAIL':'PASS',engine:'WebKit',version:browser.version(),
    scope:'READ_ONLY_RECORDED_CAMPAIGN_PROJECTIONS',locale:'RU',speaker:true,assets:packed?'PACKED':'SOURCE',physicalPhone:false,
    observedAt:new Date().toISOString(),sourceInput:input,sourceHashes,results,failures},null,2),{flag:'wx',mode:0o600});
}
console.log('WebKit table focus',failures.length?'FAIL':'PASS',results.length,'scenarios',failures.length,'failed checks');
if(failures.length)process.exitCode=1;
