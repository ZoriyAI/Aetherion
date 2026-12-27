// Synthetic browser evidence only. Kotlin integration and human acceptance remain separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const output=process.env.WORK_PROOF_DIR;
if(!output)throw Error('WORK_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const gameId='b'.repeat(32),hire='hire:'+'c'.repeat(32);
const company={starter:'p1',premise:'Fixture',heroes:[{seat:'p1',character:'Hero One',basis:'FIGHTER'},{seat:'p2',character:'Hero Two',basis:'ROGUE'}]};
const world={place:'Port',person:'Keeper',need:'Need',opening:'Opening',central:'Opportunity',side:'Side'};
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const play=(revision,seat='p1')=>({phase:'PLAY',revision,seat,company,world,sheet,recent:[],decisions:{}});
const offer=()=>({kind:'WORK',hire,person:'Private provider',work:'Arrange records',recipient:'resident:opening',beneficiary:'Keeper',words:'Private intention: arrange the keeper records.',minutes:10});
const working=revision=>({...play(revision),activity:offer(),pending:{seat:'p1',kind:'FREE',words:offer().words}});
const lastHire={person:'Private provider',work:'Arrange records',priceCp:200,remainingMinutes:1400};
const receipt=(status='RUNNING')=>({person:offer().person,work:offer().work,beneficiary:offer().beneficiary,status,remainingMinutes:status==='RUNNING'?10:0});
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
try{
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915},{width:1440,height:900},{width:1920,height:1080}]){
    const context=await browser.newContext({viewport,hasTouch:viewport.width<900}),page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let current=working(4),release;
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://work.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign'){
        const body=route.request().postDataJSON();
        if(body.verb){
          sent.push(body);const revision=current.revision+1;
          if(body.verb==='CONFIRM'){
            await new Promise(resolve=>{release=resolve;});
            current={...play(revision),lastWork:receipt(),lastHire};
          }else if(body.verb==='CANCEL')current={...play(revision),lastHire};
          else if(body.verb==='CONTINUE')current={...current,revision};
          else if(body.verb==='PASS')current={phase:'HANDOFF',revision,seat:'p2'};
          else if(body.verb==='REVEAL')current=play(revision,'p2');
          else throw Error('Unexpected fixture command '+body.verb);
        }
        return route.fulfill({json:{status:200,view:current,gameId}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);await route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://work.test/');await page.getByRole('button',{name:words.RU.confirmWork,exact:true}).waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const confirm=()=>page.getByRole('button',{name:t.confirmWork,exact:true});
    const content=await page.locator('#campaign-sheet').textContent();
    for(const value of [offer().person,offer().work,offer().beneficiary,offer().words,'10',t.workMinutes,t.workHelp,t.workPrivate])assert.ok(content.includes(value),value);
    assert.equal(await page.locator('[name=words],[name=next]').count(),0);assert.equal(sent.length,0);
    await page.locator('#lang').click();await page.locator('#lang').click();await page.reload();await confirm().waitFor();assert.equal(sent.length,0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    await confirm().scrollIntoViewIfNeeded();const box=await confirm().boundingBox();assert.ok(box.width>40&&box.height>=40);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-work.png',fullPage:true});
    await page.getByRole('button',{name:t.declineWork,exact:true}).click();await page.locator('[name=words]').waitFor();
    assert.equal(sent.at(-1).verb,'CANCEL');assert.deepEqual(sent.at(-1).input,{});assert.equal(current.lastWork,undefined);assert.deepEqual(current.lastHire,lastHire);
    current=working(current.revision+1);await page.reload();await confirm().waitFor();
    await page.getByRole('button',{name:t.CONTINUE,exact:true}).click();await confirm().waitFor();
    assert.equal(sent.at(-1).verb,'CONTINUE');assert.deepEqual(sent.at(-1).input,{});assert.deepEqual(current.activity,offer());
    const stale={operation:'a'.repeat(32),gameId,expected:current.revision,seat:'p1',verb:'CONFIRM',input:{hire,recipient:'resident:second',minutes:10}};
    await page.evaluate(value=>sessionStorage.setItem('p2campaignOperation',JSON.stringify(value)),stale);
    const count=sent.length;await page.reload();await confirm().waitFor();assert.equal(sent.length,count);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('p2campaignOperation')),'null');
    await confirm().click();await page.waitForFunction(()=>document.getElementById('stage').getAttribute('aria-busy')==='true');
    assert.ok((await page.locator('#campaign-sheet').textContent()).includes(offer().words));
    assert.equal(await confirm().isDisabled(),true);assert.equal(await page.locator('#lang').isDisabled(),true);
    await confirm().evaluate(button=>button.dispatchEvent(new MouseEvent('click',{bubbles:true})));
    assert.equal(sent.length,count+1);assert.deepEqual(sent.at(-1).input,{hire,recipient:'resident:opening',minutes:10});
    release();await page.locator('[name=next]').waitFor();
    const receiptTitle=page.locator('#service-record summary');
    const beforeRead=sent.length;
    assert.ok((await receiptTitle.innerText()).includes('10 '+t.workUnit));
    await page.context().setOffline(true);
    await receiptTitle.click();
    assert.ok((await page.locator('#service-record').innerText()).includes('Private provider'));
    assert.equal(sent.length,beforeRead);
    await page.context().setOffline(false);
    for(const value of [t.lastWork,t.WORK_RUNNING,t.workLeft,t.lastHire,t.paidCp,offer().person,offer().beneficiary])assert.ok((await page.locator('#campaign-sheet').textContent()).includes(value),value);
    await page.reload();await page.locator('[name=next]').waitFor();assert.equal(sent.length,count+1);
    for(const status of ['DONE','INTERRUPTED']){
      current={...play(current.revision+1),lastWork:receipt(status),lastHire};await page.reload();await page.locator('[name=next]').waitFor();
      assert.equal(await receiptTitle.innerText(),t['WORK_'+status]);
      assert.equal((await page.locator('#campaign-sheet').textContent()).includes(t.workLeft),false);
    }
    await page.locator('[name=next]').selectOption('p2');await page.getByRole('button',{name:t.pass,exact:true}).click();
    const reveal=()=>page.getByRole('button',{name:t.reveal,exact:true});await reveal().waitFor();
    for(const value of [offer().person,offer().work,offer().words,t.lastWork,t.lastHire,t.workHelp])assert.equal((await page.locator('#stage').textContent()).includes(value),false,value);
    await page.reload();await reveal().waitFor();assert.equal(await page.locator('#stage input,#stage select,#stage textarea').count(),0);
    await reveal().click();await page.locator('[name=words]').waitFor();
    for(const value of [offer().person,offer().work,offer().words,t.lastWork,t.lastHire])assert.equal((await page.locator('#stage').textContent()).includes(value),false,value);
    for(const kind of ['ASK','RULE','ANSWER']){
      current={...play(current.revision+1),pending:{seat:'p1',kind:'FREE',words:offer().words},answer:{kind,reply:'Fixture refusal or clarification: no work accepted.',development:''}};
      await page.reload();await page.getByText(current.answer.reply,{exact:true}).waitFor();assert.equal(await confirm().count(),0);
    }
    assert.deepEqual(errors,[]);cases.push({locale,viewport,commands:sent.length,noAutomaticSend:true,decline:true,continue:true,staleRecipient:true,exactConfirmation:true,delayedDuplicate:true,privateLifecycle:true,offlineReceiptNoCall:true,handoffReloadReveal:true,refusalClarificationRule:true,horizontalOverflow:false,consoleErrors:0});
    await context.close();
  }
  await writeFile(output+'/mobile-work-browser.json',JSON.stringify({kind:'synthetic_browser_fixture',cases},null,2));
  console.log(JSON.stringify({cases:cases.length,kind:'synthetic_browser_fixture',status:'PASS'}));
}finally{await browser.close();}
