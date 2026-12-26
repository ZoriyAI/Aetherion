// Production HTML/CSS/modules with isolated API fixtures. Kotlin and physical-phone acceptance are separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browserRoot=new URL('../src/browser/',import.meta.url),artRoot=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const scores={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8};
const world={place:'City',person:'Keeper',need:'Storm',opening:'Gate',central:'Help',side:'Explore'};
const runtime={currentHp:11,maxHp:11,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],exhaustion:0,
  slots:[{circle:1,used:0,maximum:2,shortRestRecovery:0}],concentration:null,resources:[],movementLeft:30,availableHitDice:[8],lastLongRest:null};
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox']});
const cases=[];
try {
  for(const locale of ['RU','EN']) for(const spell of ['healing-word','fire-bolt']) for(const selected of [false,true]) {
    const id='spell:'+spell,action=spell==='healing-word'?'HEALING_WORD':'FIRE_BOLT';
    const width=selected?412:390,height=selected?915:844;
    const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
    const page=await context.newPage(),sent=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error') errors.push(message.text());});
    const company={starter:'p1',premise:'Fixture city',heroes:[{seat:'p1',character:'Caster',basis:spell==='healing-word'?'CLERIC':'WIZARD'},
      {seat:'p2',character:'Ally',basis:'BARD'}]};
    const play=revision=>({phase:'PLAY',revision,seat:'p1',company,world,recent:[],decisions:{}});
    let current={...play(1),spellOptions:[id],selectedSpells:[]};
    let releaseSpell;
    await page.route('http://pilot.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON();
        if(body.verb) {
          sent.push(body);const revision=current.revision+1;
          if(body.verb==='SHEET') current={...play(revision),sheet:body.input,spellOptions:[],selectedSpells:body.input.spells??[],
            activity:{kind:'DUEL',person:'Keeper'}};
          else if(body.verb==='CONFIRM') {
            const members=[{id:'p1',name:'Caster',x:0,y:0,down:false},{id:'resident:opening',name:'Keeper',x:5,y:0,down:false}];
            if(spell==='healing-word') members.push({id:'p2',name:'Ally',x:0,y:-5,down:true});
            const order=action+':'+(spell==='healing-word'?'p2':'resident:opening');
            current={...current,revision,activity:null,runtime,battle:{next:'p1',acting:'p1',reaction:false,ended:false,
              round:1,distance:5,canAct:true,canMove:true,hit:null,damage:null,healed:null,dice:[],person:'Keeper',members,
              legal:[...(selected?[order]:[]),'END_TURN']}};
          }
          else if(body.verb==='BATTLE'&&body.input.order.startsWith(action+':')) {
            await new Promise(resolve=>{releaseSpell=resolve;});
            const healing=spell==='healing-word';
            current={...current,revision,runtime:{...runtime,slots:[{circle:1,used:healing?1:0,maximum:2,shortRestRecovery:0}]},
              battle:{...current.battle,healed:healing?7:null,hit:healing?null:true,damage:healing?null:6,dice:healing?[3,4]:[17,6],legal:['END_TURN']}};
          }
          else if(body.verb==='BATTLE'&&body.input.order==='END_TURN') current={...current,revision,
            battle:{...current.battle,ended:true,outcome:'TRUCE',legal:[]}};
          else if(body.verb==='PASS') current={phase:'HANDOFF',revision,seat:'p2'};
          else if(body.verb==='REVEAL') current={...play(revision),seat:'p2',spellOptions:[],selectedSpells:[]};
          else throw Error('Unexpected fixture command: '+body.verb);
        }
        return route.fulfill({json:{status:200,view:current}});
      }
      if(path==='/favicon.ico') return route.fulfill({status:204});
      const resource=path==='/'?new URL('campaign.html',browserRoot):path.startsWith('/client/')?
        new URL(path.slice(8),browserRoot):new URL(path.slice(1),artRoot);
      return route.fulfill({body:await readFile(resource),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[resource.pathname.split('.').at(-1)]});
    });
    await page.goto('http://pilot.test/');
    await page.locator('[name=spells]').waitFor();if(locale==='EN') await page.locator('#lang').click();
    const t=words[locale],choice=page.getByRole('checkbox',{name:t[id],exact:true});
    assert.equal(await choice.isChecked(),false);if(selected) await choice.check();
    for(const [key,value] of Object.entries(scores)) await page.locator(`[name=${key}]`).fill(String(value));
    await page.locator('[name=background]').selectOption('SOLDIER');
    for(const skill of spell==='healing-word'?['MEDICINE','PERSUASION']:['ARCANA','HISTORY']) await page.locator(`[name=classSkills][value=${skill}]`).check();
    await page.locator('[name=defense]').selectOption('STANDARD');
    await page.locator('[name=order]').selectOption(spell==='healing-word'?'THAUMATURGE':'NONE');
    await page.locator('#lang').click();await page.locator('#lang').click();
    assert.equal(await choice.isChecked(),selected);assert.equal(sent.length,0);
    await page.getByRole('button',{name:t.saveSheet,exact:true}).click();await page.locator('[name=speed]').waitFor();
    assert.deepEqual(sent.at(-1).input.spells,selected?[id]:undefined);
    assert.equal(Object.hasOwn(sent.at(-1).input,'spells'),selected);
    assert.equal(await page.locator('[name=spells]').count(),0);
    if(selected) assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.selectedSpells));
    await page.locator('[name=speed]').selectOption('30');
    await page.getByRole('button',{name:t.confirmActivity,exact:true}).click();
    await page.getByRole('button',{name:t.END_TURN,exact:true}).waitFor();
    const target=spell==='healing-word'?'Ally':'Keeper';
    const cast=page.getByRole('button',{name:new RegExp('^'+t[action])});
    assert.equal(await cast.count(),selected?1:0);
    if(selected) {
      assert.ok((await cast.textContent()).includes(t.target+': '+target));
      assert.ok((await cast.textContent()).includes(t[action+'Cost']));
      await cast.scrollIntoViewIfNeeded();
      assert.ok(await cast.evaluate(node=>{const r=node.getBoundingClientRect();return r.height>=48&&node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
      assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t[action+'Help']));
      const description=await cast.getAttribute('aria-describedby');
      assert.equal(description,action+'-cost '+action+'-help');
      assert.equal(await page.locator('#'+action+'-cost').textContent(),t[action+'Cost']);
      const input=page.locator('[name=words]');await input.fill('Unsent player intention');
      const before=sent.length;await cast.click();
      await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='true');
      assert.equal(await cast.isDisabled(),true);assert.equal(await input.inputValue(),'Unsent player intention');
      await cast.dispatchEvent('click');assert.equal(sent.length,before+1);
      releaseSpell();await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');
      assert.deepEqual(sent.at(-1).input,{order:action+':'+(spell==='healing-word'?'p2':'resident:opening')});
      const content=await page.locator('#campaign-sheet').textContent();
      if(spell==='healing-word') assert.ok(content.includes(t.healed));
      else {assert.ok(content.includes(t.hit));assert.ok(content.includes(t.damage));}
      assert.equal(await cast.count(),0);
    }
    await page.getByRole('button',{name:t.END_TURN,exact:true}).click();
    await page.getByText(t.TRUCE,{exact:true}).waitFor();await page.reload();await page.getByText(t.TRUCE,{exact:true}).waitFor();
    await page.locator('[name=next]').selectOption('p2');await page.getByRole('button',{name:t.pass,exact:true}).click();
    await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();
    assert.equal((await page.locator('#campaign-sheet').textContent()).includes(t[id]),false);
    assert.equal(await cast.count(),0);await page.reload();await page.getByRole('button',{name:t.reveal,exact:true}).click();
    await page.locator('[name=strength]').waitFor();assert.equal(await page.locator('[name=spells]').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);
    cases.push({locale,spell,selected,width,height,commands:sent.map(item=>item.verb),errors});await context.close();
  }
} finally {await browser.close();}
console.log(JSON.stringify({boundary:'Production browser modules with API fixtures; no Kotlin or physical-phone acceptance.',cases},null,2));
