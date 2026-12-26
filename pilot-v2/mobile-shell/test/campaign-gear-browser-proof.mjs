// Synthetic fixture/browser proof only. Kotlin and human acceptance remain separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const files=new URL('../src/browser/',import.meta.url), assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const company={starter:'p1',premise:'Fixture',heroes:[{seat:'p1',character:'Hero One',basis:'FIGHTER'},{seat:'p2',character:'Hero Two',basis:'ROGUE'}]};
const world={place:'Port',person:'Keeper',need:'Need',opening:'Opening',central:'Opportunity',side:'Side'};
const options=[{id:'weapon:dagger',finesse:true},{id:'weapon:mace',finesse:false}];
const training={limit:2,options:[{id:'weapon:dagger',mastery:'NICK'},{id:'weapon:mace',mastery:'SAP'},
  {id:'weapon:shortsword',mastery:'VEX'}],selected:[]};
const items=()=>[{instanceId:'issued-dagger',id:'weapon:dagger',ability:'DEX',finesse:true,held:true},
  {instanceId:'issued-mace',id:'weapon:mace',ability:'STR',finesse:false,held:false}];
const play=(revision,seat='p1')=>({phase:'PLAY',revision,seat,company,world,recent:[],decisions:{},weaponOptions:options,equippedWeapon:null,training});
const scores={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8};
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox']});
const cases=[];
try {
  for (const locale of ['RU','EN']) for (const viewport of [{width:390,height:844},{width:412,height:915},{width:1440,height:900},{width:1920,height:1080}]) {
    const context=await browser.newContext({viewport,hasTouch:viewport.width<900});
    const page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let current=play(2);
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://pilot.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON();
        if(body.verb) {
          sent.push(body);const revision=current.revision+1;
          if(body.verb==='SHEET') current={...current,revision,sheet:body.input,training:{...training,selected:body.input.masteries},pack:{items:items(),recipients:[{seat:'p2',name:'Hero Two'}],offer:null}};
          else if(body.verb==='GEAR' && body.input.action==='OFFER') current={phase:'HANDOFF',revision,seat:'p2'};
          else if(body.verb==='REVEAL') current={...play(revision,'p2'),sheet:sent[0].input,pack:{items:[],recipients:[{seat:'p1',name:'Hero One'}],offer:{from:'p1',name:'Hero One',instanceId:'issued-mace',id:'weapon:mace'}}};
          else if(body.verb==='GEAR' && ['ACCEPT','DECLINE'].includes(body.input.action)) current={...current,revision,pack:{...current.pack,offer:null,items:body.input.action==='ACCEPT'?[{...items()[1],held:false}]:[]}};
          else if(body.verb==='GEAR') current={...current,revision};
          else throw Error('Unexpected fixture verb: '+body.verb);
        }
        return route.fulfill({json:{status:200,view:current}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);
      await route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://pilot.test/');await page.locator('[name=masteries]').first().waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    assert.ok((await page.locator('#campaign-sheet').innerText()).includes(t.NICKHelp));
    for(const [key,value]of Object.entries(scores))await page.locator(`[name=${key}]`).fill(String(value));
    await page.locator('[name=background]').selectOption('SOLDIER');
    for(const key of ['ATHLETICS','PERCEPTION'])await page.locator(`[name=classSkills][value=${key}]`).check();
    await page.locator('[name=defense]').selectOption('STANDARD');await page.locator('[name=order]').selectOption('NONE');
    await page.locator('[name=masteries][value="weapon:shortsword"]').check();
    await page.locator('[name=masteries][value="weapon:dagger"]').check();
    assert.equal(await page.locator('[name=masteries][value="weapon:mace"]').isDisabled(),true);
    await page.locator('#lang').click();await page.locator('#lang').click();
    assert.equal(await page.locator('[name=masteries][value="weapon:shortsword"]').isChecked(),true);
    await page.getByRole('button',{name:t.saveSheet,exact:true}).click();
    await page.getByText(t.pack,{exact:true}).waitFor({state:'attached'});
    assert.deepEqual(sent[0].input.masteries,['weapon:dagger','weapon:shortsword']);
    await page.getByText(t.sheet,{exact:true}).click();await page.getByText(t.pack,{exact:true}).click();
    const mace=page.locator('fieldset').filter({has:page.locator('legend').filter({hasText:t['weapon:mace']})});
    const equip=mace.locator('form').filter({has:page.locator('[name=ability]')});
    assert.equal(await equip.evaluate(form=>form.checkValidity()),false);
    await equip.locator('[name=ability]').selectOption('STR');
    await equip.getByRole('button',{name:t.equipWeapon,exact:true}).click();
    await page.getByText(t.pack,{exact:true}).waitFor({state:'attached'});
    assert.deepEqual(sent.at(-1).input,{action:'EQUIP',instanceId:'issued-mace',ability:'STR'});
    await page.getByText(t.sheet,{exact:true}).click();await page.getByText(t.pack,{exact:true}).click();
    const offer=mace.locator('form').filter({has:page.locator('[name=to]')});
    await offer.locator('[name=to]').selectOption('p2');
    await offer.getByRole('button',{name:t.offerWeapon,exact:true}).click();
    await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    assert.equal((await page.locator('#stage').innerText()).includes(t['weapon:mace']),false);
    assert.equal(await page.locator('#stage input,#stage select,#stage textarea').count(),0);
    await page.reload();await page.getByRole('button',{name:t.reveal,exact:true}).click();
    await page.getByRole('button',{name:t.acceptGear,exact:true}).waitFor();
    assert.ok((await page.locator('#campaign-sheet').innerText()).includes('Hero One'));
    assert.equal(await page.locator('#stage input,#stage select,#stage textarea').count(),0);
    assert.deepEqual(await page.locator('#campaign-actions button').allTextContents(),[t.CONTINUE,t.acceptGear,t.declineGear]);
    await page.getByRole('button',{name:t.acceptGear,exact:true}).click();
    await page.getByText(t.pack,{exact:true}).waitFor({state:'attached'});
    await page.getByText(t.sheet,{exact:true}).click();await page.getByText(t.pack,{exact:true}).click();
    assert.ok((await page.locator('#campaign-sheet').innerText()).includes(t.stowed));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    const touch=await page.locator('#campaign-sheet button').evaluateAll(nodes=>nodes.filter(node=>node.getBoundingClientRect().height>0).map(node=>({label:node.textContent,height:node.getBoundingClientRect().height})));
    assert.ok(touch.every(button=>button.height>=44),JSON.stringify(touch));
    assert.deepEqual(errors,[]);cases.push({locale,...viewport,commands:sent.length,errors:errors.length});await context.close();
  }
}finally{await browser.close();}
console.log(JSON.stringify({proof:'synthetic browser fixture',cases},null,2));
