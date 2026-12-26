// Production browser modules with isolated API fixtures; server and physical-phone acceptance remain separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browserRoot = new URL('../src/browser/',import.meta.url);
const artRoot = new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const scores = {strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8};
const company = {starter:'p1',premise:'Fixture city',heroes:[{seat:'p1',character:'Healer',basis:'CLERIC',skin:null}]};
const world = {place:'City',person:'Keeper',need:'Storm',opening:'Gate',central:'Help',side:'Explore'};
const people = [{person:'Keeper',need:'Storm',down:false,wounded:false},
  {person:'Ferrier',need:'Bridge',down:false,wounded:true},{person:'Scout',need:'Map',down:true,wounded:true}];
const play = revision => ({phase:'PLAY',revision,seat:'p1',company,world,people,recent:[],decisions:{}});
const runtime = {currentHp:10,maxHp:10,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],exhaustion:0,slots:[{circle:1,used:0,maximum:2,shortRestRecovery:0}],concentration:null,resources:[],movementLeft:30,availableHitDice:[8],lastLongRest:null};
const combat = {next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:true,canMove:true,
  hit:null,damage:null,dice:[],legal:['CURE_SELF','END_TURN'],person:'Ferrier',healed:null};
const browser = await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox']});
const cases = [];
try {
  for (const locale of ['RU','EN']) for (const prepared of [false,true]) {
    const context = await browser.newContext({viewport:{width:prepared?412:390,height:prepared?915:844}});
    const page = await context.newPage();
    const errors = [],sent = [];
    page.on('pageerror',error => errors.push(error.message));
    page.on('console',message => {if(message.type()==='error') errors.push(message.text());});
    let releaseCure;
    let current = {...play(1),phase:'DRAFT',canUndo:false};
    await page.route('http://pilot.test/**',async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/campaign') {
        const body = route.request().postDataJSON();
        if (body.verb) {
          sent.push(body);
          const revision = current.revision + 1;
          if (body.verb === 'ACCEPT') current = {...play(revision),canPrepareCure:true};
          else if (body.verb === 'SHEET') current = {...play(revision),sheet:body.input,
            preparedCureWounds:body.input.preparedCureWounds === true,activity:{kind:'DUEL',person:'Ferrier'}};
          else if (body.verb === 'CONFIRM') current = {...current,revision,activity:null,
            runtime,answer:{kind:'ASK',reply:'Please clarify your intention.',development:''},battle:{...combat,legal:prepared?combat.legal:['STRIKE','END_TURN']}};
          else if (body.verb === 'BATTLE' && body.input.order === 'CURE_SELF') {
            await new Promise(resolve => { releaseCure=resolve; });
            current = {...current,revision,runtime:{...runtime,slots:[{circle:1,used:1,maximum:2,shortRestRecovery:0}]},
              battle:{...current.battle,healed:0,dice:[3,4],legal:['END_TURN']}};
          }
          else if (body.verb === 'BATTLE' && body.input.order === 'END_TURN') current = {...current,revision,
            battle:{...current.battle,ended:true,outcome:'TRUCE',healed:null,legal:[]}};
          else throw Error('Unexpected fixture command: '+body.verb);
        }
        return route.fulfill({json:{status:200,view:current}});
      }
      if (path === '/favicon.ico') return route.fulfill({status:204});
      const resource = path === '/' ? new URL('campaign.html',browserRoot)
        : path.startsWith('/client/') ? new URL(path.slice(8),browserRoot) : new URL(path.slice(1),artRoot);
      const extension=resource.pathname.split('.').at(-1);
      return route.fulfill({body:await readFile(resource),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[extension]});
    });
    await page.goto('http://pilot.test/');
    await page.getByRole('button',{name:words.RU.accept,exact:true}).waitFor();
    if (locale==='EN') await page.locator('#lang').click();
    const t=words[locale];
    for (const person of people) assert.ok((await page.locator('#campaign-sheet').textContent()).includes(person.person));
    assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.residentWounded));
    assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.residentDown));
    await page.getByRole('button',{name:t.accept,exact:true}).click();
    const preparation=page.getByRole('checkbox',{name:t.prepareCure,exact:true});
    await preparation.waitFor();
    assert.equal(await preparation.isChecked(),false);
    if (prepared) await preparation.check();
    for(const [key,value] of Object.entries(scores)) await page.locator(`[name=${key}]`).fill(String(value));
    await page.locator('[name=background]').selectOption('SOLDIER');
    for(const skill of ['MEDICINE','PERSUASION']) await page.locator(`[name=classSkills][value=${skill}]`).check();
    await page.locator('[name=defense]').selectOption('STANDARD');
    await page.locator('[name=order]').selectOption('THAUMATURGE');
    await page.locator('#lang').click(); await page.locator('#lang').click();
    assert.equal(await preparation.isChecked(),prepared);
    assert.equal(sent.length,1);
    await page.getByRole('button',{name:t.saveSheet,exact:true}).click();
    await page.locator('[name=speed]').waitFor();
    assert.equal(sent[1].input.preparedCureWounds,prepared?true:undefined);
    assert.equal(Object.hasOwn(sent[1].input,'preparedCureWounds'),prepared);
    assert.equal(await page.locator('[name=preparedCureWounds]').count(),0);
    assert.equal(await page.locator('#campaign-sheet > section.fact').filter({hasText:'Ferrier'}).count(),1);
    assert.equal(await page.locator('#campaign-sheet > section.fact').filter({hasText:'Keeper'}).count(),0);
    if(prepared) assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.preparedCure));
    await page.locator('[name=speed]').selectOption('30');
    await page.getByRole('button',{name:t.confirmActivity,exact:true}).click();
    await page.getByRole('button',{name:t.END_TURN,exact:true}).waitFor();
    const cure=page.getByRole('button',{name:t.CURE_SELF,exact:true});
    assert.equal(await cure.count(),prepared?1:0);
    if(prepared) {
      assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.cureCost));
      assert.ok(await cure.evaluate(node=>node.getBoundingClientRect().height>=48));
      assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.cureFullHp));
      assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.cureExplicit));
      const input=page.locator('[name=words]');
      await input.fill(locale==='RU'?'Не трачу лечение':'I do not spend my healing');
      const draft=await input.inputValue();
      const previous=sent.length;
      await cure.click();
      await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='true');
      assert.ok((await page.locator('#campaign-sheet').textContent()).includes('Ferrier'));
      assert.equal(await input.inputValue(),draft);
      assert.equal(await input.isDisabled(),true);
      assert.equal(await cure.isDisabled(),true);
      assert.equal(await page.locator('#campaign-status').textContent(),t.waiting);
      assert.equal(await page.locator('#campaign-status').getAttribute('role'),'status');
      await cure.dispatchEvent('click');
      assert.equal(sent.length,previous+1);
      if (process.env.PROOF_SCREENSHOTS) {
        await page.screenshot({path:process.env.PROOF_SCREENSHOTS+'/dev17-waiting-'+locale+'.png',fullPage:true});
      }
      releaseCure();
      await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');
      assert.deepEqual(sent.at(-1).input,{order:'CURE_SELF'});
      assert.equal(await page.locator('#campaign-sheet > section.fact').filter({hasText:t.healed}).textContent(),t.healed+'0');
    }
    await page.getByRole('button',{name:t.END_TURN,exact:true}).click();
    await page.getByText(t.TRUCE,{exact:true}).waitFor();
    await page.reload();
    await page.getByText(t.TRUCE,{exact:true}).waitFor();
    assert.equal(await page.locator('#campaign-sheet > section.fact').filter({hasText:'Ferrier'}).count(),1);
    assert.equal(await cure.count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.deepEqual(errors,[]);
    cases.push({locale,prepared,commands:sent.map(item=>item.verb),errors});
    await context.close();
  }
} finally {await browser.close();}
console.log(JSON.stringify({boundary:'Production HTML/CSS/modules in Chromium with API fixtures; no Kotlin or physical-phone acceptance.',cases},null,2));
