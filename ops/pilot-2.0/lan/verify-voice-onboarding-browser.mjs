// Production wizard, intercepted Architect only. No server, saved campaign or microphone.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {chooseVoicePair} from './verify-voice-onboarding.mjs';
import {endingPremise} from './verify-ending-world.mjs';
import {classes,words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
import {commandFor} from '../../../pilot-v2/mobile-shell/src/browser/campaign-client.mjs';
const {PLAYWRIGHT_MODULE,PLAYWRIGHT_EXECUTABLE_PATH}=process.env;
assert.ok(PLAYWRIGHT_MODULE&&PLAYWRIGHT_EXECUTABLE_PATH,'Set Playwright module and browser executable');
const engine=process.env.PILOT_BROWSER_ENGINE??'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const playwright=createRequire(import.meta.url)(PLAYWRIGHT_MODULE);
const browser=await playwright[engine].launch({headless:true,executablePath:PLAYWRIGHT_EXECUTABLE_PATH,
  ...(engine==='chromium'?{args:['--no-sandbox','--no-proxy-server']}:{} )});
const files=new URL('../../../pilot-v2/mobile-shell/src/browser/',import.meta.url);
const results=[];
function proposal(locale) {
  const ru=locale==='RU',book=words[locale],hook=ru?'Помнит путь к маяку.':'Remembers the route to the lighthouse.';
  return {mode:'model',sourceStatus:'online',roles:classes.map(basis=>({basis,title:book['class'+basis],path:ru?'Школа побережья':'Coastal school',hook})),
    worldTerms:{locale,names:Object.fromEntries(classes.map(basis=>['class'+basis,book['class'+basis]])),
      lore:{SORCERER:{title:book.classSORCERER,hook,sourceTitle:ru?'Морские легенды':'Sea legends',pageId:123}},
      portraits:Object.fromEntries(classes.map(basis=>[basis,{path:ru?'Школа побережья':'Coastal school',hook}])),
      setting:{world:ru?'Порт у маяка':'Lighthouse harbour',era:ru?'Век парусов':'Age of sail',
        principles:[ru?'Общий путь выбирают сами герои.':'The heroes choose their shared path.'],
        peoples:ru?['Жители берега','Жители долины']:['Coastal people','Valley people'],
        origins:[{id:'origin-1',background:'ACOLYTE',life:ru?'Учился у смотрителя маяка.':'Studied with the lighthouse keeper.',example:ru?'Проницательность: понять сомнения смотрителя.':'Insight: understand the keeper doubts.'},
          {id:'origin-2',background:'SOLDIER',life:ru?'Помогал страже переправы.':'Helped the ferry watch.',example:ru?'Атлетика: поднять тяжёлый канат.':'Athletics: lift a heavy rope.'}]}}};
}
try {
  for(const locale of ['RU','EN'])for(const failure of [false,true]) {
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    try {
      const page=await context.newPage(),errors=[],requests=[],snapshots=[],result=proposal(locale);
      page.setDefaultTimeout(6000);page.on('pageerror',error=>errors.push(error.message));
      await page.route('**/*',async route=>{
        const url=new URL(route.request().url());assert.equal(url.origin,'http://voice-onboarding.test','No external request');
        if(url.pathname==='/api/architect/roles') {
          requests.push(route.request().postDataJSON());
          return route.fulfill({status:failure?503:200,contentType:'application/x-ndjson',
            body:failure?'':JSON.stringify({stage:'CONCEPT'})+'\n'+JSON.stringify({result})+'\n'});
        }
        if(url.pathname==='/') {
          let html=await readFile(new URL('campaign.html',files),'utf8');
          html=html.replace('<script type="module" src="/client/campaign.mjs"></script>',`<script type="module">
            import {creationForm} from '/client/campaign-forms.mjs';import {words} from '/client/campaign-words.mjs';
            const state={locale:${JSON.stringify(locale)},creation:{},edits:{}};
            const ctx={document,state,actions:document.querySelector('#campaign-actions'),t:key=>words[state.locale][key],
              client:{fetcher:window.fetch.bind(window)},send:(...args)=>window.sent.push(args)};
            window.sent=[];ctx.draw=()=>{const sheet=document.querySelector('#campaign-sheet');sheet.replaceChildren();
              ctx.actions.replaceChildren();ctx.actions.inert=false;creationForm(sheet,ctx);};ctx.draw();
          </script>`);
          return route.fulfill({body:html,contentType:'text/html'});
        }
        if(url.pathname.startsWith('/client/')) {
          const name=url.pathname.slice(8);assert.match(name,/^[a-zA-Z0-9._-]+$/);
          return route.fulfill({body:await readFile(new URL(name,files)),contentType:name.endsWith('.css')?'text/css':'text/javascript'});
        }
        return route.fulfill({status:204});
      });
      await page.goto('http://voice-onboarding.test/');
      assert.equal(await page.locator('[name=count]').isVisible(),false,'Hidden legacy select stays hidden');
      const choose=()=>chooseVoicePair(page,locale,async label=>{
        assert.deepEqual(await page.evaluate(()=>window.sent),[],'World and hero selection cannot create a campaign');snapshots.push(label);
      });
      if(failure) {
        await assert.rejects(choose(),{code:'ERR_ASSERTION'});
        assert.deepEqual(await page.evaluate(()=>window.sent),[]);
        assert.equal(await page.locator('[data-setup-actions=review] button[type=submit]').count(),0);
      } else {
        const world=await choose();assert.deepEqual(snapshots,['architect-world','party-review']);
        assert.equal(await world.submit.isVisible(),true);assert.equal(await page.locator('[name=count]').inputValue(),'2');
        assert.deepEqual(world.events.at(-1).result,result);
        await world.submit.click();
        const sent=await page.evaluate(()=>window.sent);assert.equal(sent.length,1);assert.equal(sent[0][0],'CREATE');
        const command=commandFor(null,'CREATE',sent[0][1],'p1','a'.repeat(32));
        assert.deepEqual(command.input.worldTerms,result.worldTerms,'Accepted lore, portraits and origins retain exact data');
        assert.equal(command.input.premise,endingPremise(locale));
        assert.deepEqual(command.input.heroes.map(hero=>[hero.seat,hero.character,hero.basis]),
          [['p1',locale==='RU'?'Рада':'Rada','SORCERER'],['p2',locale==='RU'?'Марк':'Mark','FIGHTER']]);
        for(const hero of command.input.heroes){assert.ok(hero.originId);assert.ok(hero.heritage);assert.ok(hero.skin);}
      }
      assert.equal(requests.length,1);assert.equal(requests[0].premise,endingPremise(locale));assert.equal(requests[0].locale,locale);
      assert.deepEqual(errors,[]);results.push({locale,failure,passed:true});
    } finally {await context.close();}
  }
  console.log(JSON.stringify({engine,results,boundary:'Synthetic Architect and production wizard only; no live speech or physical-phone acceptance.'},null,2));
} finally {await browser.close();}
