// Production HTML/CSS/modules with isolated API fixtures. Kotlin and physical-phone acceptance are separate.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fifthView} from './fixtures/fifth-growth-view.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browserRoot=new URL('../src/browser/',import.meta.url),artRoot=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
assert.ok(process.argv[2],'Provide a new directory for synthetic evidence');
const proofRoot=resolve(process.argv[2]);await mkdir(proofRoot,{mode:0o700});
const scores={strength:10,dexterity:14,constitution:13,intelligence:12,wisdom:16,charisma:8};
const worldBase={place:'City',need:'Storm',opening:'Gate',central:'Help',side:'Explore'};
const runtime={currentHp:11,maxHp:11,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],exhaustion:0,
  slots:[{circle:1,used:0,maximum:2,shortRestRecovery:0}],concentration:null,resources:[{pool:'ACTION',left:1,maximum:1}],
  movementLeft:30,availableHitDice:[8],lastLongRest:null};
const successOutcome=outcome=>['succeeded','potent-save','potent-save-zero'].includes(outcome);
const cases=[],browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox']});
try {
  for(const locale of ['RU','EN']) for(const [spell,action,basis] of [
    ['ray-of-frost','RAY_OF_FROST','WIZARD'],['shocking-grasp','SHOCKING_GRASP','SORCERER'],
    ['eldritch-blast','ELDRITCH_BLAST','WARLOCK'],['poison-spray','POISON_SPRAY','DRUID'],['sacred-flame','SACRED_FLAME','CLERIC'],
  ]) for(const outcome of (action==='SACRED_FLAME'?['omitted','failed','succeeded','potent-save','potent-save-zero','automatic','refused']:[...(action==='RAY_OF_FROST'||action==='SHOCKING_GRASP'?['omitted','hit','potent-miss','potent-miss-zero','fifth','refused']:['omitted','hit'])])) {
    const person=locale==='RU'?'Хранитель':'Keeper',caster=locale==='RU'?'Заклинатель':'Caster',ally=locale==='RU'?'Союзник':'Ally';
    const world={...worldBase,person};
    const selected=outcome!=='omitted',id='spell:'+spell,width=selected?412:390,height=selected?915:844;
    const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
    const page=await context.newPage(),sent=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    const company={starter:'p1',premise:'Fixture city',heroes:[{seat:'p1',character:caster,basis},{seat:'p2',character:ally,basis:'WIZARD'}]};
    const play=revision=>({phase:'PLAY',revision,seat:'p1',company,world,recent:[],decisions:{}});
    let current={...play(1),spellOptions:[id],selectedSpells:[]},releaseSpell;
    await page.route('http://pilot.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign') {
        const body=route.request().postDataJSON();
        if(body.verb) {
          sent.push(body);const revision=current.revision+1;
          if(body.verb==='SHEET')current={...play(revision),sheet:body.input,spellOptions:[],selectedSpells:body.input.spells??[],activity:{kind:'DUEL',person}};
          else if(body.verb==='CONFIRM')current={...current,revision,activity:null,runtime:structuredClone(runtime),...(outcome==='fifth'?{growth:fifthView('EARNED',basis).growth}:{}),battle:{
            next:'p1',acting:'p1',reaction:false,ended:false,round:1,distance:action==='SHOCKING_GRASP'?5:30,canAct:true,canMove:true,hit:null,damage:null,dice:[],person,
            members:[{id:'p1',name:caster,x:0,y:0,down:false},{id:'resident:opening',name:person,x:action==='SHOCKING_GRASP'?5:30,y:0,down:false}],
            legal:[...(selected?[action+':resident:opening']:[]),'END_TURN']}};
          else if(body.verb==='BATTLE'&&body.input.order===action+':resident:opening') {
            await new Promise(resolve=>{releaseSpell=resolve;});
            if(outcome==='refused')return route.fulfill({status:400,json:{status:400}});
            const save=action==='SACRED_FLAME',success=['succeeded','potent-save','potent-save-zero'].includes(outcome),automaticFailure=outcome==='automatic';
            current={...current,revision,runtime:{...runtime,resources:[{pool:'ACTION',left:0,maximum:1}]},battle:{...current.battle,
              canAct:false,hit:save?null:!outcome.startsWith('potent-miss'),damage:outcome.endsWith('-zero')?0:outcome.startsWith('potent-')?3:success?0:6,dice:automaticFailure?[6]:success?[18]:[4,6],legal:['END_TURN'],
              ...(['RAY_OF_FROST','SHOCKING_GRASP'].includes(action)&&!outcome.startsWith('potent-miss')?{spellRiders:[{source:'p1',target:'resident:opening',spell:id}]}:{}),
              ...(outcome.startsWith('potent-')?{potentCantrip:true}:{}),
              ...(save?{spellSave:{target:'resident:opening',ability:'DEX',dc:13,success,automaticFailure}}:{})}};
          }
          else if(body.verb==='BATTLE'&&body.input.order==='END_TURN') {
            const {spellSave,spellRiders,potentCantrip,...prior}=current.battle;current={...current,revision,battle:{...prior,ended:true,outcome:'TRUCE',legal:[],hit:null,damage:null,dice:[]}};
          }
          else if(body.verb==='PASS')current={phase:'HANDOFF',revision,seat:'p2'};
          else if(body.verb==='REVEAL')current={...play(revision),seat:'p2',spellOptions:[],selectedSpells:[]};
          else throw Error('Unexpected fixture command: '+body.verb);
        }
        return route.fulfill({json:{status:200,view:current}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const resource=path==='/'?new URL('campaign.html',browserRoot):path.startsWith('/client/')?new URL(path.slice(8),browserRoot):new URL(path.slice(1),artRoot);
      return route.fulfill({body:await readFile(resource),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',jpg:'image/jpeg',woff2:'font/woff2'}[resource.pathname.split('.').at(-1)]});
    });
    await page.goto('http://pilot.test/');await page.locator('[name=spells]').waitFor();if(locale==='EN')await page.locator('#lang').click();
    const t=words[locale],choice=page.getByRole('checkbox',{name:t[id],exact:true});
    assert.equal(await choice.isChecked(),true);await choice.setChecked(selected);
    await page.locator('[name=background]').selectOption('SOLDIER');
    const skills=basis==='WARLOCK'?['ARCANA','DECEPTION']:basis==='DRUID'?['NATURE','MEDICINE']:basis==='WIZARD'?['ARCANA','INVESTIGATION']:basis==='SORCERER'?['ARCANA','PERSUASION']:['MEDICINE','PERSUASION'];
    for(const input of await page.locator('[name=classSkills]').all())await input.uncheck();
    for(const skill of skills)await page.locator(`[name=classSkills][value=${skill}]`).check();
    await page.locator('[name=defense]').selectOption('STANDARD');
    await page.locator('[name=order]').selectOption(basis==='CLERIC'?'THAUMATURGE':basis==='DRUID'?'MAGICIAN':'NONE');
    await page.locator('#lang').click();await page.locator('#lang').click();assert.equal(await choice.isChecked(),selected);assert.equal(sent.length,0);
    await page.getByRole('button',{name:t.saveSheet,exact:true}).click();await page.locator('[name=speed]').waitFor();
    assert.deepEqual(sent.at(-1).input.spells,selected?[id]:undefined);
    assert.equal(Object.hasOwn(sent.at(-1).input,'spells'),selected);assert.equal(await page.locator('[name=spells]').count(),0);
    if(selected)assert.ok((await page.locator('#campaign-sheet').textContent()).includes(t.selectedSpells));
    await page.locator('[name=speed]').selectOption('30');await page.getByRole('button',{name:t.confirmActivity,exact:true}).click();
    await page.getByRole('button',{name:t.END_TURN,exact:true}).waitFor();
    const cast=page.getByRole('button',{name:new RegExp('^'+t[action])});assert.equal(await cast.count(),selected?1:0);
    if(selected) {
      assert.ok((await cast.textContent()).includes(t.target+': '+person));assert.ok((await cast.textContent()).includes(t[action+'Cost']));
      await page.evaluate(()=>document.fonts.ready);
      await cast.scrollIntoViewIfNeeded();
      assert.equal(await cast.getAttribute('data-spell'),action);
      const emblem='/art/spell-'+spell+'.png';
      if(!['RAY_OF_FROST','SHOCKING_GRASP'].includes(action))assert.ok(await cast.evaluate(async(node,path)=>{
        const image=new Image();image.src=path;await image.decode();
        return getComputedStyle(node,'::before').backgroundImage.includes(path);
      },emblem));
      // The title, target and cost used to shrink into separate one-letter columns.
      const splitWords=await cast.evaluate(node=>{
        const tree=document.createTreeWalker(node,NodeFilter.SHOW_TEXT),split=[];
        for(let text=tree.nextNode();text;text=tree.nextNode()) {
          for(const match of text.data.matchAll(/\p{L}{3,}/gu)) {
            const range=document.createRange();
            range.setStart(text,match.index);range.setEnd(text,match.index+match[0].length);
            if(range.getClientRects().length>1)split.push(match[0]);
          }
        }
        return split;
      });
      assert.deepEqual(splitWords,[],locale+' '+action+' split words inside the action button');
      assert.ok(await cast.evaluate(node=>{const r=node.getBoundingClientRect();return r.height>=48&&node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
      assert.equal(await cast.getAttribute('aria-describedby'),action+'-cost '+action+'-help');
      assert.equal(await page.locator('#'+action+'-help').textContent(),t[action+(outcome==='fifth'?'HelpFifth':'Help')]);
      const input=page.locator('[name=words]');await input.fill('Unsent fixture intention');const before=sent.length;
      await cast.click();await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='true');
      assert.equal(await cast.isDisabled(),true);assert.equal(await input.inputValue(),'Unsent fixture intention');
      await cast.dispatchEvent('click');assert.equal(sent.length,before+1);releaseSpell();
      await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');
      assert.deepEqual(sent.at(-1).input,{order:action+':resident:opening'});
      if(outcome==='refused') {
        await page.getByRole('alert').filter({hasText:t.invalid}).waitFor();assert.deepEqual(current.runtime,runtime);
        await page.getByRole('button',{name:t.refresh,exact:true}).click();await cast.waitFor();
        assert.equal(sent.filter(row=>row.verb==='BATTLE').length,1);
      } else {
        assert.equal(await cast.count(),0);assert.equal(current.runtime.slots[0].used,0);assert.equal(current.runtime.resources[0].left,0);
        if(action==='SACRED_FLAME') {
          await page.getByText(t.spellSave,{exact:true}).waitFor();
          const label=t[outcome==='automatic'?'saveAutomaticFailure':successOutcome(outcome)?'saveSuccess':'saveFailure'];
          assert.ok((await page.locator('#campaign-sheet').textContent()).includes(person+' · '+t.DEX+' · '+t.dc+' 13 · '+label));
          assert.equal(await page.getByText(t.attackOutcome,{exact:true}).count(),0);assert.equal(await page.getByText(t.hit,{exact:true}).count(),0);
          assert.equal(await page.getByText(t.miss,{exact:true}).count(),0);
          if(outcome==='succeeded')assert.equal(current.battle.damage,0);
          if(outcome==='automatic')assert.deepEqual(current.battle.dice,[6]);
          await page.screenshot({path:join(proofRoot,locale+'-'+outcome+'.png'),fullPage:true});
          await page.reload();await page.getByText(t.spellSave,{exact:true}).waitFor();
        } else {
          await page.getByText(t[outcome.startsWith('potent-miss')?'miss':'hit'],{exact:true}).waitFor();
          if(['RAY_OF_FROST','SHOCKING_GRASP'].includes(action)&&!outcome.startsWith('potent-miss')) {
            await page.getByText(t.spellRiders,{exact:true}).click();
            await page.getByText(t[action+'Rider'],{exact:true}).waitFor();
            await page.reload();await page.getByText(t.spellRiders,{exact:true}).click();
            await page.getByText(t[action+'Rider'],{exact:true}).waitFor();
            await page.screenshot({path:join(proofRoot,locale+'-'+spell+'-'+outcome+'.png'),fullPage:true});
          }
        }
        if(outcome.startsWith('potent-')) {
          const row=page.locator('#campaign-sheet section.fact').filter({has:page.getByText(t.damage,{exact:true})});
          assert.equal(await row.locator('p').textContent(),outcome.endsWith('-zero')?'0':'3');
          assert.equal(await page.getByText(t.potentCantrip,{exact:true}).count(),1);
          assert.equal(await page.getByText(t.potentCantripResult,{exact:true}).count(),1);
          assert.equal(await page.getByText(t.spellRiders,{exact:true}).count(),0);
          await page.reload();await page.getByText(t[outcome.startsWith('potent-miss')?'miss':'spellSave'],{exact:true}).waitFor();
          await page.screenshot({path:join(proofRoot,locale+'-'+spell+'-'+outcome+'.png'),fullPage:true});
        }
      }
    }
    await page.getByRole('button',{name:t.END_TURN,exact:true}).click();await page.getByText(t.TRUCE,{exact:true}).waitFor();
    assert.equal(await page.getByText(t.spellSave,{exact:true}).count(),0);
    await page.reload();await page.getByText(t.TRUCE,{exact:true}).waitFor();
    await page.locator('[name=next]').selectOption('p2');await page.getByRole('button',{name:t.pass,exact:true}).click();
    await page.getByRole('button',{name:t.reveal,exact:true}).waitFor();assert.equal((await page.locator('#campaign-sheet').textContent()).includes(t[id]),false);
    // The sealed handoff is independent of the previous turn, even on a locale switch.
    const sentAtHandoff=sent.length;
    const verifySeal=async language=>{
      const labels=words[language],stage=page.locator('#stage');
      assert.deepEqual(await stage.getByRole('button').allTextContents(),[labels.reveal]);
      assert.equal((await stage.textContent()).replace(/\s/g,''),(labels.handoff+labels.p2+labels.reveal).replace(/\s/g,''));
      assert.equal(await stage.locator('input,textarea,select,details').count(),0);
      assert.equal(sent.length,sentAtHandoff);
    };
    await verifySeal(locale);
    await page.locator('#lang').click();await verifySeal(locale==='RU'?'EN':'RU');
    await page.locator('#lang').click();await verifySeal(locale);
    if(outcome==='failed') {
      await page.evaluate(async()=>{
        await document.fonts.ready;
        for(const name of ['sealed-handoff.jpg','sealed-handoff-wide.png','hearth-brass.png']){
          const art=new Image();art.src='/art/'+name;await art.decode();
        }
      });
      for(const [w,h] of [[320,568],[390,844],[412,915],[844,390],[1440,900]]) {
        await page.setViewportSize({width:w,height:h});
        const reveal=page.getByRole('button',{name:t.reveal,exact:true});
        await reveal.waitFor();
        assert.ok(await reveal.evaluate(node=>getComputedStyle(node).borderImageSource.includes('/art/hearth-brass.png')));
        assert.ok(await page.evaluate(path=>getComputedStyle(document.body,'::before').backgroundImage.includes(path),
          w>h?'/art/sealed-handoff-wide.png':'/art/sealed-handoff.jpg'));
        const bounds=await reveal.boundingBox();
        assert.ok(bounds.width>=48 && bounds.height>=48 && bounds.x>=0 && bounds.y>=0
          && bounds.x+bounds.width<=w+1 && bounds.y+bounds.height<=h+1,JSON.stringify({w,h,bounds}));
        assert.ok(await reveal.evaluate(node=>{const r=node.getBoundingClientRect();return node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
        await page.screenshot({path:join(proofRoot,locale+'-sealed-'+w+'x'+h+'.png')});
      }
      await page.setViewportSize({width,height});
    }
    assert.equal(await cast.count(),0);await page.reload();await page.getByRole('button',{name:t.reveal,exact:true}).click();
    await page.locator('[name=strength]').waitFor();assert.equal(await page.locator('[name=spells]').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.deepEqual(errors,outcome==='refused'?['Failed to load resource: the server responded with a status of 400 (Bad Request)']:[]);
    cases.push({locale,spell,outcome,width,height,commands:sent.map(item=>item.verb),errors});await context.close();
  }
} finally {await browser.close();}
const receipt={boundary:'Production browser modules with isolated API fixtures; no Kotlin or physical-phone acceptance.',cases};
await writeFile(join(proofRoot,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt,null,2));
