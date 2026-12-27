// Production browser modules with isolated API fixtures; no Kotlin or human acceptance claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
import {offer,result,gameId} from './campaign-parley-mind-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const output=process.env.PARLEY_MIND_PROOF_DIR;
if(!output)throw Error('PARLEY_MIND_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
async function layout(page,control) {
  await control.scrollIntoViewIfNeeded();const bounds=await control.boundingBox();assert.ok(bounds.height>=48&&bounds.width>=44);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
  const description=await control.evaluate(el=>el.getAttribute('aria-describedby').split(' ').map(id=>document.getElementById(id)?.textContent));
  assert.equal(description.length,3);assert.ok(description.every(Boolean));
}
try {
  for(const locale of ['RU','EN']) for(const viewport of [{width:390,height:844},{width:412,height:915}]) {
    const context=await browser.newContext({viewport,hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let current=offer(),release=null;
    const person=locale==='RU'?'Страж':'Keeper',hero=locale==='RU'?'Воин':'Fighter';
    const original=locale==='RU'?'Предлагаю прекратить бой. <script>Только слова</script>':'Let us stop fighting. <script>Only words</script>';
    function names(view) {view.world.person=person;view.company.heroes[0].character=hero;if(view.parleyMind){view.parleyMind.person=person;view.parleyMind.words=original;}return view;}
    names(current);
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://parley-mind.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON();
        if(body.verb) {
          sent.push(body);assert.equal(body.expected,current.revision);assert.equal(body.seat,current.seat);assert.equal(body.gameId,gameId);
          if(body.verb==='CONTINUE') {assert.deepEqual(body.input,{});await new Promise(resolve=>{release=resolve;});}
          else if(body.verb==='TACTICAL_MIND') {
            assert.deepEqual(Object.keys(body.input),['use']);assert.equal(typeof body.input.use,'boolean');
            if(body.input.use) {
              current=names(result(viewport.width===390,viewport.width===412));
              current.revision=8;current.answer.reply=locale==='RU'?'Страж отвечает на просьбу.':'The keeper answers the request.';
            } else {current=names(result(false));delete current.parleyMindResult;current.battle.dice=[];current.revision=8;}
          } else throw Error('Unexpected fixture command '+body.verb);
        }
        return route.fulfill({json:{status:200,view:current,gameId}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);return route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://parley-mind.test/');await page.getByRole('button',{name:words.RU.mindUse,exact:true}).waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const action=key=>page.getByRole('button',{name:t[key],exact:true});
    for(const skill of ['PERSUASION','INTIMIDATION','PERFORMANCE','DECEPTION']) {
      current.parleyMind.skill=skill;await page.reload();await action('mindUse').waitFor();
      const text=await page.locator('#campaign-sheet').textContent();
      for(const value of [person,original,t[skill],t.CHA,t.mindCombatCost,t.mindPending,'7 · 12'])assert.ok(text.includes(value),value);
      if(locale==='RU')assert.doesNotMatch(text,/TACTICAL_MIND|SECOND_WIND|PERSUASION|INTIMIDATION|PERFORMANCE|DECEPTION|\bCHA\b|\bDC\b|1d10/);
      assert.equal(await page.locator('#campaign-sheet script,[name=words],[name=next],[name=strength]').count(),0);
      assert.deepEqual(await page.locator('#campaign-actions button').allTextContents(),[t.CONTINUE,t.mindUse,t.mindDecline]);
      await layout(page,action('mindUse'));await layout(page,action('mindDecline'));assert.equal(sent.length,0);
    }
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-choice.png',fullPage:true});
    await page.locator('#lang').click();await page.locator('#lang').click();assert.equal(sent.length,0);
    await action('CONTINUE').click();await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='true');
    assert.equal(await action('mindUse').isDisabled(),true);await action('mindUse').evaluate(el=>el.onclick());assert.equal(sent.length,1);
    assert.ok(release);release();await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');await action('mindUse').waitFor();
    await page.reload();await action('mindUse').waitFor();assert.equal(sent.length,1);
    await action('mindUse').click();await action('mindUse').waitFor({state:'detached'});await action('CONTINUE').waitFor();
    const spent=viewport.width===390,text=await page.locator('#campaign-sheet').textContent();
    for(const value of [t.TACTICAL_MIND,t[spent?'mindSpent':'mindKept'],t.dc,current.answer.reply])assert.ok(text.includes(value),value);
    assert.equal(await action('mindUse').count(),0);assert.equal(await action('mindDecline').count(),0);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-result.png',fullPage:true});
    const before=sent.length;await page.reload();await action('CONTINUE').waitFor();assert.equal(sent.length,before);
    current={phase:'HANDOFF',revision:9,seat:'p2'};await page.reload();await action('reveal').waitFor();
    for(const value of [person,hero,original,t.TACTICAL_MIND,t[spent?'mindSpent':'mindKept']])assert.equal((await page.locator('#stage').textContent()).includes(value),false);
    assert.equal(await page.locator('#stage input,#stage textarea,#stage select').count(),0);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-handoff.png',fullPage:true});
    assert.deepEqual(sent.map(body=>body.verb),['CONTINUE','TACTICAL_MIND']);assert.deepEqual(errors,[]);
    cases.push({locale,viewport,kind:'synthetic_browser_fixture',skills:4,spent,ended:viewport.width===412,originalTwoD20:true,
      currentCard:true,explicitBoolean:true,continuePreserves:true,reloadNoAction:true,localeNoAction:true,duplicateBlocked:true,
      resultPersisted:true,handoffPrivate:true,touchControls:true,horizontalOverflow:false,consoleErrors:0});
    await context.close();
  }
  await writeFile(output+'/mobile-parley-mind-browser.json',JSON.stringify({kind:'synthetic_browser_fixture',cases},null,2));
  console.log(JSON.stringify({cases:cases.length,status:'PASS',kind:'synthetic_browser_fixture'}));
} finally {await browser.close();}
