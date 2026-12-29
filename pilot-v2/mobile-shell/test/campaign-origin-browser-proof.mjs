// Real creation modules and CSS; isolated synthetic Architect service only.
// Does not prove Kotlin persistence, live-model generation, physical-phone or human acceptance.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {words} from '../src/browser/campaign-words.mjs';
import {rosterWords} from '../src/browser/campaign-roster-words.mjs';
import {backgroundSkills} from '../src/browser/campaign-skill-contract.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const origin='http://origin.test',proofDir=process.env.ORIGIN_PROOF_DIR;
const copy={RU:{heroes:'Выбрать героя',world:'Собрать группу и открыть вступление'},EN:{heroes:'Choose hero',world:'Form party and open the introduction'}};
const worlds={
  RU:[
    {premise:'Мир летающих островов и хранителей грозы',title:'Хранитель грозового договора',path:'Обсерватория бурь',hook:'Гроза отвечает только на обещание у медного колокола.',
      peoples:['Хранители медного колокола','Стражи облачных мостов'],life:['Вы учились хранить обещания у медного колокола.','Вы сопровождали караваны через облачные мосты.'],
      examples:['Проницательность помогает заметить, что проситель скрывает страх.','Атлетика помогает удержать канат раскачавшегося моста.']},
    {premise:'Подводный город жемчужных садов и тихих договоров',title:'Толкователь жемчужных клятв',path:'Архив приливов',hook:'Жемчужина хранит обещание, произнесённое на отливе.',
      peoples:['Хранители жемчужного архива','Дозорные коралловых ворот'],life:['Вы изучали клятвы в жемчужном архиве.','Вы дежурили у коралловых ворот города.'],
      examples:['Проницательность помогает понять тревогу посетителя архива.','Атлетика помогает открыть застрявшие ворота против течения.']}
  ],
  EN:[
    {premise:'Floating islands and keepers of storm bargains',title:'Keeper of the storm bargain',path:'Storm observatory',hook:'The storm answers only a promise at the copper bell.',
      peoples:['Keepers of the copper bell','Guards of the cloud bridges'],life:['You learned to preserve promises at the copper bell.','You escorted caravans across cloud bridges.'],
      examples:['Insight helps notice that a petitioner conceals fear.','Athletics helps hold a rope on a swaying bridge.']},
    {premise:'An underwater city of pearl gardens and quiet bargains',title:'Interpreter of pearl vows',path:'Tidal archive',hook:'A pearl remembers a promise spoken at low tide.',
      peoples:['Keepers of the pearl archive','Watchers of the coral gates'],life:['You studied vows in the pearl archive.','You kept watch at the coral gates of the city.'],
      examples:['Insight helps understand an archive visitor’s worry.','Athletics helps open a stuck gate against the current.']}
  ]
};
function proposal(locale,w){return {mode:'model',sourceStatus:'offline',researchMode:'ORIGINAL',suggestedClasses:['WARLOCK','WARLOCK'],
  roles:[{basis:'WARLOCK',title:w.title,path:w.path,hook:w.hook}],worldTerms:{locale,names:{classWARLOCK:w.title},setting:{world:w.premise,era:locale==='RU'?'Эпоха договоров':'Age of bargains',
    principles:[locale==='RU'?'Каждый сам выбирает, какое обещание дать.':'Everyone chooses which promise to make.'],peoples:w.peoples,
    origins:w.peoples.map((_,i)=>({id:'origin-'+(i+1),life:w.life[i],example:w.examples[i],background:i?'SOLDIER':'ACOLYTE'}))}}};}
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox','--no-proxy-server','--disable-background-networking']});
const cases=[],failures=[];
if(proofDir)await mkdir(proofDir,{recursive:true});
async function fixture(locale,w){
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const page=await context.newPage(),errors=[],requests=[],blocked=[],pending=[];
  page.setDefaultTimeout(8000);page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    requests.push({method:request.method(),path:url.pathname});
    if(url.origin!==origin){blocked.push(url.origin);return route.abort('blockedbyclient');}
    if(url.pathname==='/api/architect/roles'){
      assert.equal(request.method(),'POST');assert.equal(request.postDataJSON().locale,locale);
      assert.equal(request.postDataJSON().premise,w.premise);pending.push(route);return;
    }
    if(url.pathname==='/'){
      let html=await readFile(new URL('campaign.html',files),'utf8');
      html=html.replace('<script type="module" src="/client/campaign.mjs"></script>',`<script type="module">
        import {creationForm} from '/client/campaign-forms.mjs';import {words} from '/client/campaign-words.mjs';
        const state={locale:${JSON.stringify(locale)},creation:{},edits:{}};
        const ctx={document,state,actions:document.querySelector('#campaign-actions'),t:key=>words[state.locale][key],
          client:{fetcher:window.fetch.bind(window)},send:(...args)=>(window.sent??=[]).push(args)};
        ctx.draw=()=>{const sheet=document.querySelector('#campaign-sheet');sheet.replaceChildren();ctx.actions.replaceChildren();ctx.actions.inert=false;creationForm(sheet,ctx);};
        window.ctx=ctx;ctx.draw();
      </script>`);
      return route.fulfill({body:html,contentType:'text/html'});
    }
    if(url.pathname.startsWith('/client/')){
      const relative=url.pathname.slice('/client/'.length);
      assert.ok(/^[a-zA-Z0-9._-]+$/.test(relative),'Only immediate production browser modules/styles are served');
      return route.fulfill({body:await readFile(new URL(relative,files)),contentType:relative.endsWith('.css')?'text/css':'text/javascript'});
    }
    if(url.pathname==='/launch.css')return route.fulfill({body:await readFile(new URL('launch.css',assets)),contentType:'text/css'});
    return route.fulfill({status:204});
  });
  await page.goto(origin+'/');
  return {context,page,errors,requests,blocked,pending};
}
async function noCommand(page){assert.equal(await page.evaluate(()=>window.sent?.length??0),0,'Hero browsing and origin decisions never dispatch CREATE');}
async function selected(page,id){
  const button=page.locator('[data-origin-panel]:visible').locator(`[data-origin-option="${id}"]`);
  assert.equal(await button.isVisible(),true,`${id} is presented directly on the profile`);
  assert.equal(await button.getAttribute('aria-pressed'),'true',`${id} is selected`);
}
async function benefits(page,locale,w,index){
  const disclosure=page.locator('.origin-disclosure:visible');
  assert.equal(await disclosure.count(),1,'Only the current player has a visible origin disclosure');
  if(await disclosure.getAttribute('open')===null)await disclosure.locator('summary').click();
  const panel=page.locator('[data-origin-panel]:visible'),background=index?'SOLDIER':'ACOLYTE';
  assert.equal(await panel.count(),1,'Only the current player’s origin panel is visible');
  const text=await panel.innerText();
  assert.ok(text.includes(w.peoples[index]),'The selected world community is named');
  assert.ok(text.includes(w.life[index]),'Training and way of life are visible before confirmation');
  const effect=panel.locator('[data-origin-benefits]');
  assert.equal(await effect.isVisible(),true,'Concrete effects are exposed before confirmation');
  assert.equal(await effect.getAttribute('data-background'),background);
  const effectText=await effect.innerText();
  assert.ok(effectText.includes(words[locale][background]),'The real localized background is named');
  for(const skill of backgroundSkills[background])assert.ok(effectText.includes(words[locale][skill]),`Visible skill ${skill}`);
  assert.ok(effectText.includes(w.examples[index]),'The practical world example is visible');
  assert.match(effectText,/\+2/,'Proficiency magnitude is explained');
  assert.match(effectText,/\+1|\+2|\+3/,'Ability growth is shown');
  const reason=panel.locator('[data-origin-reason]');
  assert.equal(await reason.isVisible(),true);
  assert.ok((await reason.innerText()).trim().length>=20,'A human-readable reason explains the class connection');
  await selected(page,'origin-'+(index+1));
  await noCommand(page);
}
async function shot(page,id){if(proofDir)await page.screenshot({path:join(proofDir,id+'.png'),fullPage:true});}
try{
  for(const locale of ['RU','EN'])for(const [worldIndex,w] of worlds[locale].entries()){
    const id=locale+'-world-'+(worldIndex+1),f=await fixture(locale,w),{page}=f;
    try{
      await page.locator('[name=premise]').fill(w.premise);
      await page.locator('.seat-buttons').getByRole('button',{name:'2',exact:true}).click();
      await page.getByRole('button',{name:rosterWords[locale].explore,exact:true}).click();
      assert.equal(await page.getByRole('button',{name:copy[locale].heroes,exact:true}).count(),0,'Hero selection stays gated until the world is ready');
      await noCommand(page);
      assert.equal(f.pending.length,1,'Exactly one isolated Architect request is pending');
      await f.pending[0].fulfill({json:proposal(locale,w)});
      await page.waitForFunction(()=>window.ctx.state.creation.rosterModelReady);
      assert.equal(await page.locator('[data-setup-page=introduction]').isVisible(),true,'The generated world opens before hero selection');
      await page.getByRole('button',{name:copy[locale].heroes,exact:true}).click();
      const choice=page.locator('[data-class-choice="WARLOCK"]');
      assert.equal(await choice.isVisible(),true);
      assert.ok((await choice.innerText()).includes(w.title),'Class list immediately presents the generated role for this world');
      await choice.click();
      assert.equal(await page.locator('[data-setup-page=profile]').isVisible(),true,'Class choice immediately reaches the profile');
      const preview=page.locator('[data-class-preview]:visible');
      assert.equal(await preview.count(),1,'Exactly one visible class preview exposes the generated hook');
      assert.ok((await preview.innerText()).includes(w.hook),'The unique generated hook is visible immediately after class selection');
      const other=worlds[locale][1-worldIndex];
      assert.equal((await preview.innerText()).includes(other.hook),false,'No role text leaks from another world');
      await benefits(page,locale,w,0);await shot(page,id+'-p1-default');
      await page.locator('[name=p1character]').fill(locale==='RU'?'Первый герой':'First Hero');
      await page.locator('[data-origin-panel]:visible [data-origin-option="origin-2"]').click();
      await benefits(page,locale,w,1);await shot(page,id+'-p1-explicit');
      await page.locator('#campaign-actions [data-setup-next]').click();
      await page.locator('[data-class-choice="WARLOCK"]').click();
      assert.equal(await page.locator('[name=p2character]').isVisible(),true);
      await page.locator('[name=p2character]').fill(locale==='RU'?'Второй герой':'Second Hero');
      await benefits(page,locale,w,0);await shot(page,id+'-p2-default');
      await page.locator('#campaign-actions [data-setup-next]').click();
      assert.equal(await page.locator('.party-member').count(),2);await noCommand(page);
      await page.locator('.party-member').first().click();
      await benefits(page,locale,w,1);
      assert.equal(await page.locator('[name=p1character]').inputValue(),locale==='RU'?'Первый герой':'First Hero');
      await page.locator('#campaign-actions [data-setup-next]').click();
      await page.locator('[data-class-choice="WARLOCK"]').click();
      await benefits(page,locale,w,0);
      await page.locator('#campaign-actions [data-setup-next]').click();
      await page.getByRole('button',{name:copy[locale].world,exact:true}).click();
      const sent=await page.evaluate(()=>window.sent);
      assert.equal(sent.length,1);assert.equal(sent[0][0],'CREATE');
      assert.equal(sent[0][1].premise,w.premise);assert.equal(sent[0][1].starter,'p1');
      assert.deepEqual(sent[0][1].heroes.map(({seat,basis,originId,heritage})=>({seat,basis,originId,heritage})),[
        {seat:'p1',basis:'WARLOCK',originId:'origin-2',heritage:w.peoples[1]},
        {seat:'p2',basis:'WARLOCK',originId:'origin-1',heritage:w.peoples[0]}
      ],'Each hero keeps a world-scoped origin identity and matching heritage');
      assert.deepEqual(sent[0][1].worldTerms.setting.origins,proposal(locale,w).worldTerms.setting.origins);
      assert.deepEqual(f.errors,[]);assert.deepEqual(f.blocked,[]);
      cases.push({id,status:'PASS',partySize:2,basis:'WARLOCK',requests:f.requests});
    }catch(error){
      await shot(page,id+'-failure');
      failures.push({id,error:error.message,stack:error.stack,pageErrors:f.errors,blocked:f.blocked});
    }finally{await f.context.close();}
  }
  const result={status:failures.length?'FAIL':'PASS',kind:'production_creation_modules_and_css_synthetic_architect_browser_fixture',
    cases,failures,locales:['RU','EN'],worldsPerLocale:2,partySize:2,viewport:'390x844',
    liveAI:false,kotlinPersistence:false,physicalPhone:false,humanAcceptance:false};
  console.log(JSON.stringify(result));
  if(proofDir)await writeFile(join(proofDir,'proof.json'),JSON.stringify(result,null,2)+'\n');
  assert.deepEqual(failures,[],'Every localized world and both heroes must complete the origin workflow');
}finally{await browser.close();}
