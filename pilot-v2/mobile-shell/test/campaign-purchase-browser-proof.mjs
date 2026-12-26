// Synthetic browser verification; Kotlin integration and human acceptance are separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const output=process.env.PURCHASE_PROOF_DIR;
if(!output)throw Error('PURCHASE_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const company={starter:'p1',premise:'Fixture',heroes:[{seat:'p1',character:'Hero One',basis:'FIGHTER'},{seat:'p2',character:'Hero Two',basis:'ROGUE'}]};
const world={place:'Port',person:'Keeper',need:'Need',opening:'Opening',central:'Opportunity',side:'Side'};
const options=[{id:'weapon:dagger',finesse:true},{id:'weapon:mace',finesse:false}];
const play=(revision,seat='p1')=>({phase:'PLAY',revision,seat,company,world,recent:[],decisions:{},weaponOptions:options,equippedWeapon:null});
const startingGold={classCp:15500,backgroundCp:5000};
const offer={kind:'BUY',person:'Keeper',seller:'resident:opening',weapon:'weapon:dagger',priceCp:200};
const scores={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8};
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
try{
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915},{width:1440,height:900},{width:1920,height:1080}]){
    const context=await browser.newContext({viewport,hasTouch:viewport.width<900}),page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let current={...play(2),startingGold};
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://purchase.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign'){
        const body=route.request().postDataJSON();if(body.verb){
          sent.push(body);const revision=current.revision+1;
          if(body.verb==='SHEET')current={...play(revision),sheet:{...body.input},purseCp:20500,activity:offer,
            pending:{seat:'p1',kind:'FREE',thread:null,words:'Куплю этот кинжал. '.repeat(24)}};
          else if(body.verb==='CANCEL')current={...play(revision),sheet:sent.find(item=>item.verb==='SHEET').input,purseCp:199,activity:offer};
          else if(body.verb==='CONFIRM')current={phase:'HANDOFF',revision,seat:'p2'};
          else throw Error('Unexpected synthetic command '+body.verb);
        }
        return route.fulfill({json:{status:200,view:current}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);await route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://purchase.test/');await page.locator('[name=classGold]').waitFor();if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    assert.equal(await page.locator('[name=classGold]').isChecked(),false);assert.equal(await page.locator('[name=backgroundGold]').isChecked(),false);
    await page.locator('[name=armor]').selectOption('LEATHER');assert.equal(await page.locator('[name=classGold]').isDisabled(),true);
    await page.locator('[name=armor]').selectOption('');await page.locator('[name=shield]').check();assert.equal(await page.locator('[name=classGold]').isDisabled(),true);
    await page.locator('[name=shield]').uncheck();await page.locator('[name=weapon]').selectOption('weapon:dagger');assert.equal(await page.locator('[name=classGold]').isDisabled(),true);
    await page.locator('[name=weapon]').selectOption('');await page.locator('[name=classGold]').check();
    for(const key of ['armor','weapon','shield'])assert.equal(await page.locator(`[name=${key}]`).isDisabled(),true);
    await page.locator('[name=backgroundGold]').check();await page.locator('#lang').click();await page.locator('#lang').click();
    assert.equal(await page.locator('[name=classGold]').isChecked(),true);assert.equal(sent.length,0);
    for(const [key,value]of Object.entries(scores))await page.locator(`[name=${key}]`).fill(String(value));
    await page.locator('[name=background]').selectOption('SOLDIER');for(const key of ['ATHLETICS','PERCEPTION'])await page.locator(`[name=classSkills][value=${key}]`).check();
    await page.locator('[name=defense]').selectOption('STANDARD');await page.locator('[name=order]').selectOption('NONE');
    await page.getByRole('button',{name:t.saveSheet,exact:true}).click();await page.getByRole('button',{name:t.confirmBuy,exact:true}).waitFor();
    assert.equal(sent.length,1);assert.equal(sent[0].input.classGold,true);assert.equal(sent[0].input.backgroundGold,true);assert.equal(Object.hasOwn(sent[0].input,'weapon'),false);
    const text=await page.locator('#campaign-sheet').textContent();for(const value of [t.priceCp,'200','20300','Keeper',t.buyHelp])assert.ok(text.includes(value),value);
    assert.equal(await page.locator('[name=classGold]').count(),0);assert.equal(await page.locator('[name=words]').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    const buy=page.getByRole('button',{name:t.confirmBuy,exact:true});await buy.scrollIntoViewIfNeeded();const box=await buy.boundingBox();assert.ok(box.width>40&&box.height>=40);
    const sheetBox=await page.locator('#campaign-sheet').boundingBox();
    const drawer=await page.locator('#campaign-actions').boundingBox();
    const priceBox=await page.getByText('200',{exact:true}).first().boundingBox();
    assert.ok(priceBox.y>=sheetBox.y && priceBox.y+priceBox.height<=drawer.y,'Price visible before a tap');
    if(viewport.width<900)assert.ok(priceBox.x>=viewport.width*.23,'Price clears the illustrated bookmark');
    assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-buy.png',fullPage:true});
    await page.getByRole('button',{name:t.cancel,exact:true}).click();await page.getByText(t.insufficientFunds,{exact:true}).waitFor();
    assert.deepEqual(sent.at(-1).input,{});assert.equal(await buy.isDisabled(),true);const count=sent.length;
    await buy.evaluate(button=>button.dispatchEvent(new MouseEvent('click',{bubbles:true})));assert.equal(sent.length,count);
    current={...play(current.revision+1),sheet:sent[0].input,purseCp:500,activity:offer};await page.reload();await buy.waitFor();assert.equal(sent.length,count);
    await buy.click();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    assert.deepEqual(sent.at(-1).input,{seller:'resident:opening',weapon:'weapon:dagger',priceCp:200});
    assert.equal(await page.locator('#stage input,#stage select,#stage textarea').count(),0);
    for(const value of [t.priceCp,t.purseCp,t.remainingCp,'Keeper'])assert.equal((await page.locator('#stage').textContent()).includes(value),false);
    for(const priceCp of [0,-1]){
      current={...play(current.revision+1),sheet:sent[0].input,purseCp:500,activity:{...offer,priceCp}};await page.reload();
      await page.getByText(t.unknown,{exact:true}).waitFor();assert.equal(await buy.count(),0);
    }
    assert.deepEqual(errors,[]);cases.push({locale,viewport,commands:sent.length,startingGold:true,strictPrice:true,handoffPrivacy:true,horizontalOverflow:false,consoleErrors:0});
    await context.close();
  }
  await writeFile(output+'/mobile-purchase-browser.json',JSON.stringify({kind:'synthetic_browser_fixture',cases},null,2));
  console.log(JSON.stringify({cases:cases.length,kind:'synthetic_browser_fixture',status:'PASS'}));
}finally{await browser.close();}
