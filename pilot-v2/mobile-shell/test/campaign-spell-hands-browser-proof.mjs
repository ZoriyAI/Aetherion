// Retained synthetic browser proof. No live-model or physical-phone acceptance claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {surgeView} from './campaign-surge-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const weapon={instanceId:'item:'+'a'.repeat(32),id:'weapon:mace',ability:'STR'};
function view(mode) {
  const result=surgeView(true);delete result.growth;
  result.company.heroes[0].basis='CLERIC';
  Object.assign(result.sheet,{shield:true,order:'PROTECTOR',classSkills:['MEDICINE','PERSUASION']});
  result.runtime.resources=[];result.runtime.slots=[{circle:1,used:0,maximum:2,shortRestRecovery:0}];
  result.spellOptions=[];result.selectedSpells=['spell:sacred-flame','spell:healing-word'];
  result.preparedCureWounds=true;result.weaponOptions=[{id:weapon.id,finesse:false}];
  result.equippedWeapon=mode==='stowed'?null:{...weapon};
  result.pack=mode==='free'?{items:[{...weapon,finesse:false,held:true}],recipients:[],offer:null}:null;
  result.battle.legal=['HEALING_WORD:p1','END_TURN'];
  if(mode!=='battle')delete result.battle;
  if(mode==='duel')result.activity={kind:'DUEL',person:'Keeper'};
  return result;
}
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox']});
const cases=[];
try {
  for(const locale of ['RU','EN']) for(const mode of ['free','duel','battle','stowed']) {
    const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
    const page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('http://pilot.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON();if(body?.verb)sent.push(body);
        return route.fulfill({json:{status:200,view:view(mode)}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);
      await route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://pilot.test/');
    await page.getByText(words.RU.sheet,{exact:true}).waitFor({state:'attached'});
    if(locale==='EN')await page.locator('#lang').click();
    const t=words[locale],note=page.locator('[data-spell-hands-warning]');
    if(mode==='stowed')assert.equal(await note.count(),0);
    else {
      if(mode==='free') {
        await page.getByText(t.sheet,{exact:true}).click();
        await page.getByText(t.pack,{exact:true}).click();
      }
      await note.waitFor({state:'visible'});
      assert.ok((await note.innerText()).includes(t.spellHandsBlocked));
      assert.ok((await note.innerText()).includes(t.CURE));
      assert.ok((await note.innerText()).includes(t.spellHandsHealingWord));
      if(mode!=='free')assert.equal(await note.evaluate(node=>Boolean(node.closest('details'))),false);
      if(mode==='battle') {
        assert.ok((await note.innerText()).includes(t.spellHandsBattle));
        assert.equal(await page.getByRole('button',{name:t.stowWeapon,exact:true}).count(),0);
      }
    }
    assert.deepEqual(errors,[]);assert.deepEqual(sent,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    cases.push({locale,mode,warning:mode!=='stowed',pageErrors:errors.length,commands:sent.length});
    await context.close();
  }
} finally {await browser.close();}
console.log(JSON.stringify({proof:'synthetic production-browser rendering',viewport:'390x844',cases},null,2));
