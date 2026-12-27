// Production browser modules with isolated synthetic API fixtures; no Kotlin or human acceptance claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const output=process.env.PARLEY_PROOF_DIR;
if(!output)throw Error('PARLEY_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const gameId='b'.repeat(32),company={starter:'p1',premise:'Fixture',heroes:[{seat:'p1',character:'Hero One',basis:'FIGHTER'},{seat:'p2',character:'Hero Two',basis:'ROGUE'}]};
const world={place:'Harbor',person:'Keeper',need:'Need',opening:'Opening',central:'Opportunity',side:'Side'};
const play=(revision,seat='p1')=>({phase:'PLAY',revision,seat,company,world,recent:[],decisions:{}});
const combat={person:'Keeper',next:'p1',reaction:false,ended:false,round:2,distance:5,canAct:true,canMove:true,hit:null,damage:null,dice:[],legal:['STRIKE','END_TURN']};
const original='Please reconsider the toll.\n'+'Ж'.repeat(180)+' <script>literal</script>';
const peace='Keeper, let us all stop fighting.';
const reply='The keeper agrees to discuss the toll. The fight continues.';
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
async function layout(page,control){
  await control.scrollIntoViewIfNeeded();const bounds=await control.boundingBox();assert.ok(bounds.height>=48&&bounds.width>=44);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
  const description=await control.evaluate(el=>el.getAttribute('aria-describedby').split(' ').map(id=>document.getElementById(id)?.textContent));
  assert.equal(description.length,2);assert.ok(description.every(Boolean));
}
try{
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915},{width:1440,height:900},{width:1920,height:1080}]){
    const context=await browser.newContext({viewport,hasTouch:viewport.width<900}),page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let current={...play(4),battle:combat},phase='combat',release=null;
    const agree=[412,1920].includes(viewport.width);
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://parley.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign'){
        const body=route.request().postDataJSON();
        if(body.verb){
          sent.push(body);const revision=current.revision+1;
          if(body.verb==='SPEAK'){
            assert.equal(body.input.line.seat,'p1');assert.equal(body.input.line.kind,'FREE');assert.equal(body.input.confirmed,true);
            assert.equal(body.input.line.words,phase==='resolved'?peace:original);phase=phase==='resolved'?'peace':'influence';
            current={...play(revision),battle:null,pending:null,activity:null,parley:{kind:'INFLUENCE',person:'Keeper',words:body.input.line.words,ceasefire:phase==='peace'}};
          }else{
            assert.deepEqual(body.input,{});
            if(body.verb==='CONTINUE'){
              if(phase==='influence')await new Promise(resolve=>{release=resolve;});
            }else if(body.verb==='CANCEL'&&phase==='influence'){phase='combat';current={...play(revision),battle:combat};}
            else if(body.verb==='CONFIRM'&&phase==='influence'){phase='resolved';current={...play(revision),battle:{...combat,canAct:false,legal:['END_TURN']},answer:{kind:'SCENE',reply,development:''}};}
            else if(body.verb==='CONFIRM'&&phase==='peace'){phase='handoff';current={phase:'HANDOFF',revision,seat:'p2'};}
            else if(body.verb==='REVEAL'&&phase==='handoff'){phase='vote';current={...play(revision,'p2'),battle:null,pending:null,activity:null,parley:{kind:'TRUCE_VOTE',person:'Keeper',words:peace,ceasefire:true}};}
            else if(['CONFIRM','CANCEL'].includes(body.verb)&&phase==='vote'){assert.equal(body.verb,agree?'CONFIRM':'CANCEL');phase='return';current={phase:'HANDOFF',revision,seat:'p1'};}
            else if(body.verb==='REVEAL'&&phase==='return'){phase='done';current={...play(revision),battle:agree?{...combat,ended:true,outcome:'TRUCE',legal:[]}:combat,answer:{kind:'SCENE',reply:agree?'Everyone agrees to the truce.':'Hero Two refuses. Combat continues.',development:''}};}
            else throw Error('Unexpected fixture command '+body.verb+' / '+phase);
          }
        }
        return route.fulfill({json:{status:200,view:current,gameId}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);return route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://parley.test/');await page.locator('[name=words]').waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const action=key=>page.getByRole('button',{name:t[key],exact:true});
    async function speak(text){await page.locator('[name=words]').fill(text);await action('review').click();await action('confirm').click();await action('confirmParley').waitFor();}
    await speak(original);
    assert.equal(await page.locator('#campaign-sheet blockquote').textContent(),original);
    for(const text of ['Keeper',t.parleyInfluenceCost,t.parleyInfluenceHelp,t.parleyRequest])assert.ok((await page.locator('#campaign-sheet').textContent()).includes(text),text);
    assert.equal(await page.locator('#campaign-sheet script,[name=words],[name=next],[name=strength],[name=speed]').count(),0);
    await layout(page,action('confirmParley'));
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-influence.png',fullPage:true});
    const before=sent.length;await page.locator('#lang').click();await page.locator('#lang').click();assert.equal(sent.length,before);
    await action('CONTINUE').click();await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='true');
    assert.equal(await action('confirmParley').isDisabled(),true);assert.ok((await page.locator('#campaign-sheet').textContent()).includes(original));
    await action('confirmParley').evaluate(el=>el.onclick());assert.equal(sent.length,before+1);assert.ok(release);release();
    await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');
    await page.reload();await action('confirmParley').waitFor();assert.equal(await page.locator('#campaign-sheet blockquote').textContent(),original);
    await action('cancelParley').click();await page.locator('[name=words]').waitFor();
    await speak(original);await action('confirmParley').click();await page.locator('[name=words]').waitFor();
    assert.ok((await page.locator('#campaign-sheet').textContent()).includes(reply));assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.battle));assert.equal(current.battle.ended,false);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-ongoing-answer.png',fullPage:true});
    await speak(peace);assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.parleyCeasefire));
    await action('confirmParley').click();await action('reveal').waitFor();
    await page.reload();await action('reveal').waitFor();
    for(const text of ['Keeper','Harbor','Hero One',peace,t.parleyInfluenceCost])assert.equal((await page.locator('#stage').textContent()).includes(text),false);
    assert.equal(await page.locator('#stage input,#stage textarea,#stage select').count(),0);
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-handoff.png',fullPage:true});
    await action('reveal').click();await action('confirmParleyVote').waitFor();
    for(const text of ['Hero Two','Keeper',peace,t.parleyVoteCost,t.parleyVoteHelp])assert.ok((await page.locator('#campaign-sheet').textContent()).includes(text),text);
    assert.equal((await page.locator('#campaign-sheet').textContent()).includes(t.parleyInfluenceCost),false);
    await layout(page,action('declineParleyVote'));await layout(page,action('confirmParleyVote'));
    await action('CONTINUE').click();await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');await action('confirmParleyVote').waitFor();assert.equal(current.seat,'p2');
    await page.reload();await action('confirmParleyVote').waitFor();assert.equal(current.seat,'p2');
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-vote.png',fullPage:true});
    await action(agree?'confirmParleyVote':'declineParleyVote').click();await action('reveal').click();
    await action('CONTINUE').waitFor();assert.equal(current.battle.ended,agree);
    assert.deepEqual(sent.map(body=>body.verb),['SPEAK','CONTINUE','CANCEL','SPEAK','CONFIRM','SPEAK','CONFIRM','REVEAL','CONTINUE',agree?'CONFIRM':'CANCEL','REVEAL']);
    assert.deepEqual(errors,[]);cases.push({locale,viewport,kind:'synthetic_browser_fixture',vote:agree?'agree':'refuse',freeCombatSpeech:true,ongoingNpcAnswer:true,reloadParley:true,reloadHandoff:true,reloadVote:true,longWordsWrap:true,accessibleDescriptions:true,pendingDuplicateBlocked:true,consoleErrors:0});await context.close();
  }
  await writeFile(output+'/mobile-parley-browser.json',JSON.stringify({kind:'synthetic_browser_fixture',cases},null,2));
  console.log(JSON.stringify({cases:cases.length,status:'PASS',kind:'synthetic_browser_fixture'}));
}finally{await browser.close();}
