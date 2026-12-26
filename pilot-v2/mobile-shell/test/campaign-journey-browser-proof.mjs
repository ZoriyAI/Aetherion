// Synthetic browser proof of production UI. Kotlin integration and human acceptance remain separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const output=process.env.JOURNEY_PROOF_DIR;
if(!output)throw Error('JOURNEY_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const company={starter:'p1',premise:'Fixture',heroes:[{seat:'p1',character:'Hero One',basis:'FIGHTER'},{seat:'p2',character:'Hero Two',basis:'ROGUE'}]};
const world={place:'Harbor',person:'Keeper',need:'Need',opening:'Opening',central:'Opportunity',side:'Side'};
const play=(revision,seat='p1')=>({phase:'PLAY',revision,seat,company,world,recent:[],decisions:{}});
const activity={kind:'WALK',from:'Harbor',to:'Orchard',feet:900,minutes:3,starter:'p1',returning:false};
const pending={seat:'p1',kind:'FREE',words:'Help gather the fallen parcels.'};
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
try {
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915},{width:1440,height:900},{width:1920,height:1080}]){
    const context=await browser.newContext({viewport,hasTouch:viewport.width<900}),page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let current={...play(4),activity,pending},phase='start';
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://journey.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign'){
        const body=route.request().postDataJSON();
        if(body.verb){
          sent.push(body);assert.deepEqual(body.input,{});const revision=current.revision+1;
          if(body.verb==='CONFIRM'&&phase==='start'){phase='vote';current={phase:'HANDOFF',revision,seat:'p2'};}
          else if(body.verb==='REVEAL'&&phase==='vote'){phase='revealed';current={...play(revision,'p2'),activity,pending:null};}
          else if(body.verb==='CANCEL'&&phase==='revealed'){phase='return';current={phase:'HANDOFF',revision,seat:'p1'};}
          else if(body.verb==='REVEAL'&&phase==='return'){phase='aid';current={...play(revision),pending,activity:{kind:'AID',person:'Keeper',recipient:'resident:opening',words:pending.words}};}
          else if(body.verb==='CANCEL'&&phase==='aid'){phase='done';current=play(revision);}
          else throw Error('Unexpected synthetic command '+body.verb);
        }
        return route.fulfill({json:{status:200,view:current}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);await route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://journey.test/');await page.getByRole('button',{name:words.RU.confirmWalk,exact:true}).waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    assert.equal(sent.length,0);
    for(const text of ['Harbor','Orchard','900','3','Hero One',t.walkConsent,t.walkHelp])assert.ok((await page.locator('#campaign-sheet').textContent()).includes(text),text);
    const confirm=page.getByRole('button',{name:t.confirmWalk,exact:true});await confirm.scrollIntoViewIfNeeded();
    const bounds=await confirm.boundingBox();assert.ok(bounds.height>=48&&bounds.width>=44);
    assert.equal(await page.locator('[name=speed],[name=words],[name=next]').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-walk.png',fullPage:true});
    await confirm.click();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    await page.reload();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    for(const text of ['Orchard','Harbor','Hero One','900'])assert.equal((await page.locator('#stage').textContent()).includes(text),false);
    assert.equal(await page.locator('#stage input,#stage select,#stage textarea').count(),0);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-handoff.png',fullPage:true});
    await page.getByRole('button',{name:t.reveal,exact:true}).click();await confirm.waitFor();
    assert.equal(current.pending,null);assert.equal(await page.locator('#campaign-actions button').count(),2);
    assert.equal((await page.locator('#stage').textContent()).includes('Help gather'),false);
    await page.getByRole('button',{name:t.declineWalk,exact:true}).click();await page.getByRole('button',{name:t.reveal,exact:true}).click();
    await page.getByRole('button',{name:t.confirmAid,exact:true}).waitFor();
    for(const text of ['Keeper',pending.words,t.aidHelp,t.aidAdvice])assert.ok((await page.locator('#campaign-sheet').textContent()).includes(text),text);
    assert.equal((await page.locator('#stage').textContent()).includes('resident:opening'),false);
    const aid=page.getByRole('button',{name:t.confirmAid,exact:true});await aid.scrollIntoViewIfNeeded();assert.ok((await aid.boundingBox()).height>=48);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-aid.png',fullPage:true});
    await page.getByRole('button',{name:t.declineAid,exact:true}).click();await page.getByRole('button',{name:t.CONTINUE,exact:true}).waitFor();
    assert.deepEqual(sent.map(body=>body.verb),['CONFIRM','REVEAL','CANCEL','REVEAL','CANCEL']);assert.deepEqual(errors,[]);
    cases.push({locale,viewport,kind:'synthetic_browser_fixture',commands:sent.length,pendingNullVote:true,refusal:true,reloadHandoff:true,consoleErrors:0});
    await context.close();
  }
  await writeFile(output+'/mobile-journey-browser.json',JSON.stringify({kind:'synthetic_browser_fixture',cases},null,2));
  console.log(JSON.stringify({cases:cases.length,status:'PASS',kind:'synthetic_browser_fixture'}));
}finally{await browser.close();}
