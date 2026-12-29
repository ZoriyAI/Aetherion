// Production wizard and styles in an intercepted browser; synthetic API, no live server.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {manualRoster,createWorldButton} from '../../../ops/pilot-2.0/lan/verify-character-controls.mjs';
import {classes,words} from '../src/browser/campaign-words.mjs';
import {rosterWords} from '../src/browser/campaign-roster-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox','--no-proxy-server']});
const copy={
  RU:{more:'Источник и первый ход',manual:'Создать героев без подбора',portrait:'Пол, происхождение и образ',again:'Выбрать другой класс',
    heroes:'Перейти к героям',all:'Все 12 классов',back:'Назад',review:'Проверить группу',world:'Начать свой мир'},
  EN:{more:'Source and first turn',manual:'Choose heroes without suggestions',portrait:'Gender, origin and concept',again:'Choose another class',
    heroes:'Go to heroes',all:'All 12 classes',back:'Back',review:'Review party',world:'Begin your world'},
};
let checks=0;
const cases=[],failures=[];
async function fixture(locale) {
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage();
  page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  // Catch every request so no source link or test mistake can reach an external service.
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());assert.equal(url.origin,'http://roster.test');
    const path=url.pathname;
    if(path==='/') {
      let html=await readFile(new URL('campaign.html',files),'utf8');
      html=html.replace('<script type="module" src="/client/campaign.mjs"></script>',`<script type="module">
        import {creationForm} from '/client/campaign-forms.mjs';import {words} from '/client/campaign-words.mjs';
        const state={locale:'${locale}',creation:{},edits:{}};
        const ctx={document,state,actions:document.querySelector('#campaign-actions'),t:key=>words[state.locale][key],
          client:{fetcher:(_url,request)=>new Promise(resolve=>{window.fail=()=>resolve({ok:false,status:503});
            const reply=result=>resolve({ok:true,json:async()=>result});
            (window.researchRequests??=[]).push({input:JSON.parse(request.body),reply});
            window.release=role=>reply({roles:[role],mode:'model',sourceStatus:'offline'});})},
          send:(...args)=>(window.sent??=[]).push(args)};
        ctx.draw=()=>{const sheet=document.querySelector('#campaign-sheet');sheet.replaceChildren();
          ctx.actions.replaceChildren();ctx.actions.inert=false;creationForm(sheet,ctx);};
        window.ctx=ctx;ctx.draw();
      </script>`);
      return route.fulfill({body:html,contentType:'text/html'});
    }
    if(path.startsWith('/client/'))return route.fulfill({body:await readFile(new URL(path.slice(8),files)),contentType:path.endsWith('.css')?'text/css':'text/javascript'});
    if(path==='/launch.css')return route.fulfill({body:await readFile(new URL('launch.css',assets)),contentType:'text/css'});
    return route.fulfill({status:204});
  });
  await page.goto('http://roster.test/');
  return {context,page,errors};
}
async function reset(page) {
  await page.reload();await page.locator('[name=premise]').fill('A world of floating islands');
}
async function noCommand(page) {assert.equal(await page.evaluate(()=>window.sent?.length??0),0,'Navigation must not send CREATE');}
async function visibleTop(locator) {
  assert.equal(await locator.isVisible(),true);
  const box=await locator.boundingBox();assert.ok(box&&box.y>=0&&box.y<744,JSON.stringify(box));
}
async function manualStart(page,locale) {
  await page.getByText(copy[locale].more,{exact:true}).click();
  await page.getByRole('button',{name:copy[locale].manual,exact:true}).click();
}
async function choose(page,basis) {await page.locator(`[data-class-choice="${basis}"]`).click();}
async function portrait(page,locale) {await page.getByText(copy[locale].portrait,{exact:true}).click();}
async function startResearch(page,locale) {
  await page.getByRole('button',{name:rosterWords[locale].explore,exact:true}).click();
  await page.getByRole('button',{name:copy[locale].heroes,exact:true}).waitFor();
  await noCommand(page);
}
async function release(page,basis='WIZARD',title='Cloud Scholar') {
  await page.evaluate(role=>window.release(role),{basis,title,path:'Sky Library',hook:'Studies the sky.'});
  await page.waitForFunction(()=>window.ctx.state.creation.rosterModelReady);
}
async function auditCurrentClass(page,locale) {
  const t=copy[locale],name='Auditor Confirmed Hero';
  await reset(page);await startResearch(page,locale);
  await page.getByRole('button',{name:t.heroes,exact:true}).click();
  const label=await page.locator('[data-setup-current]').innerText();
  await page.getByRole('button',{name:label,exact:true}).click();
  const selected=await page.locator('[name=p1basis]').inputValue();assert.notEqual(selected,'WIZARD');
  await page.locator('[name=p1character]').fill(name);
  await page.getByRole('button',{name:t.review,exact:true}).click();await noCommand(page);
  await page.evaluate(()=>window.researchRequests[0].reply({mode:'model',sourceStatus:'offline',suggestedClasses:['WIZARD'],
    roles:[{basis:'WIZARD',title:'Late Scholar',path:'Library',hook:'Reads the sky.'}]}));
  await page.waitForFunction(()=>window.ctx.state.creation.rosterModelReady);
  assert.equal(await page.locator('.party-member strong').innerText(),name+' · '+words[locale]['class'+selected],'Late suggestions preserve the confirmed recap class');
  await page.locator('.party-member').click();
  assert.equal(await page.locator('[name=p1character]').inputValue(),name);
  assert.equal(await page.locator('[name=p1basis]').inputValue(),selected);
  assert.match(await page.locator('.roster-role-class').innerText(),new RegExp(words[locale]['class'+selected]));
  await page.getByRole('button',{name:t.review,exact:true}).click();await createWorldButton(page,locale).click();
  assert.deepEqual(await page.evaluate(()=>window.sent[0][1].heroes.map(({character,basis})=>({character,basis}))),[{character:name,basis:selected}]);
}
async function auditChangedPremise(page,locale) {
  const t=copy[locale],premise='A new world beneath the silver sea';
  await reset(page);await startResearch(page,locale);
  await page.getByRole('button',{name:t.heroes,exact:true}).click();
  await page.getByRole('button',{name:t.back,exact:true}).click();
  await page.locator('[name=premise]').fill(premise);
  const explore=page.getByRole('button',{name:rosterWords[locale].explore,exact:true});
  assert.equal(await explore.isVisible(),true,'Changed premise immediately exposes a new research CTA');
  assert.equal(await explore.isEnabled(),true);
  for(const key of ['showProgress','cancel'])assert.equal(await page.getByRole('button',{name:rosterWords[locale][key],exact:true}).count(),0,'Old waiting actions must disappear');
  assert.equal(await page.locator('.world-creation').count(),0);await noCommand(page);
  await explore.click();await page.getByRole('button',{name:t.heroes,exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.researchRequests[1].input.premise),premise);
  await page.evaluate(()=>window.researchRequests[0].reply({mode:'model',sourceStatus:'offline',suggestedClasses:['BARD'],
    roles:[{basis:'BARD',title:'STALE ROLE',path:'Old World',hook:'Obsolete.'}]}));
  await page.waitForTimeout(60);
  assert.equal(await page.evaluate(()=>window.ctx.state.creation.rosterModelReady),false,'Old response cannot complete new research');
  assert.equal(await page.locator('.world-creation').isVisible(),true);
  await release(page,'WIZARD','New Sea Scholar');await choose(page,'WIZARD');await portrait(page,locale);
  assert.equal(await page.locator('[name=p1skin]').inputValue(),'New Sea Scholar · Sky Library');
  assert.equal(await page.evaluate(()=>window.ctx.state.creation.premise),premise);await noCommand(page);
}
try {
  for(const locale of ['RU','EN']) {
    for(const [id,run] of [['audit-current-class',auditCurrentClass],['audit-changed-pending-premise',auditChangedPremise]]) {
      const {context,page,errors}=await fixture(locale);
      try {await run(page,locale);assert.deepEqual(errors,[]);checks++;cases.push(locale+'-'+id);}
      catch(error) {failures.push({locale,case:id,error:error.message,pageErrors:errors});}
      finally {await context.close();}
    }
    const {context,page,errors}=await fixture(locale),t=copy[locale];
    try {
      for(const count of [1,2,3,4]) {
        await reset(page);
        assert.equal(await page.locator('[name=count]').isVisible(),false,'Hidden backing select is not the player control');
        assert.equal(await page.locator('[name=p1character]').count(),0,'First screen only asks for world and party size');
        const heroes=Array.from({length:count},(_,i)=>({seat:'p'+(i+1),character:'Edited Hero '+(i+1),basis:classes[(count+i)%classes.length]}));
        await manualRoster(page,locale,heroes);await noCommand(page);
        // Edit the first member from the recap, return through every player, and keep all choices.
        await page.locator('.party-member').first().click();
        await page.locator('[name=p1character]').fill('Revised Hero One');heroes[0].character='Revised Hero One';
        await page.getByRole('button',{name:t.again,exact:true}).click();
        heroes[0].basis=classes[(count+5)%classes.length];await choose(page,heroes[0].basis);
        assert.equal(await page.locator('[name=p1character]').inputValue(),'Revised Hero One');
        for(let i=0;i<count;i++) {
          if(i>0)await page.getByRole('button',{name:words[locale]['class'+heroes[i].basis]+' · '+(locale==='RU'?'Подробнее':'Details'),exact:true}).click();
          assert.equal(await page.locator(`[name=p${i+1}character]`).isVisible(),true);
          const next=page.locator('#campaign-actions [data-setup-next]');
          await next.click();
        }
        await noCommand(page);await createWorldButton(page,locale).click();
        const sent=await page.evaluate(()=>window.sent);
        assert.equal(sent.length,1);assert.equal(sent[0][0],'CREATE');
        assert.equal(sent[0][1].starter,'p1');assert.equal(sent[0][1].premise,'A world of floating islands');
        assert.deepEqual(sent[0][1].heroes.map(({seat,character,basis})=>({seat,character,basis})),heroes);
        checks++;cases.push(locale+'-manual-'+count);
      }
      await reset(page);await manualStart(page,locale);
      await visibleTop(page.locator('.class-catalogue'));
      assert.equal(await page.evaluate(()=>['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)),false);checks++;
      for(const basis of classes) {
        await choose(page,basis);
        assert.equal(await page.locator('[name=p1basis]').isVisible(),false);
        assert.equal(await page.locator('[name=p1basis]').inputValue(),basis);
        assert.match(await page.locator('.roster-role-class').innerText(),new RegExp(words[locale]['class'+basis]));
        assert.equal(await page.locator('.class-brief dt').count(),3,'Every class has strengths, limits and key ability');
        await page.getByRole('button',{name:t.again,exact:true}).click();await noCommand(page);
      }
      checks++;cases.push(locale+'-all-twelve-classes');
      await reset(page);await startResearch(page,locale);await release(page);
      await visibleTop(page.locator('.class-catalogue'));await choose(page,'WIZARD');await portrait(page,locale);
      assert.equal(await page.locator('[name=p1skin]').inputValue(),'Cloud Scholar · Sky Library');
      assert.equal(await page.locator('.roster-role-title').innerText(),(locale==='RU'?'Образ в мире · ':'World role · ')+'Cloud Scholar · Sky Library');checks++;
      // Custom concept remains fully visible and class identity is never inferred from its name.
      await page.locator('[name=p1skin]').fill('My own necromancer');
      assert.equal(await page.locator('[name=p1skin]').evaluate(node=>node.tagName),'TEXTAREA');
      assert.equal(await page.locator('.roster-role-title').innerText(),(locale==='RU'?'Образ в мире · ':'World role · ')+'My own necromancer');
      assert.equal(await page.locator('[name=p1basis]').inputValue(),'WIZARD');
      const full=await page.locator('.roster-role-title').evaluate(node=>({height:node.getBoundingClientRect().height,scroll:node.scrollWidth,width:node.clientWidth}));
      assert.ok(full.height>0&&full.scroll<=full.width+1,JSON.stringify(full));checks++;
      // Minimized research retains visible progress and cancellation controls.
      for(const reopen of [true,false]) {
        await reset(page);await startResearch(page,locale);
        await page.getByRole('button',{name:t.heroes,exact:true}).click();
        const progress=page.getByRole('button',{name:rosterWords[locale].showProgress,exact:true});
        assert.equal(await progress.isVisible(),true);
        assert.equal(await page.getByRole('button',{name:rosterWords[locale].cancel,exact:true}).isVisible(),true);
        if(reopen) {
          await progress.click();assert.equal(await page.locator('.world-creation').isVisible(),true);
          await page.locator('.world-creation').getByRole('button',{name:rosterWords[locale].cancel,exact:true}).click();
        } else await page.getByRole('button',{name:rosterWords[locale].cancel,exact:true}).click();
        assert.equal(await page.locator('.world-creation').count(),0);await noCommand(page);
        checks++;cases.push(locale+'-cancel-'+(reopen?'progress':'minimized'));
      }
      // Research can be minimized to let a player edit; late results must preserve input and focus.
      await reset(page);await startResearch(page,locale);
      await page.getByRole('button',{name:t.heroes,exact:true}).click();
      await choose(page,'WIZARD');
      await page.locator('[name=p1character]').fill('My Edited Name');await portrait(page,locale);
      await page.locator('[name=p1skin]').fill('My own necromancer');
      await page.getByRole('button',{name:t.review,exact:true}).click();
      assert.equal(await createWorldButton(page,locale).isDisabled(),true,'Pending suggestions cannot create a world');
      await noCommand(page);await page.getByRole('button',{name:t.back,exact:true}).click();
      await page.locator('[name=p1character]').click();
      const before=await page.locator('[name=p1character]').boundingBox();
      await release(page,'BARD','Architect First');
      assert.equal(await page.locator('[name=p1character]').inputValue(),'My Edited Name');
      assert.equal(await page.evaluate(()=>document.activeElement.name),'p1character');
      assert.equal(await page.locator('[name=p1skin]').inputValue(),'My own necromancer');
      assert.equal(await page.locator('[name=p1basis]').inputValue(),'WIZARD');
      const after=await page.locator('[name=p1character]').boundingBox();
      assert.ok(Math.abs(after.y-before.y)<5,JSON.stringify({before,after}));checks++;cases.push(locale+'-late-result-stable-edit');
      await page.getByRole('button',{name:t.back,exact:true}).click();
      await page.getByRole('button',{name:t.back,exact:true}).click();
      assert.equal(await page.getByRole('button',{name:t.all,exact:true}).isVisible(),true);
      await page.getByText(t.more,{exact:true}).click();
      await page.getByRole('button',{name:rosterWords[locale].retry,exact:true}).click();
      await page.evaluate(()=>window.fail());
      await page.waitForFunction(()=>document.querySelector('.roster-status')?.textContent.includes(window.ctx.state.locale==='RU'?'недоступен':'unavailable'));
      await noCommand(page);assert.equal(await createWorldButton(page,locale).isVisible(),false);
      await manualStart(page,locale);await page.locator('[data-setup-current]').click();
      await page.getByRole('button',{name:t.review,exact:true}).click();
      await createWorldButton(page,locale).click();
      assert.equal(await page.evaluate(()=>window.sent[0][1].heroes[0].skin),'My own necromancer');checks++;cases.push(locale+'-failed-retry-manual-fallback');
      await reset(page);await manualStart(page,locale);
      await page.getByRole('button',{name:t.back,exact:true}).click();
      assert.equal(await page.getByRole('button',{name:t.all,exact:true}).isVisible(),true);
      await page.locator('[name=premise]').fill('A different world beneath the sea');
      assert.equal(await page.getByRole('button',{name:t.all,exact:true}).isVisible(),false);
      await startResearch(page,locale);
      await page.locator('.world-creation').getByRole('button',{name:rosterWords[locale].cancel,exact:true}).click();
      await noCommand(page);checks++;cases.push(locale+'-changed-premise-visible-research');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
    } catch(error) {failures.push({locale,error:error.message,pageErrors:errors});}
    finally {await context.close();}
  }
  const result={status:failures.length?'FAIL':'PASS',checks,cases,failures,locales:['RU','EN'],partySizes:[1,2,3,4],viewport:'390x844',
    kind:'production_wizard_and_css_synthetic_browser_fixture',physicalIPhone:false,liveAI:false,humanAcceptance:false};
  console.log(JSON.stringify(result));
  assert.deepEqual(failures,[],'Every locale must complete all browser scenarios');
} finally {await browser.close();}
