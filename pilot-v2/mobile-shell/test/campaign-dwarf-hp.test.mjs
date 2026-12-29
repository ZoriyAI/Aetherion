import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CampaignClient,validateCampaignView} from '../src/browser/campaign-client.mjs';
import {validateGrowthView,growthRecord} from '../src/browser/campaign-growth.mjs';
import {speciesKeys} from '../src/browser/campaign-species.mjs';
import {words} from '../src/browser/campaign-words.mjs';

// Public SHEET response from the retained isolated read of the WebKit failure, with all story text and identities replaced.
const response=()=>JSON.parse(readFileSync(new URL('./fixtures/dwarf-sheet-response.json',import.meta.url),'utf8'));
const gains=(view,mode,die,modifier,face=null)=>{
  const species=view.company.heroes.find(hero=>hero.seat===view.seat).species;
  const bonus=species==='DWARF'?1:0;
  view.growth={level:mode==='EARNED'?2:1,mode,die,modifier,fixedGain:Math.max(1,die/2+1+modifier)+bonus,
    evidence:mode==='CHOOSE'||mode==='EARNED'?'Synthetic achievement':null,face,
    gain:mode==='EARNED'?(face===null?Math.max(1,die/2+1+modifier):Math.max(1,face+modifier))+bonus:null};
  return view;
};

test('real SHEET response shape accepts dwarf WARLOCK CON13 runtime10 and WAIT fixedGain7',()=>{
  const body=response(),view=body.view;
  assert.equal(view.revision,3);assert.equal(view.company.heroes[0].species,'DWARF');
  assert.equal(view.company.heroes[0].basis,'WARLOCK');assert.equal(view.sheet.constitution,13);
  assert.deepEqual([view.runtime.currentHp,view.runtime.maxHp],[10,10]);
  assert.deepEqual(view.growth,{level:1,mode:'WAIT',die:8,modifier:1,fixedGain:7,evidence:null,face:null,gain:null});
  assert.equal(validateCampaignView(view),view);
});

test('legacy dwarf server projections are accepted across die and gain modes',()=>{
  for(const die of [6,8,10,12])for(const modifier of [-5,0,5]){
    for(const mode of ['REVIEW','WAIT','CHOOSE','LOCKED'])validateGrowthView(gains(response().view,mode,die,modifier));
    for(const face of [null,1,die])validateGrowthView(gains(response().view,'EARNED',die,modifier,face));
  }
  const minimum=gains(response().view,'EARNED',6,-5,1);
  assert.equal(minimum.growth.gain,2);validateGrowthView(minimum);
});

test('legacy server projections remain independent of names and other seats',()=>{
  for(const species of [...speciesKeys.filter(id=>id!=='DWARF'),undefined]){
    const view=response().view;view.company.heroes[0].character='Dwarf';
    if(species===undefined)delete view.company.heroes[0].species;else view.company.heroes[0].species=species;
    view.company.heroes[1].species='DWARF';delete view.company.heroes[1].elvenLineage;
    gains(view,'EARNED',8,1,1);assert.equal(view.growth.fixedGain,6);assert.equal(view.growth.gain,2);validateGrowthView(view);
  }
  const second=response().view;second.seat='p2';gains(second,'WAIT',8,1);
  assert.equal(second.growth.fixedGain,6);validateGrowthView(second);
});

test('legacy dwarf response checks structure while Kotlin owns bonus and clamp arithmetic',()=>{
  for(const patch of [{fixedGain:0},{fixedGain:1.5},{hpPerLevel:1},{species:'DWARF'}]){
    const view=response().view;Object.assign(view.growth,patch);
    assert.throws(()=>validateGrowthView(view),/INVALID_RESPONSE/);
  }
  for(const gain of [1,3]){
    const view=gains(response().view,'EARNED',6,-5,1);view.growth.gain=gain;
    validateGrowthView(view);
  }
  for(const fixedGain of [6,8]) { const view=response().view;view.growth.fixedGain=fixedGain;validateGrowthView(view); }
});

test('read-only client resume adopts the exact valid dwarf response without losing the saved sheet',async()=>{
  const body=response(),sent=[],client=new CampaignClient({fetcher:async(_,request)=>{
    sent.push(request.body);return {ok:true,status:200,json:async()=>body};
  }});
  assert.equal(await client.resume(),true);assert.deepEqual(sent,['{}']);assert.equal(client.fault,null);
  assert.deepEqual(client.view,body.view);assert.equal(client.pending,null);
});

class Element {
  constructor(){this.children=[];this.attributes={};}
  append(node){this.children.push(node);}
  setAttribute(key,value){this.attributes[key]=value;}
  set textContent(value){this.text=String(value);}
  get textContent(){return (this.text??'')+' '+this.children.map(node=>node.textContent).join(' ');}
}
for(const locale of ['RU','EN'])test(locale+' legacy dwarf offer displays server fixed gain and die without rederiving bonus',()=>{
  const view=gains(response().view,'CHOOSE',8,1),root=new Element(),actions=new Element();
  const add=(parent,tag,text='')=>{const node=new Element();node.textContent=text;parent.append(node);return node;};
  const button=(parent,key)=>add(parent,'button',words[locale][key]??key);
  growthRecord(root,{client:{view},add,button,actions,t:key=>words[locale][key]??key,send(){}});
  assert.ok(root.textContent.includes(words[locale].oneDie+'8'));assert.equal(root.textContent.includes('8 + 1 + 1'),false);assert.ok(root.textContent.includes('+7'));
});
