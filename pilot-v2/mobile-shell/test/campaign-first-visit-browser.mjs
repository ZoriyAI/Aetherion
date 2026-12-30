// Synthetic browser evidence; server projection and human acceptance are separate gates.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {validateCampaignView} from '../src/browser/campaign-validation.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const firstVisitOpening=('At the ferry, the two rope makers and the glassblower watch the river. ').repeat(8);
const latest='The ferry has crossed. The broken rope remains on this bank.';
const company={starter:'p1',premise:'Fixture city',heroes:['p1','p2','p3','p4'].map((seat,index)=>({seat,character:'Fixture Hero '+index,basis:'FIGHTER'}))};
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const play=(revision,seat)=>({phase:'PLAY',revision,seat,company,sheet,firstVisitOpening,
  world:{place:'Ferry',person:'Keeper',need:'Repair',opening:latest,central:'Help',side:'Explore'},
  recent:[{hero:{seat:'p1',kind:'FREE',words:'I cross the river.'},gm:{kind:'SCENE',reply:'The keeper takes you across.',development:''}}],decisions:{}});
validateCampaignView(play(4,'p1'));
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
try {
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915}]) {
    const context=await browser.newContext({viewport,hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(6000);
    let current=play(4,'p1'),reads=0;const sent=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('http://first-visit.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        reads++;const body=route.request().postDataJSON();
        if(body.verb) {
          sent.push(body);const revision=current.revision+1;
          if(body.verb==='PASS')current={phase:'HANDOFF',revision,seat:body.input.next};
          else if(body.verb==='REVEAL')current=play(revision,current.seat);
          else throw Error('Unexpected fixture command '+body.verb);
        }
        return route.fulfill({json:{status:200,gameId:'a'.repeat(32),view:current}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);
      await route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://first-visit.test/');
    try {await page.locator('[name=next]').waitFor();} catch(error) {console.error(JSON.stringify({body:await page.locator('body').textContent(),errors}));throw error;}
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    for(const seat of ['p2','p3','p4']) {
      await page.locator('[name=words]').fill('PRIVATE UNSENT DRAFT');
      await page.locator('[name=next]').selectOption(seat);await page.getByRole('button',{name:t.pass,exact:true}).click();
      await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
      assert.equal(await page.locator('#campaign-sheet details').count(),0);
      const covered=await page.locator('#campaign-sheet').textContent();
      for(const value of [firstVisitOpening,latest,'PRIVATE UNSENT DRAFT'])assert.equal(covered.includes(value),false);
      await page.reload();await page.getByRole('button',{name:t.reveal,exact:true}).click();await page.locator('[name=next]').waitFor();
      assert.equal(await page.locator('[name=words]').inputValue(),'');
      const summary=page.locator('#campaign-sheet summary').filter({hasText:new RegExp('^'+t.world+'$')});
      const detail=summary.locator('..');assert.equal(await summary.count(),1);
      assert.equal(await detail.getAttribute('open'),null);
      const beforeReads=reads,beforeSent=sent.length;
      await summary.focus();await page.keyboard.press('Enter');
      const first=detail.locator('section').filter({has:page.locator('strong',{hasText:t.firstVisitOpening})});
      const change=detail.locator('section').filter({has:page.locator('strong',{hasText:t.latestPlaceChange})});
      await first.locator('p').waitFor({state:'visible'});
      assert.equal(await first.locator('p').textContent(),firstVisitOpening);assert.equal(await change.locator('p').textContent(),latest);
      assert.equal(await page.locator('#campaign-sheet p').filter({hasText:firstVisitOpening}).count(),1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      assert.equal(await detail.evaluate(node=>node.scrollWidth>node.clientWidth),false);
      await summary.click();assert.equal(await first.locator('p').isVisible(),false);
      await page.locator('#lang').click();await page.locator('#lang').click();
      assert.equal(reads,beforeReads);assert.equal(sent.length,beforeSent);
    }
    assert.deepEqual(sent.map(command=>command.verb),['PASS','REVEAL','PASS','REVEAL','PASS','REVEAL']);
    assert.deepEqual(errors,[]);cases.push({locale,...viewport,seats:['p2','p3','p4'],commands:sent.length,passed:true});await context.close();
  }
  console.log(JSON.stringify({synthetic:true,cases},null,2));
} finally {await browser.close();}
