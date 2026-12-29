// Production browser renderers with an isolated synthetic Architect response.
// This proves client state and payloads, not live-model or human acceptance.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {rosterWords} from '../src/browser/campaign-roster-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const files=new URL('../src/browser/',import.meta.url),origin='http://idea.test';
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox','--no-proxy-server']});
const passed=[];
async function fixture(locale,seats){
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const page=await context.newPage(),calls=[],errors=[];
  page.setDefaultTimeout(8000);page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    assert.equal(url.origin,origin,'No request leaves the isolated browser fixture');
    if(url.pathname==='/api/architect/roles'){
      const body=request.postDataJSON();calls.push(body);
      assert.equal(request.headers()['x-preview'],'1');
      const result=body.inspire?{mode:'idea',premise:[body.premise,'An imagined valley '+calls.length+'.'].filter(Boolean).join(' ')}:
        {mode:'model',researchMode:body.original?'ORIGINAL':'VERIFIED',sourceStatus:'online',roles:[{basis:'BARD',title:'Valley singer',path:'Tales',hook:'Explores the valley.'}]};
      return route.fulfill({json:result});
    }
    if(url.pathname==='/'){
      let html=await readFile(new URL('campaign.html',files),'utf8');
      html=html.replace('<script type="module" src="/client/campaign.mjs"></script>',`<script type="module">
        import {creationForm} from '/client/campaign-forms.mjs';import {words} from '/client/campaign-words.mjs';
        const state={locale:${JSON.stringify(locale)},creation:{count:${JSON.stringify(String(seats))}},edits:{}};
        const ctx={document,state,actions:document.querySelector('#campaign-actions'),t:key=>words[state.locale][key],
          client:{fetcher:window.fetch.bind(window)},send:()=>{throw Error('Unexpected campaign command');}};
        ctx.draw=()=>{const sheet=document.querySelector('#campaign-sheet');sheet.replaceChildren();ctx.actions.replaceChildren();ctx.actions.inert=false;creationForm(sheet,ctx);};
        window.ctx=ctx;ctx.draw();
      </script>`);
      return route.fulfill({body:html,contentType:'text/html'});
    }
    if(url.pathname.startsWith('/client/')){
      const path=url.pathname.slice('/client/'.length);assert.match(path,/^[a-zA-Z0-9._-]+$/);
      return route.fulfill({body:await readFile(new URL(path,files)),contentType:path.endsWith('.css')?'text/css':'text/javascript'});
    }
    return route.fulfill({status:204});
  });
  await page.goto(origin+'/');
  const source=()=>page.locator('[name=sourceKind]');
  const selected=()=>page.evaluate(()=>window.ctx.state.creation.sourceKind);
  const back=async()=>{await page.locator('[data-world-edit]').click();await page.locator('[name=premise]').waitFor({state:'visible'});};
  const sourceChoice=async value=>{
    await page.locator('.setup-more').evaluate(node=>{node.open=true;});await source().selectOption(value);
  };
  const generate=async()=>{await page.locator('[data-world-idea]').click();await page.locator('[data-world-edit]').waitFor({state:'visible'});};
  const explore=async()=>{await page.getByRole('button',{name:rosterWords[locale].explore,exact:true}).click();await page.locator('[data-world-edit]').waitFor({state:'visible'});};
  return {context,page,calls,errors,selected,back,sourceChoice,generate,explore};
}
try{
  for(const locale of ['RU','EN'])for(const seats of [1,2,3,4]){
    const f=await fixture(locale,seats);
    try{
      // Hold the very first idea open, including after abort, so a late result is deterministic.
      await f.page.evaluate(()=>{
        const client=window.ctx.client;
        const original=client.fetcher;
        client.fetcher=async(_url,options)=>{
          client.fetcher=original;window.firstSignal=options.signal;
          return new Promise(resolve=>{window.lateIdea=()=>resolve(Response.json({mode:'idea',premise:'Ignored late idea.'}));});
        };
      });
      await f.page.locator('[data-world-idea]').tap();
      await f.page.locator('.seat-buttons button').nth(seats%4).tap();
      assert.equal(await f.page.evaluate(()=>window.firstSignal.aborted),true);
      await f.page.evaluate(()=>window.lateIdea());
      assert.equal(await f.page.locator('[name=premise]').inputValue(),'');
      assert.equal(await f.page.locator('#campaign-actions').evaluate(n=>n.inert),false);
      assert.equal(await f.page.locator('[data-world-idea]').innerText(),locale==='RU'?'Придумать мир':'Imagine a world');
      await f.page.locator('.seat-buttons button').nth(seats-1).tap();
      await f.sourceChoice('BOOK');await f.generate();
      assert.deepEqual(f.calls[0],{inspire:true,premise:'',locale,seats});
      assert.equal(f.calls[1].original,true);assert.equal(f.calls[1].sourceKind,undefined);
      assert.equal(await f.selected(),'BOOK','Automatic ORIGINAL must not overwrite a chosen source');
      await f.back();await f.generate();
      assert.equal(f.calls.at(-1).original,true);assert.equal(await f.selected(),'BOOK');
      await f.back();await f.sourceChoice('MYTH');await f.explore();
      assert.equal(f.calls.at(-1).sourceKind,'MYTH');assert.equal(f.calls.at(-1).original,undefined);
      await f.back();await f.generate();
      assert.equal(f.calls.at(-1).original,true);assert.equal(await f.selected(),'MYTH');
      await f.back();await f.page.locator('[data-idea-undo]').click();
      assert.equal(await f.page.locator('[name=premise]').inputValue(),'');assert.equal(await f.selected(),'MYTH');
      await f.generate();await f.back();
      const manual='An explicitly named literary setting.';
      await f.page.locator('[name=premise]').fill(manual);await f.explore();
      assert.deepEqual(f.calls.at(-1),{premise:manual,locale,sourceKind:'MYTH'});
      await f.back();await f.sourceChoice('BOOK');await f.generate();
      assert.equal(f.calls.at(-2).sourceKind,'BOOK');assert.equal(f.calls.at(-1).sourceKind,'BOOK');
      assert.equal(f.calls.at(-1).original,undefined);
      await f.back();await f.sourceChoice('ORIGINAL');await f.page.locator('[data-idea-undo]').click();
      assert.equal(await f.page.locator('[name=premise]').inputValue(),manual);assert.equal(await f.selected(),'ORIGINAL');
      assert.deepEqual(f.errors,[]);passed.push(locale+' '+seats+' seats');
    }finally{await f.context.close();}
  }
  console.log(JSON.stringify({passed,scope:'Production UI with synthetic Architect; no campaign commands or live-model acceptance.'}));
}finally{await browser.close();}
