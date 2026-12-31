// Synthetic browser proof of production UI. Kotlin integration and human acceptance remain separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
import {verifyCampaignPalette} from './fixtures/campaign-palette-proof.mjs';
const engines=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const engine=process.env.PLAYWRIGHT_BROWSER || 'chromium';
assert.ok(['chromium','webkit'].includes(engine),'PLAYWRIGHT_BROWSER must be chromium or webkit');
const output=process.env.JOURNEY_PROOF_DIR;
if(!output)throw Error('JOURNEY_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
// Fixture language is explicit. Production preserves every player-authored identity unchanged.
const fixture=locale=>locale==='RU'?{
  company:{starter:'p1',premise:'Проверочная история',heroes:[{seat:'p1',character:'Дарья',basis:'FIGHTER'},{seat:'p2',character:'Мирослав',basis:'ROGUE'}]},
  world:{place:'Пристань',person:'Хранитель',need:'Нужна помощь',opening:'У ворот',central:'Помочь соседям',side:'Осмотреться'},
  to:'Яблоневый сад',words:'Помогаю собрать упавшие посылки.',
}:{
  company:{starter:'p1',premise:'Fixture',heroes:[{seat:'p1',character:'Hero One',basis:'FIGHTER'},{seat:'p2',character:'Hero Two',basis:'ROGUE'}]},
  world:{place:'Harbor',person:'Keeper',need:'Need',opening:'Opening',central:'Opportunity',side:'Side'},
  to:'Orchard',words:'Help gather the fallen parcels.',
};
const routes=[
  {pace:'SLOW',feet:300,minutes:1,seconds:30},
  {pace:'NORMAL',feet:1200,minutes:4,seconds:0},
  {pace:'FAST',feet:300,minutes:0,seconds:45},
  {pace:'FAST',feet:900,minutes:2,seconds:15},
];
const browser=await engines[engine].launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,...(engine==='chromium'?{args:['--no-proxy-server','--no-sandbox']}:{})});
const cases=[],palette=[];
try {
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915},{width:1440,height:900},{width:1920,height:1080}])for(const route of routes){
    const {company,world,to,words:pendingWords}=fixture(locale);
    const pending={seat:'p1',kind:'FREE',words:pendingWords};
    const play=(revision,seat='p1')=>({phase:'PLAY',revision,seat,company,world,recent:[],decisions:{}});
    const activity={kind:'WALK',from:world.place,to,...route,starter:'p1',returning:route.feet===900};
    const prefix=locale+'-'+viewport.width+'-'+route.pace+'-'+route.feet;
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
          else if(body.verb==='REVEAL'&&phase==='return'){phase='aid';current={...play(revision),pending,activity:{kind:'AID',person:world.person,recipient:'resident:opening',words:pending.words}};}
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
    const duration=route.minutes+':'+String(route.seconds).padStart(2,'0');
    const assertWalk=async()=>{
      for(const text of [world.place,to,String(route.feet),duration,company.heroes[0].character,t.walkPace,t['walkPace'+route.pace],t['walkEffect'+route.pace],t.walkScope,t.walkConsent,t.walkHelp,t[activity.returning?'walkReturn':'walkNew']])assert.ok((await page.locator('#campaign-sheet').textContent()).includes(text),text);
      assert.equal(await page.locator('.fact').filter({has:page.getByText(t.walkDuration,{exact:true})}).locator('p').textContent(),duration);
      assert.equal(await page.locator('#journey-effect').textContent(),t['walkEffect'+route.pace]);
      assert.equal(await page.locator('[name=pace],[name=seconds],[name=minutes],[name=speed],[name=words],[name=next]').count(),0);
      assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    };
    await assertWalk();
    if(route.pace==='SLOW')palette.push(await verifyCampaignPalette(page,output,prefix));
    const confirm=page.getByRole('button',{name:t.confirmWalk,exact:true});await confirm.scrollIntoViewIfNeeded();
    const bounds=await confirm.boundingBox();
    if(!bounds || bounds.height<48 || bounds.width<44){
      const computed=await confirm.evaluate(el=>{const style=getComputedStyle(el);return {minHeight:style.minHeight,minWidth:style.minWidth,padding:style.padding,fontSize:style.fontSize};});
      await page.screenshot({path:output+'/'+prefix+'-failed-bounds.png',fullPage:true});
      await writeFile(output+'/'+prefix+'-failed-bounds.json',JSON.stringify({engine,locale,viewport,bounds,computed},null,2));
    }
    assert.ok(bounds && bounds.height>=48&&bounds.width>=44,JSON.stringify({engine,locale,viewport,bounds}));
    assert.equal(await page.locator('[name=speed],[name=words],[name=next]').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    await page.screenshot({path:output+'/'+prefix+'-walk.png',fullPage:true});
    await confirm.click();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    await page.reload();await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    for(const text of [to,world.place,company.heroes[0].character,t['walkPace'+route.pace],t['walkEffect'+route.pace],t.walkScope])assert.equal((await page.locator('#stage').textContent()).includes(text),false);
    assert.equal(await page.locator('#stage input,#stage select,#stage textarea').count(),0);
    await page.screenshot({path:output+'/'+prefix+'-handoff.png',fullPage:true});
    await page.getByRole('button',{name:t.reveal,exact:true}).click();await confirm.waitFor();
    assert.equal(current.pending,null);assert.equal(current.seat,'p2');assert.equal(await page.locator('#campaign-actions button').count(),2);
    await assertWalk();
    await page.screenshot({path:output+'/'+prefix+'-second-vote.png',fullPage:true});
    assert.equal((await page.locator('#stage').textContent()).includes(pending.words),false);
    await page.getByRole('button',{name:t.declineWalk,exact:true}).click();await page.getByRole('button',{name:t.reveal,exact:true}).click();
    await page.getByRole('button',{name:t.confirmAid,exact:true}).waitFor();
    for(const text of [world.person,pending.words,t.aidHelp,t.aidAdvice])assert.ok((await page.locator('#campaign-sheet').textContent()).includes(text),text);
    assert.equal((await page.locator('#stage').textContent()).includes('resident:opening'),false);
    const aid=page.getByRole('button',{name:t.confirmAid,exact:true});await aid.scrollIntoViewIfNeeded();assert.ok((await aid.boundingBox()).height>=48);
    await page.screenshot({path:output+'/'+prefix+'-aid.png',fullPage:true});
    await page.getByRole('button',{name:t.declineAid,exact:true}).click();await page.getByRole('button',{name:t.CONTINUE,exact:true}).waitFor();
    assert.deepEqual(sent.map(body=>body.verb),['CONFIRM','REVEAL','CANCEL','REVEAL','CANCEL']);assert.deepEqual(errors,[]);
    cases.push({locale,viewport,engine,route,duration,secondParticipantSameCard:true,kind:'synthetic_browser_fixture',commands:sent.length,pendingNullVote:true,refusal:true,reloadHandoff:true,consoleErrors:0});
    await context.close();
  }
  await writeFile(output+'/mobile-journey-browser.json',JSON.stringify({kind:'synthetic_browser_fixture',engine,cases,palette},null,2));
  console.log(JSON.stringify({cases:cases.length,status:'PASS',kind:'synthetic_browser_fixture'}));
}finally{await browser.close();}
