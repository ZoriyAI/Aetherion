// Isolated WebKit fixture; never reads or changes a real campaign.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const require=createRequire(import.meta.url);
const {webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const browserRoot=new URL('../src/browser/',import.meta.url);
const artRoot=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const gameId='d'.repeat(32);
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,
  classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,
  shield:false,defense:'STANDARD',order:'NONE'};
const company={starter:'p1',premise:'Synthetic open world',heroes:[{seat:'p1',character:'Ash',basis:'FIGHTER'}]};
const world={place:'Square',person:'Keeper',need:'Rain',opening:'A quiet square.',central:'Help',side:'Explore'};
const browser=await webkit.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
const cases=[];
try {
  for(const locale of ['RU','EN']) {
    const text=words[locale],sent=[],errors=[];
    const reply=locale==='RU'?'Что здесь случилось?':'What happened here?';
    let current={phase:'PLAY',revision:4,seat:'p1',company,world,sheet,recent:[],decisions:{},
      growth:{mode:'REVIEW',level:1,die:10,modifier:1,fixedGain:7,evidence:null,face:null,gain:null},
      answer:{kind:'SCENE',reply:world.opening,development:''}};
    const context=await browser.newContext({viewport:{width:390,height:772},isMobile:true,hasTouch:true});
    const page=await context.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(locale=>localStorage.setItem('p2locale',locale),locale);
    await page.route('http://pilot.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON(); sent.push(body);
        if(body.verb==='SPEAK') {
          assert.deepEqual(body.input,{line:{seat:'p1',kind:'FREE',thread:null,words:reply},confirmed:true});
          const answer={kind:'SCENE',reply:'The world responds.',development:''};
          current={...current,revision:5,answer,recent:[{hero:body.input.line,gm:answer}]};
        } else assert.equal(body.verb,undefined);
        return route.fulfill({json:{status:200,view:current,gameId}});
      }
      if(path==='/favicon.ico') return route.fulfill({status:204});
      const resource=path==='/'?new URL('campaign.html',browserRoot)
        :path.startsWith('/client/')?new URL(path.slice(8),browserRoot):new URL(path.slice(1),artRoot);
      const body=await readFile(resource);
      const contentType=/\.m?js$/.test(path)?'text/javascript':path.endsWith('.css')?'text/css':path==='/'?'text/html':'application/octet-stream';
      return route.fulfill({body,contentType});
    });
    await page.goto('http://pilot.test/');
    const input=page.locator('#turn-words'); await input.waitFor();
    assert.equal(await page.locator('.first-turn-help').innerText(),text.firstTurnHelp,
      'the first-turn hint is present even with the saved world-creation narration');
    assert.equal(await input.getAttribute('aria-describedby'),'speech-help');
    assert.equal(await page.locator('#speech-help').innerText(),text.speechHelp);
    await page.locator('#campaign-actions').getByRole('button',{name:text.toSpeech,exact:true}).click();
    assert.equal(await input.evaluate(node=>node===document.activeElement),true);
    const rows=await input.evaluate(node=>node.rows); assert.equal(rows,4);
    await input.fill('  '+reply+'  ');
    await page.getByRole('button',{name:text.review,exact:true}).click();
    assert.equal(sent.length,1,'review never sends a command');
    assert.equal(await page.locator('#turn-review').evaluate(node=>node===document.activeElement),true);
    assert.equal(await page.locator('#turn-review').innerText(),text.confirmTitle);
    assert.deepEqual(await page.locator('#campaign-actions button').allTextContents(),[text.confirm,text.change]);
    assert.equal(await page.locator('#growth-record').count(),0);
    await page.getByRole('button',{name:text.change,exact:true}).click();
    assert.equal(await input.evaluate(node=>node===document.activeElement),true);
    assert.equal(await input.inputValue(),'  '+reply+'  ');
    await page.getByRole('button',{name:text.review,exact:true}).click();
    await page.getByRole('button',{name:text.confirm,exact:true}).click();
    await page.waitForFunction(()=>document.getElementById('stage').getAttribute('aria-busy')==='false');
    assert.equal(sent.filter(body=>body.verb==='SPEAK').length,1);
    assert.equal(await input.inputValue(),'');
    assert.equal(await page.locator('.first-turn-help').count(),0);
    const storage=await page.evaluate(()=>JSON.stringify({...sessionStorage,...localStorage}));
    assert.ok(!storage.includes(reply),'authored speech is not stored in browser recovery');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);
    cases.push({locale,viewport:'390x772',savedCreationHint:true,focus:true,reviewBeforeSend:true,
      editRetainsWords:true,oneConfirmedSpeech:true,browserStoragePrivate:true,rows,errors});
    await context.close();
  }
  console.log(JSON.stringify({status:'PASS',boundary:'Synthetic WebKit; no live model, real campaign or physical phone acceptance',cases},null,2));
} finally {await browser.close();}
