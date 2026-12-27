// Production browser modules with isolated API fixtures; no Kotlin or human acceptance claim.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {words} from '../src/browser/campaign-words.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const output=process.env.VERSATILE_PROOF_DIR;
if(!output)throw Error('VERSATILE_PROOF_DIR_REQUIRED');
const files=new URL('../src/browser/',import.meta.url),assets=new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const gameId='b'.repeat(32);
function fixture(grouped){
  const view={phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'Fixture',heroes:[
    {seat:'p1',character:'Hero',basis:'FIGHTER'},{seat:'p2',character:'Other',basis:'FIGHTER'}]},
    world:{place:'Harbor',person:'Keeper',need:'Need',opening:'Opening',central:'Opportunity',side:'Side'},
    people:[{person:'Keeper',need:'Need',down:false,wounded:false},{person:'Scout',need:'Need',down:false,wounded:false}],recent:[],decisions:{},
    battle:{person:'Keeper',next:'p1',reaction:false,ended:false,round:2,distance:5,canAct:true,canMove:true,hit:null,damage:null,dice:[],
      legal:grouped?['WEAPON:resident:opening','WEAPON_2H:resident:opening','SAP_2H:resident:second','TOPPLE_2H:resident:second',
        'PUSH5_2H:resident:second','PUSH10_2H:resident:second','END_TURN']:['WEAPON','WEAPON_2H','END_TURN']}};
  if(grouped)Object.assign(view.battle,{acting:'p1',members:[{id:'p1',name:'Hero',x:0,y:0,down:false},
    {id:'p2',name:'Other',x:0,y:-5,down:false},{id:'resident:opening',name:'Keeper',x:5,y:0,down:false},
    {id:'resident:second',name:'Scout',x:-5,y:0,down:false}]});
  return view;
}
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-proxy-server','--no-sandbox']});
const cases=[];
async function layout(page,control){
  await control.scrollIntoViewIfNeeded();const bounds=await control.boundingBox();assert.ok(bounds.height>=48&&bounds.width>=44);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await page.locator('#campaign-sheet').evaluate(el=>el.scrollWidth>el.clientWidth),false);
  const description=await control.evaluate(el=>document.getElementById(el.getAttribute('aria-describedby'))?.textContent);
  assert.ok(description);
}
try{
  for(const locale of ['RU','EN'])for(const viewport of [{width:390,height:844},{width:412,height:915}])for(const grouped of [false,true]){
    const context=await browser.newContext({viewport,hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(6000);
    const errors=[],sent=[];let current=fixture(grouped);
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('http://versatile.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/campaign'){
        const body=route.request().postDataJSON();
        if(body.verb){
          assert.equal(body.expected,current.revision);assert.equal(body.seat,current.seat);
          assert.ok(/^[0-9a-f]{32}$/.test(body.operation));assert.equal(body.gameId,gameId);
          if(body.verb==='BATTLE'){
            assert.deepEqual(Object.keys(body.input),['order']);assert.ok(current.battle.legal.includes(body.input.order));
          }else if(body.verb==='REACT'){
            const mastery=body.input.mastery;assert.deepEqual(body.input,{accept:true,weapon:true,twoHands:true,...(mastery?{mastery}:{})});
            assert.ok(current.battle.legal.includes('ACCEPT_'+(mastery??'WEAPON')+'_2H'));
          }else throw Error('Unexpected fixture command '+body.verb);
          sent.push(body);current={...current,revision:current.revision+1};
        }
        return route.fulfill({json:{status:200,view:current,gameId}});
      }
      if(path==='/favicon.ico')return route.fulfill({status:204});
      const url=path==='/'?new URL('campaign.html',files):path.startsWith('/client/')?new URL(path.slice(8),files):new URL(path.slice(1),assets);
      const ext=url.pathname.split('.').at(-1);return route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://versatile.test/');await page.getByRole('button',{name:words.RU.WEAPON_2H+(grouped?' · '+words.RU.target+': Keeper':''),exact:true}).waitFor();
    if(locale==='EN')await page.locator('#lang').click();const t=words[locale];
    const action=(key,target=null)=>page.getByRole('button',{name:t[key]+(target?' · '+t.target+': '+target:''),exact:true});
    assert.equal(sent.length,0);
    await layout(page,action('WEAPON_2H',grouped?'Keeper':null));
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-'+(grouped?'group':'duel')+'-attack.png',fullPage:true});
    for(const order of current.battle.legal.filter(key=>key.startsWith('WEAPON')||key.includes('_2H'))){
      const key=order.split(':')[0],target=grouped?(order.endsWith('resident:second')?'Scout':'Keeper'):null;
      if(key.endsWith('_2H'))await layout(page,action(key,target));
      const before=sent.length;await action(key,target).click();
      await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');
      assert.equal(sent.length,before+1);assert.deepEqual(sent.at(-1).input,{order});
    }
    const commands=sent.length;await page.locator('#lang').click();await page.locator('#lang').click();assert.equal(sent.length,commands);
    await page.reload();await action('WEAPON_2H',grouped?'Keeper':null).waitFor();assert.equal(sent.length,commands);
    current={...current,revision:current.revision+1,battle:{...current.battle,reaction:true,
      legal:['ACCEPT_WEAPON','ACCEPT_WEAPON_2H','ACCEPT_SAP_2H','ACCEPT_TOPPLE_2H','DECLINE']}};
    await page.reload();await action('ACCEPT_WEAPON_2H').waitFor();
    await layout(page,action('ACCEPT_WEAPON_2H'));
    await page.screenshot({path:output+'/'+locale+'-'+viewport.width+'-'+(grouped?'group':'duel')+'-reaction.png',fullPage:true});
    for(const mastery of [undefined,'SAP','TOPPLE']){
      const key='ACCEPT_'+(mastery??'WEAPON')+'_2H';await layout(page,action(key));const before=sent.length;
      await action(key).click();await page.waitForFunction(()=>document.querySelector('#stage').getAttribute('aria-busy')==='false');
      assert.equal(sent.length,before+1);assert.deepEqual(sent.at(-1).input,{accept:true,weapon:true,twoHands:true,...(mastery?{mastery}:{})});
    }
    current={...current,revision:current.revision+1,battle:{...current.battle,legal:['ACCEPT_WEAPON','DECLINE']}};
    await page.reload();await action('acceptWeaponReaction').waitFor();
    for(const key of ['ACCEPT_WEAPON_2H','ACCEPT_SAP_2H','ACCEPT_TOPPLE_2H'])assert.equal(await action(key).count(),0);
    assert.equal(await page.locator('#versatile-attack-help').count(),0);
    current={phase:'HANDOFF',revision:current.revision+1,seat:'p2'};await page.reload();await action('reveal').waitFor();
    assert.equal(await page.locator('#versatile-attack-help').count(),0);
    for(const text of ['Keeper','Scout',t.WEAPON_2H,t.ACCEPT_WEAPON_2H])assert.equal((await page.locator('#stage').textContent()).includes(text),false);
    assert.deepEqual(errors,[]);
    cases.push({locale,viewport,grouped,kind:'synthetic_browser_fixture',commands:sent.length,ordinaryOneHand:true,
      explicitTwoHand:true,targetIdentity:grouped,masteryTwoHand:grouped,reactionTwoHand:true,reload:true,
      languageSwitchNoAction:true,onlyOfferedLegal:true,handoffClears:true,touchControls:true,horizontalOverflow:false,consoleErrors:0});
    await context.close();
  }
  await writeFile(output+'/mobile-versatile-browser.json',JSON.stringify({kind:'synthetic_browser_fixture',cases},null,2));
  console.log(JSON.stringify({cases:cases.length,status:'PASS',kind:'synthetic_browser_fixture'}));
}finally{await browser.close();}
