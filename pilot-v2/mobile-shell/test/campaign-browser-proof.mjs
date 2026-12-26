// Standalone browser/fixture proof. Kotlin, physical phones and owner acceptance are separate gates.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browserRoot = new URL('../src/browser/',import.meta.url);
const artRoot = new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const scores = {strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8};
const options = [{id:'weapon:dagger',finesse:true},{id:'weapon:longsword',finesse:false}];
const company = {starter:'p1',premise:'Fixture city',heroes:[
  {seat:'p1',character:'Fixture Hero One',basis:'FIGHTER',skin:null},
  {seat:'p2',character:'Fixture Hero Two',basis:'FIGHTER',skin:null}]};
const world = {place:'City',person:'Keeper',need:'Storm',opening:'Gate',central:'Help',side:'Explore'};
const play = (revision,seat = 'p1') => ({phase:'PLAY',revision,seat,company,world,recent:[],decisions:{},weaponOptions:options,equippedWeapon:null});
const combat = {next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:true,canMove:true,hit:null,damage:null,dice:[],legal:['WEAPON','STRIKE','END_TURN']};
const cases = [];
const browser = await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox']});
try {
  for (const locale of ['RU','EN']) for (const viewport of [{width:390,height:844},{width:412,height:915},{width:1440,height:900}]) {
    const context = await browser.newContext({viewport});
    const page = await context.newPage();
    const errors = [],sent = [];
    page.on('pageerror',error => errors.push(error.message));
    page.on('console',message => { if (message.type() === 'error') errors.push(message.text()); });
    let current = play(2),stale = null;
    await page.route('http://pilot.test/**',async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/campaign') {
        const body = route.request().postDataJSON();
        if (body.verb) {
          sent.push(body);
          const revision = current.revision + 1;
          if (body.verb === 'SHEET') current = {...current,revision,sheet:body.input,
            equippedWeapon:{id:body.input.weapon,ability:body.input.weaponAbility,instanceId:'fixture-weapon-p1'},battle:combat};
          else if (body.verb === 'BATTLE') current = {...current,revision,battle:{...combat,reaction:true,legal:['ACCEPT','ACCEPT_WEAPON','DECLINE']}};
          else if (body.verb === 'REACT') current = {...current,revision,battle:null};
          else if (body.verb === 'PASS') current = {phase:'HANDOFF',revision,seat:'p2'};
          else if (body.verb === 'REVEAL') current = play(revision,'p2');
          else throw Error('Unexpected fixture command: ' + body.verb);
        }
        return route.fulfill({json:{status:200,view:stale ?? current}});
      }
      if (path === '/favicon.ico') return route.fulfill({status:204});
      const resource = path === '/' ? new URL('campaign.html',browserRoot)
        : path.startsWith('/client/') ? new URL(path.slice(8),browserRoot) : new URL(path.slice(1),artRoot);
      const extension = resource.pathname.split('.').at(-1);
      const contentType = {html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[extension];
      return route.fulfill({body:await readFile(resource),contentType});
    });
    await page.goto('http://pilot.test/');
    await page.waitForSelector('[name=weapon]');
    if (locale === 'EN') await page.locator('#lang').click();
    const t = words[locale];
    for (const [key,value] of Object.entries(scores)) await page.locator(`[name=${key}]`).fill(String(value));
    await page.locator('[name=background]').selectOption('SOLDIER');
    for (const key of ['ATHLETICS','PERCEPTION']) await page.locator(`[name=classSkills][value=${key}]`).check();
    await page.locator('[name=defense]').selectOption('STANDARD');
    await page.locator('[name=order]').selectOption('NONE');
    await page.locator('[name=weapon]').selectOption('weapon:dagger');
    assert.equal(await page.locator('[name=weaponAbility]').inputValue(),'');
    assert.equal(await page.locator('[name=weapon]').evaluate(node => node.form.checkValidity()),false);
    assert.equal(sent.length,0);
    await page.locator('[name=weaponAbility]').selectOption('DEX');
    await page.locator('#lang').click(); await page.locator('#lang').click();
    assert.equal(await page.locator('[name=weaponAbility]').inputValue(),'DEX');
    await page.getByRole('button',{name:t.saveSheet,exact:true}).click();
    await page.getByRole('button',{name:t.WEAPON,exact:true}).waitFor();
    assert.deepEqual([sent[0].input.weapon,sent[0].input.weaponAbility],['weapon:dagger','DEX']);
    assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t['weapon:dagger']));
    assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.weaponGrip));
    await page.getByRole('button',{name:t.WEAPON,exact:true}).click();
    await page.getByRole('button',{name:t.acceptWeaponReaction,exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:t.acceptReaction,exact:true}).count(),1);
    const height = await page.getByRole('button',{name:t.acceptWeaponReaction,exact:true}).evaluate(node => node.getBoundingClientRect().height);
    assert.ok(height >= 48);
    await page.getByRole('button',{name:t.acceptWeaponReaction,exact:true}).click();
    await page.locator('[name=next]').waitFor();
    assert.deepEqual(sent.at(-1).input,{accept:true,weapon:true});
    await page.locator('[name=words]').fill('PRIVATE-P1-DRAFT');
    await page.locator('[name=next]').selectOption('p2');
    await page.getByRole('button',{name:t.pass,exact:true}).click();
    await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    assert.equal((await page.locator('body').textContent()).includes('PRIVATE-P1-DRAFT'),false);
    assert.equal((await page.locator('#campaign-sheet').textContent()).includes(t['weapon:dagger']),false);
    await page.getByRole('button',{name:t.reveal,exact:true}).click();
    await page.locator('[name=weapon]').waitFor();
    assert.equal(await page.locator('[name=weapon]').inputValue(),'');
    assert.equal(await page.locator('[name=words]').inputValue(),'');
    stale = {...play(current.revision,'p1')};
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    await page.getByRole('alert').filter({hasText:t.unknown}).waitFor();
    assert.equal((await page.locator('body').textContent()).includes('PRIVATE-P1-DRAFT'),false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),true);
    assert.deepEqual(errors,[]);
    cases.push({locale,viewport,commands:sent.map(command => command.verb),errors,weaponReactionMinHeight:height});
    await context.close();
  }
} finally { await browser.close(); }
console.log(JSON.stringify({boundary:'Production HTML/CSS/ES modules in real Chromium; isolated API response fixtures. Not Kotlin integration, physical phone or owner acceptance.',cases},null,2));
