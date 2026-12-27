// Synthetic browser evidence; Kotlin integration and human acceptance are separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const output=process.env.HIRE_PROOF_DIR;
if(!output)throw Error('HIRE_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const gameId='b'.repeat(32),contact='service:'+'c'.repeat(32);
const company={starter:'p1',premise:'Fixture',heroes:[{seat:'p1',character:'Hero One',basis:'FIGHTER'},{seat:'p2',character:'Hero Two',basis:'ROGUE'}]};
const world={place:'Port',person:'Keeper',need:'Need',opening:'Opening',central:'Opportunity',side:'Side'};
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const play=(revision,seat='p1')=>({phase:'PLAY',revision,seat,company,world,sheet,recent:[],decisions:{}});
const offer=(rate='SKILLED')=>({kind:'HIRE',contact,witness:'Private recommender',person:'Private provider',work:'Pilot the boat',asset:rate==='UNTRAINED'?'':'Private river boat',rate,priceCp:{SKILLED:200,UNTRAINED:20,FAVOR:0}[rate]});
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
try{
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915},{width:1440,height:900},{width:1920,height:1080}]){
    const context=await browser.newContext({viewport,hasTouch:viewport.width<900}),page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let current={...play(4),purseCp:500,activity:offer()},release;
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://hire.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign'){
        const body=route.request().postDataJSON();
        if(body.verb){
          sent.push(body);const revision=current.revision+1;
          if(body.verb==='CONFIRM'){
            await new Promise(resolve=>{release=resolve;});
            current={phase:'HANDOFF',revision,seat:'p2'};
          }else if(body.verb==='CANCEL')current={...play(revision),purseCp:current.purseCp};
          else if(body.verb==='REVEAL')current=play(revision,'p2');
          else throw Error('Unexpected synthetic command '+body.verb);
        }
        return route.fulfill({json:{status:200,view:current,gameId}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);await route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://hire.test/');await page.getByRole('button',{name:words.RU.confirmHire,exact:true}).waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const confirm=()=>page.getByRole('button',{name:t.confirmHire,exact:true});
    const text=await page.locator('#campaign-sheet').textContent();
    for(const value of ['Private recommender','Private provider','Pilot the boat','Private river boat',t.HIRE_SKILLED,t.hirePriceCp,t.hireDay,t.hireAssetHelp,t.hirePrivate,'200','300'])assert.ok(text.includes(value),value);
    assert.equal(sent.length,0);assert.equal(await page.locator('[name=words],[name=next]').count(),0);
    await page.locator('#lang').click();await page.locator('#lang').click();assert.equal(sent.length,0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    await confirm().scrollIntoViewIfNeeded();const box=await confirm().boundingBox();assert.ok(box.width>40&&box.height>=40);
    const sheetBox=await page.locator('#campaign-sheet').boundingBox(),drawer=await page.locator('#campaign-actions').boundingBox();
    const priceBox=await page.getByText('200',{exact:true}).first().boundingBox();
    assert.ok(priceBox.y>=sheetBox.y&&priceBox.y+priceBox.height<=drawer.y,'Price visible before decision');
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-hire.png',fullPage:true});
    await page.getByRole('button',{name:t.cancel,exact:true}).click();await page.locator('[name=words]').waitFor();
    assert.deepEqual(sent.at(-1).input,{});assert.equal(current.purseCp,500);
    current={...play(current.revision+1),purseCp:199,activity:offer()};await page.reload();await confirm().waitFor();
    assert.equal(await confirm().isDisabled(),true);const count=sent.length;
    await confirm().evaluate(button=>button.dispatchEvent(new MouseEvent('click',{bubbles:true})));assert.equal(sent.length,count);
    current={...play(current.revision+1),purseCp:500,activity:offer('UNTRAINED')};await page.reload();await confirm().waitFor();
    assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.HIRE_UNTRAINED));await confirm().click();
    await page.waitForFunction(()=>document.getElementById('stage').getAttribute('aria-busy')==='true');
    assert.ok((await page.locator('#campaign-sheet').textContent()).includes('Private provider'));
    assert.equal(await page.locator('#lang').isDisabled(),true);assert.equal(await confirm().isDisabled(),true);
    await confirm().evaluate(button=>button.dispatchEvent(new MouseEvent('click',{bubbles:true})));assert.equal(sent.length,count+1);
    assert.deepEqual(sent.at(-1).input,{contact,priceCp:20});release();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    const privateValues=['Private recommender','Private provider','Pilot the boat','Private river boat',t.hirePriceCp,t.hireDay,t.hirePrivate];
    for(const value of privateValues)assert.equal((await page.locator('#stage').textContent()).includes(value),false,value);
    assert.equal(await page.locator('#stage input,#stage select,#stage textarea').count(),0);
    await page.reload();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    for(const value of privateValues)assert.equal((await page.locator('#stage').textContent()).includes(value),false,value);
    await page.getByRole('button',{name:t.reveal,exact:true}).click();await page.locator('[name=words]').waitFor();
    for(const value of privateValues)assert.equal((await page.locator('#stage').textContent()).includes(value),false,value);
    current={...play(current.revision+1),activity:{...offer('FAVOR'),asset:''}};await page.reload();
    const favor=page.getByRole('button',{name:t.confirmFavor,exact:true});await favor.waitFor();
    assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.hireFavorHelp));
    for(const key of ['purseCp','remainingCp','hireAssetHelp'])assert.equal((await page.locator('#campaign-sheet').textContent()).includes(t[key]),false,key);
    await favor.click();await page.waitForFunction(()=>document.getElementById('stage').getAttribute('aria-busy')==='true');
    assert.deepEqual(sent.at(-1).input,{contact,priceCp:0});release();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    assert.deepEqual(errors,[]);cases.push({locale,viewport,commands:sent.length,cancel:true,noFunds:true,untrained:true,favorNoPurse:true,pendingDuplicate:true,handoffReloadAndRevealPrivacy:true,horizontalOverflow:false,consoleErrors:0});
    await context.close();
  }
  await writeFile(output+'/mobile-hire-browser.json',JSON.stringify({kind:'synthetic_browser_fixture',cases},null,2));
  console.log(JSON.stringify({cases:cases.length,kind:'synthetic_browser_fixture',status:'PASS'}));
}finally{await browser.close();}
