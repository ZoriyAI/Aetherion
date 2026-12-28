// Rendered isolated client fixture evidence; server integration and owner acceptance are separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const output=process.env.ABILITY_PROOF_OUTPUT || '/tmp/aetherion-ability-browser-proof';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox','--no-proxy-server']});
const classes=['BARBARIAN','BARD','CLERIC','DRUID','FIGHTER','MONK','PALADIN','RANGER','ROGUE','SORCERER','WARLOCK','WIZARD'];
const cases=[];
try {
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915}]) {
    const context=await browser.newContext({viewport,hasTouch:true}),page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('http://pilot.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/')return route.fulfill({contentType:'text/html',body:(await readFile(new URL('campaign.html',files),'utf8')).replace('<script type="module" src="/client/campaign.mjs"></script>','').replace('<script src="/client/campaign-boot-locale.mjs"></script>','')});
      if(path==='/favicon.ico'||path.includes('/aetherion-app-'))return route.fulfill({status:204});
      const url=path.startsWith('/client/')?new URL(path.slice(8),files):path.endsWith('.mjs')?new URL(path.slice(1),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);
      return route.fulfill({body:await readFile(url),contentType:{css:'text/css',mjs:'text/javascript',png:'image/png',jpg:'image/jpeg',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://pilot.test/');
    for(const basis of classes) {
      await page.evaluate(async ({basis,locale})=>{
        const {characterSheet}=await import('/campaign-sheet.mjs'),{words}=await import('/campaign-words.mjs');
        const parent=document.querySelector('#campaign-sheet');parent.replaceChildren();
        window.sent=[];window.values={};window.state={locale,sheets:{p1:window.values}};
        const view={seat:'p1',company:{heroes:[{seat:'p1',basis}]},weaponOptions:[{id:'weapon:dagger',finesse:true}]};
        window.render=()=>{parent.replaceChildren();characterSheet(parent,{document,state:window.state,client:{view},t:key=>words[window.state.locale][key],send:(verb,input)=>window.sent.push({verb,input})});};
        window.render();
      },{basis,locale});
      assert.equal(await page.locator('input[type=number]').count(),0);
      assert.equal(await page.locator('[data-accept-ready-sheet]').textContent(),locale==='RU'?'Принять готовый лист':'Accept ready sheet');
      const readyBounds=await page.locator('[data-accept-ready-sheet]').boundingBox();assert.ok(readyBounds.y+readyBounds.height<=viewport.height);
      assert.equal(await page.locator('select[name=strength]').count(),1);
      assert.equal(await page.evaluate(()=>document.querySelector('form').reportValidity()),true);
      assert.equal(await page.locator('[name=weaponAbility]').inputValue(),basis==='BARBARIAN'||basis==='CLERIC'||basis==='FIGHTER'||basis==='PALADIN'?'STR':'DEX');
      const before=await page.evaluate(()=>[...values.abilityDraft.base]);
      await page.locator('[name=strength]').selectOption(String(before[1]));
      const swapped=await page.evaluate(()=>[...values.abilityDraft.base]);
      assert.equal(await page.locator('[data-accept-ready-sheet]').textContent(),locale==='RU'?'Принять лист':'Accept sheet');
      assert.equal(swapped[0],before[1]);assert.equal(swapped[1],before[0]);
      await page.locator('[name=abilityBonusMode]').selectOption('THREE_ONES');
      await page.locator('[name=background]').selectOption('CRIMINAL');
      await page.locator('[name=abilityBonusMode]').selectOption('THREE_ONES');
      await page.evaluate(()=>{state.locale=state.locale==='RU'?'EN':'RU';render();});
      assert.deepEqual(await page.evaluate(()=>values.abilityDraft.base),swapped);
      await page.locator('[data-ability-reset]').click();
      assert.deepEqual(await page.evaluate(()=>values.abilityDraft.base),before);
      assert.equal(await page.locator('[name=background]').inputValue(),'CRIMINAL');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      const buttons=await page.locator('[data-ability-reset]').evaluate(el=>({height:el.getBoundingClientRect().height,width:el.getBoundingClientRect().width}));
      assert.ok(buttons.height>=44);
      await page.locator('[data-accept-ready-sheet]').click();
      assert.equal(await page.evaluate(()=>sent.length),1);
      assert.deepEqual(await page.evaluate(()=>sent[0].input.standardArray),before);
      assert.ok(await page.evaluate(()=>Object.values(sent[0].input).every(value=>value!==10000)));
      if(basis==='WIZARD')await page.evaluate((locale)=>{state.locale=locale;render();document.querySelector('#campaign-sheet').scrollTop=0;},locale);
      if(basis==='WIZARD')await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'.png',fullPage:true});
      await page.locator('[data-point-buy] summary').click();
      await page.locator('[data-point-buy-activate]').click();
      assert.equal(await page.evaluate(()=>values.abilityDraft.generation),'POINT_BUY');
      const keys=['strength','dexterity','constitution','intelligence','wisdom','charisma'];
      const high=before.indexOf(15),low=before.indexOf(8);
      assert.equal(await page.locator(`[name=${keys[low]}] option[value="9"]`).evaluate(option=>option.disabled),true);
      await page.locator(`[name=${keys[high]}]`).selectOption('14');
      assert.equal(await page.evaluate(()=>document.querySelector('form').reportValidity()),false);
      await page.locator('[data-accept-ready-sheet]').click();
      assert.equal(await page.evaluate(()=>sent.length),1);
      await page.locator(`[name=${keys[low]}]`).selectOption('10');
      assert.equal(await page.evaluate(()=>document.querySelector('form').reportValidity()),true);
      await page.locator('[data-accept-ready-sheet]').click();
      const pointInput=await page.evaluate(()=>sent[1].input);
      const expectedBase=[...before];expectedBase[high]=14;expectedBase[low]=10;
      assert.deepEqual(pointInput.pointBuy,expectedBase);assert.equal(Object.hasOwn(pointInput,'standardArray'),false);
      if(basis==='WIZARD') {await page.locator('[data-point-buy] summary').scrollIntoViewIfNeeded();await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-point-buy.png',fullPage:true});}
      await page.locator('[data-ability-reset]').click();
      assert.equal(await page.evaluate(()=>values.abilityDraft.generation),'STANDARD');
      assert.deepEqual(await page.evaluate(()=>values.abilityDraft.base),before);
      cases.push({locale,viewport,basis,ready:true,swap:true,bonus:true,reset:true,submit:true,pointBuy:true,underSpendRejected:true});
    }
    assert.deepEqual(errors,[]);await context.close();
  }
  await writeFile(output+'/results.json',JSON.stringify(cases,null,2));console.log(JSON.stringify({cases:cases.length,output}));
} finally {await browser.close();}
