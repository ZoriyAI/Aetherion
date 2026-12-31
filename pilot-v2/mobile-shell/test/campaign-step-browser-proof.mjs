// Isolated production-browser proof; generated campaign data is never a live rules claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {stepView} from './campaign-step-fixture.mjs';
import {gameId} from './campaign-surge-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const engines=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const engine=process.env.PROOF_BROWSER||'chromium';
assert.ok(process.argv[2],'Supply a fresh retained evidence directory');
const output=resolve(process.argv[2]);await mkdir(output,{mode:0o700});
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const browser=await engines[engine].launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
const cases=[];
try {
  for(const locale of ['RU','EN'])for(const grouped of [false,true])for(const width of [320,390,412]) {
    const viewport={width,height:width===412?915:844},context=await browser.newContext({viewport,isMobile:true,hasTouch:true}),page=await context.newPage();
    page.setDefaultTimeout(8000);const sent=[],errors=[];let current=stepView(grouped,locale);
    if(grouped && width===320) {
      current.battle.members.push({id:'resident:second',name:locale==='RU'?'Александра, хранительница северной башни':'Alexandra, keeper of the northern tower',x:-5,y:0,down:false},
        {id:'resident:third',name:locale==='RU'?'Борис, страж старого моста':'Boris, guardian of the old bridge',x:0,y:5,down:false});
      current.battle.stepOptions.find(option=>option.order==='STEP_W').reactors=['resident:opening','resident:second','resident:third'];
      current.people=current.battle.members.filter(member=>member.id.startsWith('resident:')).map(member=>({person:member.name,need:current.world.need,down:false,wounded:false}));
    }
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('http://step.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON();
        if(body.verb) {
          assert.equal(body.verb,'BATTLE');assert.equal(body.expected,current.revision);assert.deepEqual(body.input,{order:'STEP_W'});sent.push(body);
          current={...current,revision:current.revision+1,battle:{...current.battle,movementLeft:25,legal:['END_TURN']}};
          delete current.battle.stepOptions;delete current.battle.duelOffset;
        }
        return route.fulfill({json:{status:200,view:current,gameId}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      return route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[url.pathname.split('.').at(-1)]});
    });
    await page.goto('http://step.test/');await page.locator('#step-compass').waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const stem=locale+'-'+(grouped?'party':'duel')+'-'+width;
    await page.locator('#step-compass summary').scrollIntoViewIfNeeded();
    assert.equal(await page.locator('#step-compass').evaluate(el=>el.open),false);
    await page.screenshot({path:output+'/'+stem+'-collapsed.png'});
    await page.locator('#step-compass summary').tap();
    await page.locator('#step-confirm').scrollIntoViewIfNeeded();
    assert.equal(await page.locator('#step-confirm').isDisabled(),true);assert.equal(sent.length,0);
    const west=page.getByRole('radio',{name:t.STEP_W,exact:true});
    await west.check();
    assert.ok((await page.locator('#step-preview').innerText()).includes(t.stepReactors));
    assert.ok((await page.locator('#step-preview').innerText()).includes(current.battle.person));
    assert.ok((await page.locator('#step-preview').innerText()).includes('5 '+t.stepFeet));
    const north=page.getByRole('radio',{name:t.STEP_N,exact:true});
    await north.scrollIntoViewIfNeeded();
    const before=await page.locator('#step-confirm').boundingBox();
    const scrollBefore=await page.locator('#campaign-sheet').evaluate(el=>el.scrollTop);
    await north.tap();
    assert.ok((await page.locator('#step-preview').innerText()).includes(t.stepSafe));
    const after=await page.locator('#step-confirm').boundingBox();
    if(Math.abs(before.y-after.y)>1) {
      await page.screenshot({path:output+'/'+stem+'-unstable.png'});
      console.log(JSON.stringify({stem,before,after,scrollBefore,scrollAfter:await page.locator('#campaign-sheet').evaluate(el=>el.scrollTop),preview:await page.locator('.step-preview-wrap').boundingBox()}));
    }
    assert.ok(Math.abs(before.y-after.y)<=1,'Selection keeps confirmation position within one CSS pixel');
    assert.ok(Math.abs(scrollBefore-await page.locator('#campaign-sheet').evaluate(el=>el.scrollTop))<=1);
    await west.tap();assert.equal(sent.length,0);
    const labels=await page.locator('.step-direction').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return {width:r.width,height:r.height};}));
    assert.ok(labels.every(r=>r.width>=44 && r.height>=44));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
    await page.screenshot({path:output+'/'+stem+'-preview.png'});
    await page.locator('#step-compass').screenshot({path:output+'/'+stem+'-compass.png'});
    const html=await page.content();await writeFile(output+'/'+stem+'-preview.html',html);
    await page.locator('#step-confirm').tap();await page.waitForFunction(()=>!document.getElementById('step-compass'));
    assert.equal(sent.length,1);await page.reload();await page.locator('#campaign-sheet').waitFor();assert.equal(sent.length,1);
    assert.equal(await page.locator('#step-compass').count(),0);assert.deepEqual(errors,[]);
    cases.push({locale,grouped,viewport,commands:sent.map(command=>command.input),labels,stablePreview:true,pass:true});
    await context.close();
  }
} finally {await browser.close();}
await writeFile(output+'/report.json',JSON.stringify({boundary:'Synthetic API projections rendered by production mobile modules; no JVM, live AI, physical phone or human acceptance',engine,cases},null,2));
console.log(JSON.stringify({cases:cases.length,pass:cases.every(row=>row.pass),output}));
