// Production wizard and styles in an intercepted browser; synthetic API, no live server.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {classes,words} from '../src/browser/campaign-words.mjs';
import {rosterWords} from '../src/browser/campaign-roster-words.mjs';
import {validWorldSetting} from '../src/browser/campaign-validation.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox','--no-proxy-server']});
const copy={
  RU:{more:'Источник и первый ход',manual:'Создать героев без подбора',portrait:'Пол, происхождение и образ',again:'Выбрать другой класс',
    heroes:'Выбрать героя',all:'Все 12 классов',back:'Назад',review:'Проверить группу',world:'Собрать группу и открыть вступление'},
  EN:{more:'Source and first turn',manual:'Choose heroes without suggestions',portrait:'Gender, origin and concept',again:'Choose another class',
    heroes:'Choose hero',all:'All 12 classes',back:'Back',review:'Review party',world:'Form party and open the introduction'},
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
            (window.researchRequests??=[]).push({input:JSON.parse(request.body),reply,fail:()=>resolve({ok:false,status:503})});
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
async function reset(page,premise='A world of floating islands') {
  await page.reload();await page.locator('[name=premise]').fill(premise);
}
async function noCommand(page) {assert.equal(await page.evaluate(()=>window.sent?.length??0),0,'Draft choices must not send CREATE');}
async function gated(page) {
  assert.equal(await page.locator('[data-class-choice]:visible').count(),0,'Class choices remain unavailable before the introduction');
  assert.equal(await page.locator('[name=p1character]:visible').count(),0,'Hero editing remains unavailable before the introduction');
  assert.equal(await page.locator('[data-world-accept]:visible').count(),0,'World acceptance waits for completed research');
  await noCommand(page);
}
async function requests(page) {return page.evaluate(()=>window.researchRequests?.length??0);}
async function startResearch(page,locale) {
  const before=await requests(page);
  await page.getByRole('button',{name:rosterWords[locale].explore,exact:true}).click();
  await page.waitForFunction(n=>(window.researchRequests?.length??0)===n+1,before);
  assert.equal(await page.locator('.world-creation').isVisible(),true);
  await gated(page);return before;
}
function proposal(locale,premise,title='Cloud Scholar') {
  return {mode:'model',sourceStatus:'offline',suggestedClasses:['WIZARD'],roles:classes.map(basis=>({basis,
    title:basis==='WIZARD'?title:'Local '+basis,path:'Sky Library',hook:'Studies the sky.'})),
    worldTerms:{locale,names:{classWIZARD:title},setting:{world:premise,era:locale==='RU'?'Эпоха островов':'Age of islands',
      principles:[locale==='RU'?'Острова связаны свободными договорами.':'The islands are linked by voluntary agreements.'],
      peoples:locale==='RU'?['Хранители ветра','Стражи мостов']:['Wind keepers','Bridge guards'],
      origins:[{id:'origin-1',life:'You learned in the sky library.',example:'Insight reveals uncertainty.',background:'ACOLYTE'},
        {id:'origin-2',life:'You guarded the cloud bridges.',example:'Athletics holds a swaying rope.',background:'SOLDIER'}]}}};
}
async function reply(page,index,result) {
  await page.evaluate(({index,result})=>window.researchRequests[index].reply(result),{index,result});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
async function release(page,locale,index,premise,title) {
  const result=proposal(locale,premise,title);assert.equal(validWorldSetting(result.worldTerms),true,'Synthetic setting obeys the production contract');
  await reply(page,index,result);
  await page.waitForFunction(()=>window.ctx.state.creation.rosterModelReady);
  assert.equal(await page.locator('[data-setup-page=introduction]').isVisible(),true,'Completed research first opens the world introduction');
  assert.equal(await page.locator('.setup-title').innerText(),premise,'The declared world is visible before choosing a hero');
  assert.equal(await page.locator('[data-class-choice]:visible').count(),0);
  await noCommand(page);
}
async function accept(page,locale) {
  await page.getByRole('button',{name:copy[locale].heroes,exact:true}).click();
  assert.equal(await page.locator('[data-setup-page=classes]').isVisible(),true);
  assert.equal(await page.locator('[data-class-choice]:visible').count(),12,'All twelve classes remain offered');
  await noCommand(page);
}
async function choose(page,basis) {
  await page.locator(`[data-class-choice="${basis}"]`).click();
  assert.equal(await page.locator('[data-setup-page=profile]').isVisible(),true);
}
async function portrait(page) {
  const details=page.locator('.hero-portrait:visible');
  if(await details.getAttribute('open')===null)await details.locator('summary').click();
}
async function party(page,locale,count) {
  const premise='A world of floating islands';await reset(page,premise);
  assert.equal(await page.locator('[name=count]').isVisible(),false);
  await page.locator('.seat-buttons').getByRole('button',{name:String(count),exact:true}).click();
  const index=await startResearch(page,locale);await release(page,locale,index,premise);await accept(page,locale);
  if(count===1)for(const basis of classes) {
    await choose(page,basis);
    assert.equal(await page.locator('[name=p1basis]').inputValue(),basis);
    assert.match(await page.locator('.roster-role-class').innerText(),new RegExp(words[locale]['class'+basis]));
    assert.equal(await page.locator('.class-brief dt').count(),3,'Every class explains strength, limit and key ability');
    await page.getByRole('button',{name:copy[locale].again,exact:true}).click();await noCommand(page);
  }
  const heroes=Array.from({length:count},(_,i)=>({seat:'p'+(i+1),character:'Edited Hero '+(i+1),basis:classes[(count+i)%classes.length]}));
  for(const hero of heroes) {
    await choose(page,hero.basis);await page.locator(`[name=${hero.seat}character]`).fill(hero.character);
    await page.locator('#campaign-actions [data-setup-next]').click();
  }
  assert.equal(await page.locator('.party-member').count(),count);await noCommand(page);
  await page.locator('.party-member').first().click();
  heroes[0].character='Revised Hero One';heroes[0].basis=classes[(count+5)%classes.length];
  await page.locator('[name=p1character]').fill(heroes[0].character);
  await page.getByRole('button',{name:copy[locale].again,exact:true}).click();await choose(page,heroes[0].basis);
  await portrait(page);await page.locator('[name=p1skin]').fill('My own necromancer');
  assert.equal(await page.locator('[name=p1skin]').evaluate(node=>node.tagName),'TEXTAREA');
  assert.equal(await page.locator('[name=p1basis]').inputValue(),heroes[0].basis,'A custom concept never infers class identity');
  assert.ok((await page.locator('.roster-role-title:visible').innerText()).includes('My own necromancer'));
  for(let i=0;i<count;i++) {
    if(i)await choose(page,heroes[i].basis);
    assert.equal(await page.locator(`[name=p${i+1}character]`).inputValue(),heroes[i].character,'Recap editing preserves every hero');
    await page.locator('#campaign-actions [data-setup-next]').click();
  }
  await noCommand(page);await page.getByRole('button',{name:copy[locale].world,exact:true}).click();
  const sent=await page.evaluate(()=>window.sent);
  assert.equal(sent.length,1);assert.equal(sent[0][0],'CREATE');
  assert.equal(sent[0][1].starter,'p1');assert.equal(sent[0][1].premise,premise);
  assert.deepEqual(sent[0][1].heroes.map(({seat,character,basis})=>({seat,character,basis})),heroes);
  assert.equal(sent[0][1].heroes[0].skin,'My own necromancer');
  assert.deepEqual(sent[0][1].worldTerms.setting,proposal(locale,premise).worldTerms.setting,'Hero edits preserve the developed world');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
}
async function cancelled(page,locale) {
  await reset(page);const index=await startResearch(page,locale);
  await page.locator('.world-creation').getByRole('button',{name:rosterWords[locale].cancel,exact:true}).click();
  assert.equal(await page.locator('.world-creation').count(),0);await gated(page);
  await reply(page,index,proposal(locale,'CANCELLED WORLD','CANCELLED ROLE'));
  assert.equal(await page.evaluate(()=>window.ctx.state.creation.rosterModelReady),false,'Cancelled replies never unlock hero selection');
  assert.equal(await page.getByText('CANCELLED ROLE',{exact:true}).count(),0);await gated(page);
}
async function superseded(page,locale) {
  await reset(page);const old=await startResearch(page,locale);
  await page.locator('.world-creation').getByRole('button',{name:locale==='RU'?'Вернуться к описанию':'Back to description',exact:true}).click();
  await gated(page);
  const premise='A new world beneath the silver sea';await page.locator('[name=premise]').fill(premise);
  const current=await startResearch(page,locale);
  assert.equal(await page.evaluate(i=>window.researchRequests[i].input.premise,current),premise);
  await reply(page,old,proposal(locale,'STALE WORLD','STALE ROLE'));
  assert.equal(await page.evaluate(()=>window.ctx.state.creation.rosterModelReady),false,'Old replies cannot complete newer research');
  assert.equal(await page.getByText('STALE ROLE',{exact:true}).count(),0);await gated(page);
  await release(page,locale,current,premise,'New Sea Scholar');await accept(page,locale);await choose(page,'WIZARD');
  await page.locator('[name=p1character]').fill('Sea Hero');await portrait(page);
  assert.equal(await page.locator('[name=p1skin]').inputValue(),'New Sea Scholar · Sky Library');await noCommand(page);
}
async function expanded(page,locale) {
  const seed='A world of floating gardens',premise=seed+' The gardens travel on seasonal winds.';
  await reset(page,seed);await page.locator('[data-world-idea]').click();
  await page.waitForFunction(()=>window.researchRequests?.length===1);
  assert.equal(await page.evaluate(()=>window.researchRequests[0].input.inspire),true);await gated(page);
  await reply(page,0,{mode:'idea',premise});
  await page.waitForFunction(()=>window.researchRequests?.length===2);
  assert.equal(await page.evaluate(()=>window.researchRequests[1].input.premise),premise);await gated(page);
  await release(page,locale,1,premise);assert.ok((await page.locator('.world-generated-premise').innerText()).includes(premise));
  await accept(page,locale);await choose(page,'WIZARD');
  await page.locator('[name=p1character]').fill('Garden Hero');await page.locator('#campaign-actions [data-setup-next]').click();
  await noCommand(page);await page.getByRole('button',{name:copy[locale].world,exact:true}).click();
  assert.equal(await page.evaluate(()=>window.sent[0][1].premise),premise,'Expanded premise survives into CREATE');
}
async function failedRetry(page,locale) {
  await reset(page);const index=await startResearch(page,locale);
  await page.evaluate(i=>window.researchRequests[i].fail(),index);
  await page.getByRole('button',{name:rosterWords[locale].retry,exact:true}).waitFor();await gated(page);
  assert.equal(await page.locator('[name=premise]').inputValue(),'A world of floating islands','Failure preserves the owner text');
  await page.getByRole('button',{name:rosterWords[locale].retry,exact:true}).click();
  await page.waitForFunction(()=>window.researchRequests.length===2);await gated(page);
  await release(page,locale,1,'A world of floating islands');await accept(page,locale);
}
async function freeChoice(page,locale) {
  const premise='A world without predetermined heroes';await reset(page,premise);
  const index=await startResearch(page,locale),result=proposal(locale,premise);
  delete result.suggestedClasses;
  result.roles.find(role=>role.basis==='ROGUE').title=words[locale].classROGUE;
  await reply(page,index,result);await accept(page,locale);
  assert.equal(await page.locator('[data-class-choice][aria-pressed=true]').count(),0,'A role catalogue does not choose a hero');
  assert.equal(await page.locator('[data-setup-current]').count(),0,'No current class action is invented');
  const rogue=page.locator('[data-class-choice=ROGUE]');
  assert.equal(await rogue.locator('.class-world-name').innerText(),words[locale].classROGUE);
  assert.doesNotMatch(await rogue.locator('.class-canonical').innerText(),new RegExp(words[locale].classROGUE),'The canonical title is not repeated');
  await choose(page,'ROGUE');
  const name=page.locator('[name=p1character]');assert.equal(await name.inputValue(),'');
  assert.equal(await name.getAttribute('placeholder'),rosterWords[locale].namePlaceholder);
  await page.locator('#campaign-actions [data-setup-next]').click();
  assert.equal(await page.locator('[data-setup-page=profile]').isVisible(),true);
  assert.equal(await name.evaluate(node=>node.validationMessage),rosterWords[locale].missingName);
  await name.fill('   ');await page.locator('#campaign-actions [data-setup-next]').click();
  assert.equal(await page.locator('[data-setup-page=profile]').isVisible(),true);await noCommand(page);
  await name.fill('A name chosen by the player');await page.locator('#campaign-actions [data-setup-next]').click();
  await page.getByRole('button',{name:copy[locale].world,exact:true}).click();
  assert.equal(await page.evaluate(()=>window.sent[0][1].heroes[0].character),'A name chosen by the player');
  assert.equal(await page.evaluate(()=>window.sent[0][1].heroes[0].basis),'ROGUE');
}
try {
  for(const locale of ['RU','EN'])for(const [id,run] of [
    ...[1,2,3,4].map(count=>['party-'+count,page=>party(page,locale,count)]),
    ['cancelled-late-response',page=>cancelled(page,locale)],['superseded-late-response',page=>superseded(page,locale)],
    ['expanded-premise',page=>expanded(page,locale)],['failed-retry',page=>failedRetry(page,locale)],
    ['free-name-and-class-choice',page=>freeChoice(page,locale)],
  ]) {
    const {context,page,errors}=await fixture(locale);
    try {await run(page);assert.deepEqual(errors,[]);checks++;cases.push(locale+'-'+id);}
    catch(error) {failures.push({locale,case:id,error:error.message,stack:error.stack,pageErrors:errors});console.error(JSON.stringify({locale,case:id,error:error.message}));}
    finally {await context.close();}
  }
  const result={status:failures.length?'FAIL':'PASS',checks,cases,failures,locales:['RU','EN'],partySizes:[1,2,3,4],viewport:'390x844',
    kind:'production_wizard_and_css_synthetic_browser_fixture',physicalIPhone:false,liveAI:false,humanAcceptance:false};
  console.log(JSON.stringify(result));assert.deepEqual(failures,[],'Every locale must complete all world-first browser scenarios');
} finally {await browser.close();}
