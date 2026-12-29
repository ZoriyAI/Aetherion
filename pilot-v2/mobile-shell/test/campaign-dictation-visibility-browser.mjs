// Retained isolated WebKit regression. No live campaign, microphone or network service.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url);
const {webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const root=process.env.CAMPAIGN_BROWSER_ROOT
  ?pathToFileURL(resolve(process.env.CAMPAIGN_BROWSER_ROOT)+'/')
  :new URL('../src/browser/',import.meta.url);
const browser=await webkit.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
try {
  for(const width of [390,412]) {
    const context=await browser.newContext({viewport:{width,height:772},isMobile:true,hasTouch:true});
    const page=await context.newPage();const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('http://pilot.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/') return route.fulfill({contentType:'text/html',body:`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/campaign.css"><style>
      *{box-sizing:border-box}body{margin:0}#campaign-sheet{position:absolute;top:72px;left:12px;right:12px;height:520px;overflow:auto;padding:12px;background:#ead9b6;scroll-behavior:auto}
      label,textarea{display:block;width:100%}textarea{height:130px;font:18px/1.5 sans-serif}button{font:16px sans-serif}#campaign-actions{position:fixed;top:604px;left:0;right:0;height:100px;background:#b99a72} .history{height:520px}
      </style><body class="campaign" data-voice="local"><section id="campaign-sheet"><div class="history">Предыдущая история</div><form><label>Слова героя<textarea name="words" maxlength="5000">Исходный текст.</textarea></label><p>Проверьте слова перед отправкой.</p></form></section><footer id="campaign-actions"><button id="stable-focus" type="button">Продолжить</button></footer><script type="module">
      import {tableVoice} from '/campaign-voice.mjs';
      const input=document.querySelector('textarea');
      window.seed=input.value;window.inputs=0;window.editorFocusCalls=0;window.selectionCalls=0;
      const focus=input.focus.bind(input),select=input.setSelectionRange.bind(input);
      input.focus=(...args)=>{window.editorFocusCalls++;return focus(...args)};input.setSelectionRange=(...args)=>{window.selectionCalls++;return select(...args)};
      input.addEventListener('input',()=>{window.inputs++;});
      class Recorder{start(){this.state='recording'}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['clip'])});this.onstop()}}
      const host={MediaRecorder:Recorder,Blob,isSecureContext:true,navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[]})}},addEventListener:window.addEventListener.bind(window),setTimeout:window.setTimeout.bind(window),clearTimeout:window.clearTimeout.bind(window),localStorage,fetch:()=>new Promise(done=>{window.finishSTT=()=>done(Response.json({text:'Длинная распознанная речь героя. '.repeat(32)}))})};
      window.voice=tableVoice(document,host,{loaded:true,busy:false,gameId:'fixture',view:{phase:'PLAY',seat:'p1',revision:1}},{locale:'RU'});window.voice.mount();window.ready=true;
      </script>`});
      return route.fulfill({body:await readFile(new URL(path.slice(1),root)),contentType:path.endsWith('.css')?'text/css':'text/javascript'});
    });
    await page.goto('http://pilot.test/');await page.waitForFunction(()=>window.ready);
    // Position the existing record control at the visible bottom, as after reading a long turn.
    await page.evaluate(()=>{const sheet=document.querySelector('#campaign-sheet'),record=sheet.querySelector('[data-voice-action=record]');sheet.scrollTop=record.offsetTop+record.offsetHeight-sheet.clientHeight+24;});
    const clickCenter=async selector=>{
      const rect=await page.evaluate(selector=>{const el=document.querySelector(selector),r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}},selector);
      await page.mouse.click(rect.x,rect.y);
    };
    await clickCenter('[data-voice-action=record]');
    await page.waitForFunction(()=>document.querySelector('[data-voice-action=record]').textContent.includes('Закончить'));
    await clickCenter('[data-voice-action=record]');await page.waitForFunction(()=>window.finishSTT);
    // Disabled record controls may lose focus during decode in WebKit. Use a stable external control.
    await page.evaluate(()=>document.querySelector('#stable-focus').focus({preventScroll:true}));
    const before=await page.evaluate(()=>({x:scrollX,y:scrollY,active:document.activeElement.id}));
    await page.evaluate(()=>window.finishSTT());
    await page.waitForFunction(()=>!document.querySelector('[data-voice-action=undo]').hidden);
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const proof=await page.evaluate(()=>{
      const sheet=document.querySelector('#campaign-sheet'),clip=sheet.getBoundingClientRect();
      return {page:{x:scrollX,y:scrollY},active:document.activeElement.id,controls:['undo','retake'].map(action=>{const el=sheet.querySelector('[data-voice-action='+action+']'),r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {action,hidden:el.hidden,top:r.top,bottom:r.bottom,clipTop:clip.top,clipBottom:clip.bottom,centerHit:document.elementFromPoint(x,y)===el,inside:r.top>=clip.top&&r.bottom<=clip.bottom&&r.left>=clip.left&&r.right<=clip.right}})};
    });
    assert.deepEqual(proof.page,{x:before.x,y:before.y},'dictation must not move the page');
    assert.equal(proof.active,before.active,'dictation must not steal focus');
    assert.deepEqual(await page.evaluate(()=>[window.editorFocusCalls,window.selectionCalls]),[0,0],'recognition must not focus the editor or select a word');
    for(const button of proof.controls){assert.equal(button.hidden,false);assert.ok(button.inside,`${width}: ${button.action} clipped: ${JSON.stringify(button)}`);assert.ok(button.centerHit,`${width}: ${button.action} center is not hittable`)}
    // Real coordinate click: Playwright cannot auto-scroll a hidden undo into view.
    await clickCenter('[data-voice-action=undo]');
    assert.equal(await page.locator('textarea').inputValue(),'Исходный текст.');
    assert.equal(await page.evaluate(()=>window.inputs),2);
    assert.deepEqual(errors,[]);console.log(JSON.stringify({width,status:'PASS',proof}));
    await context.close();
  }
} finally {await browser.close()}
