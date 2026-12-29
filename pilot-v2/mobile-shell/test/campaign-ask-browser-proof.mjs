// Real browser client with synthetic campaign and microphone; no home games or live models.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
import {voiceWords} from '../src/browser/campaign-voice-words.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const browserRoot=new URL('../src/browser/',import.meta.url);
const artRoot=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const gameId='c'.repeat(32);
const line={seat:'p1',kind:'FREE',thread:null,words:'I take the parcel across the river.'};
const company={starter:'p1',premise:'Synthetic river town',heroes:[
  {seat:'p1',character:'Ash',basis:'FIGHTER'},{seat:'p2',character:'Briar',basis:'BARD'}]};
const world={place:'River',person:'Ferrier',need:'Storm',opening:'Quay',central:'Help',side:'Explore'};
const base=revision=>({phase:'PLAY',revision,seat:'p1',company,world,recent:[],decisions:{}});
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
const cases=[];
try {
  for(const locale of ['RU','EN']) {
    const text=words[locale],voice=voiceWords[locale],width=locale==='RU'?390:412;
    const question=locale==='RU'?'Какую переправу вы выбрали?':'Which crossing do you use?';
    const answer=locale==='RU'?'На пароме.':'The ferry.';
    const transcript=locale==='RU'?'По каменному мосту.':'The stone bridge.';
    const ask=revision=>({...base(revision),pending:line,answer:{kind:'ASK',reply:question,development:''}});
    let current=ask(4),lostCancel=false;
    const sent=[],audio=[],errors=[];
    const context=await browser.newContext({viewport:{width,height:locale==='RU'?844:915},isMobile:true,hasTouch:true});
    const page=await context.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(locale=>localStorage.setItem('p2locale',locale),locale);
    await page.route('https://pilot.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON(); sent.push(body);
        if(body.verb==='CONTINUE') current={...current,revision:current.revision+1};
        else if(body.verb==='SPEAK') {
          assert.equal(body.input.line.kind,'FREE');
          assert.ok([answer,transcript].includes(body.input.line.words));
          current=ask(current.revision+1);
        } else if(body.verb==='CANCEL') {
          if(!lostCancel) {
            current=base(current.revision+1);
            lostCancel=true; return route.abort('failed');
          }
        } else if(body.verb==='PASS') current={phase:'HANDOFF',revision:current.revision+1,seat:'p2'};
        else assert.equal(body.verb,undefined);
        return route.fulfill({json:{status:200,view:current,gameId}});
      }
      if(path==='/api/voice/stt') {
        audio.push({path,headers:route.request().headers()});
        return route.fulfill({json:{text:transcript}});
      }
      if(path.startsWith('/api/voice/')) throw Error('Private ASK must never request narration audio');
      if(path==='/favicon.ico') return route.fulfill({status:204});
      const resource=path==='/'?new URL('campaign.html',browserRoot)
        :path.startsWith('/client/')?new URL(path.slice(8),browserRoot):new URL(path.slice(1),artRoot);
      let body=await readFile(resource);
      if(path==='/') body=Buffer.from(body.toString().replace('<body ','<body data-voice="local" '));
      const type=/\.m?js$/.test(path)?'text/javascript':path.endsWith('.css')?'text/css':path==='/'?'text/html':'application/octet-stream';
      return route.fulfill({body,contentType:type});
    });
    const field=()=>page.locator('textarea[name=words]');
    const action=key=>page.locator('#campaign-actions').getByRole('button',{name:text[key],exact:true});
    const settled=()=>page.waitForFunction(()=>document.getElementById('stage').getAttribute('aria-busy')==='false');
    await page.goto('https://pilot.test/'); await field().waitFor();
    assert.ok((await page.locator('#campaign-sheet').innerText()).includes(question));
    await field().fill(answer); await action('CONTINUE').click(); await settled();
    assert.equal(await field().inputValue(),answer); assert.equal(sent.length,2);
    await page.reload(); await field().waitFor();
    assert.equal(await field().inputValue(),'');
    assert.ok((await page.locator('#campaign-sheet').innerText()).includes(question));
    await field().fill(answer); await page.getByRole('button',{name:text.review,exact:true}).click();
    assert.equal(sent.filter(body=>body.verb==='SPEAK').length,0);
    await action('confirm').click(); await settled();
    assert.equal(await field().inputValue(),'');
    assert.equal(sent.filter(body=>body.verb==='SPEAK').length,1);
    assert.equal(await page.locator('[data-voice-action=play]').count(),0);
    const record=page.locator('[data-voice-action=record]');
    await record.click(); await page.getByRole('button',{name:voice.micEnd,exact:true}).waitFor();
    await page.waitForTimeout(220); await record.click();
    await page.waitForFunction(expected=>document.querySelector('textarea[name=words]').value===expected,transcript);
    assert.equal(audio.length,1); assert.equal(sent.filter(body=>body.verb==='SPEAK').length,1,'STT only edits a draft');
    assert.equal(audio[0].headers['x-table-view'],gameId+'/'+current.revision+'/p1');
    await page.getByRole('button',{name:text.review,exact:true}).click(); await action('confirm').click(); await settled();
    assert.equal(sent.filter(body=>body.verb==='SPEAK').length,2);
    await field().fill('private cancelled reply'); await action('cancel').click(); await action('retry').waitFor();
    await action('retry').click(); await settled();
    assert.equal(await field().inputValue(),'');
    const cancels=sent.filter(body=>body.verb==='CANCEL'); assert.equal(cancels.length,2); assert.deepEqual(cancels[0],cancels[1]);
    await page.locator('select[name=next]').selectOption('p2'); await page.getByRole('button',{name:text.pass,exact:true}).click();
    await action('reveal').waitFor(); await page.reload(); await action('reveal').waitFor();
    const visible=await page.locator('#campaign-sheet').innerText();
    for(const privateText of [question,line.words,answer,transcript,'private cancelled reply']) assert.ok(!visible.includes(privateText));
    assert.equal(await page.locator('textarea,[data-voice-action]').count(),0);
    const storage=await page.evaluate(()=>JSON.stringify({...sessionStorage}));
    for(const privateText of [question,answer,transcript,'private cancelled reply']) assert.ok(!storage.includes(privateText));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);
    cases.push({locale,width,text:true,microphoneDraft:true,continueReload:true,exactCancelRetry:true,handoffPrivacy:true,errors});
    await context.close();
  }
  console.log(JSON.stringify({status:'PASS',boundary:'Synthetic browser evidence; no live server/model or physical phone acceptance',cases},null,2));
} finally { await browser.close(); }
