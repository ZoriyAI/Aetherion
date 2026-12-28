// Production forms and styles in an intercepted browser; synthetic API, no live server.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox','--no-proxy-server']});
let checks=0;
try {
  for(const locale of ['RU','EN']) {
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage();
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.route('http://roster.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/') {
        let html=await readFile(new URL('campaign.html',files),'utf8');
        html=html.replace('<script type="module" src="/client/campaign.mjs"></script>',`<script type="module">
          import {creationForm} from '/client/campaign-forms.mjs';import {words} from '/client/campaign-words.mjs';
          const state={locale:'${locale}',creation:{},edits:{}};
          const ctx={document,state,t:key=>words[state.locale][key],client:{fetcher:()=>new Promise(resolve=>{window.fail=()=>resolve({ok:false,status:503});window.release=role=>resolve({ok:true,json:async()=>({roles:[role],mode:'model',sourceStatus:'offline'})});})},send:(...args)=>(window.sent??=[]).push(args)};
          ctx.draw=()=>{const sheet=document.querySelector('#campaign-sheet');sheet.replaceChildren();creationForm(sheet,ctx);};
          window.ctx=ctx;ctx.draw();
        </script>`);
        return route.fulfill({body:html,contentType:'text/html'});
      }
      if(path.startsWith('/client/')) {const url=new URL(path.slice(8),files);return route.fulfill({body:await readFile(url),contentType:path.endsWith('.css')?'text/css':'text/javascript'});}
      if(['/launch.css'].includes(path))return route.fulfill({body:await readFile(new URL(path.slice(1),assets)),contentType:'text/css'});
      return route.fulfill({status:204});
    });
    const manual=locale==='RU'?'Выбрать самостоятельно':'Choose for myself',explore=locale==='RU'?'Изучить мир и подобрать героев':'Explore the world and suggest heroes';
    await page.goto('http://roster.test/');await page.locator('[name=premise]').fill('A world of floating islands');await page.getByRole('button',{name:manual,exact:true}).click();
    await page.waitForTimeout(60);
    let location=await page.locator('.roster-choices').boundingBox();assert.ok(location.y>=0&&location.y<744,JSON.stringify(location));
    assert.equal(await page.evaluate(()=>['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)),false);checks++;
    await page.reload();await page.locator('[name=premise]').fill('A world of floating islands');await page.getByRole('button',{name:explore,exact:true}).click();
    await page.evaluate(()=>window.release({basis:'WIZARD',title:'Cloud Scholar',path:'Sky Library',hook:'Studies the sky.'}));await page.waitForTimeout(60);
    location=await page.locator('.roster-choices').boundingBox();assert.ok(location.y>=0&&location.y<744,JSON.stringify(location));checks++;
    await page.reload();await page.locator('[name=premise]').fill('A world of floating islands');await page.getByRole('button',{name:explore,exact:true}).click();
    await page.locator('[name=p1character]').fill('My Edited Name');
    const before=await page.locator('[name=p1character]').boundingBox();
    await page.evaluate(()=>window.release({basis:'WIZARD',title:'Cloud Scholar',path:'Sky Library',hook:'Studies the sky.'}));await page.waitForTimeout(60);
    assert.equal(await page.locator('[name=p1character]').inputValue(),'My Edited Name');assert.equal(await page.evaluate(()=>document.activeElement.name),'p1character');
    const after=await page.locator('[name=p1character]').boundingBox();assert.ok(Math.abs(after.y-before.y)<5,JSON.stringify({before,after}));checks++;
    await page.reload();await page.locator('[name=premise]').fill('Мир русских былин');await page.getByRole('button',{name:explore,exact:true}).click();
    assert.equal(await page.locator('button[type=submit]').isDisabled(),true);
    await page.evaluate(()=>window.release({basis:'BARD',title:'Architect First',path:'New Epic',hook:'Created for this world.'}));
    await page.waitForFunction(()=>window.ctx.state.creation.rosterModelReady);
    assert.equal(await page.locator('[name=p1role] option').nth(1).textContent(),'Architect First · New Epic');
    assert.equal(await page.locator('[name=p1skin]').inputValue(),'Architect First · New Epic');checks++;
    await page.reload();await page.locator('[name=premise]').fill('Мир русских былин');await page.getByRole('button',{name:explore,exact:true}).click();
    const necro=await page.locator('[name=p1role] option').evaluateAll(options=>options.find(option=>/Некромант|Necromancer/.test(option.textContent)).value);
    await page.locator('[name=p1role]').selectOption(necro);await page.locator('[name=p1skin]').fill('My own necromancer');
    assert.equal(await page.locator('[name=p1skin]').isVisible(),true);
    assert.equal(await page.locator('[name=p1skin]').evaluate(node=>node.tagName),'TEXTAREA');
    assert.equal(await page.locator('.roster-role-title').textContent(),'My own necromancer');
    assert.match(await page.locator('.roster-role-class').textContent(),locale==='RU'?/Волшебник/:/Wizard/);
    const selected=await page.locator('[name=p1role] option:checked').textContent();
    await page.locator('[name=p1role]').selectOption('');assert.equal(await page.locator('[name=p1skin]').inputValue(),'My own necromancer');
    assert.equal(await page.locator('.roster-role-title').textContent(),'My own necromancer');
    await page.locator('[name=p1role]').selectOption(necro);assert.equal(await page.locator('.roster-role-title').textContent(),selected);
    const full=await page.locator('.roster-role-title').evaluate(node=>({text:node.textContent,height:node.getBoundingClientRect().height,scroll:node.scrollWidth,width:node.clientWidth}));
    assert.ok(full.height>0&&full.scroll<=full.width+1,JSON.stringify(full));
    await page.locator('[name=p1skin]').fill('My own necromancer');checks++;
    await page.evaluate(()=>window.release({basis:'BARD',title:'Architect First',path:'New Epic',hook:'Created for this world.'}));
    await page.waitForFunction(()=>window.ctx.state.creation.rosterModelReady);
    assert.equal(await page.locator('[name=p1basis]').inputValue(),'WIZARD');assert.equal(await page.locator('[name=p1skin]').inputValue(),'My own necromancer');checks++;
    const retry=locale==='RU'?'Повторить подбор':'Retry suggestions';await page.getByRole('button',{name:retry,exact:true}).click();await page.evaluate(()=>window.fail());
    await page.waitForFunction(()=>document.querySelector('.roster-status')?.textContent.includes(window.ctx.state.locale==='RU'?'недоступен':'unavailable'));
    assert.equal(await page.locator('button[type=submit]').isDisabled(),true);assert.equal(await page.locator('[name=p1skin]').inputValue(),'My own necromancer');
    await page.getByRole('button',{name:manual,exact:true}).click();await page.locator('button[type=submit]').click();
    assert.equal(await page.evaluate(()=>window.sent[0][1].heroes[0].skin),'My own necromancer');checks++;
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
    await context.close();
  }
  console.log(JSON.stringify({status:'PASS',checks,locales:['RU','EN'],viewport:'390x844',kind:'production_forms_and_css_synthetic_browser_fixture',physicalIPhone:false}));
} finally {await browser.close();}
