import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCampaignView,commandFor,validateRecovery,CampaignClient} from '../src/browser/campaign-client.mjs';
import {growthRecord,growthDecision,growthInput} from '../src/browser/campaign-growth.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {spellSlots} from '../src/browser/campaign-check-display.mjs';
const subclasses={BARBARIAN:'BERSERKER',BARD:'LORE',CLERIC:'LIFE',DRUID:'LAND',FIGHTER:'CHAMPION',MONK:'OPEN_HAND',PALADIN:'DEVOTION',RANGER:'HUNTER',ROGUE:'THIEF',SORCERER:'DRACONIC',WARLOCK:'FIEND',WIZARD:'EVOKER'};
const operation='a'.repeat(32),gameId='b'.repeat(32);
function view(basis='FIGHTER',mode='CHOOSE') {
  return {phase:'PLAY',revision:8,seat:'p1',company:{starter:'p1',premise:'World',heroes:[{seat:'p1',character:'Own hero',basis}]},
    world:{place:'Place',person:'Person',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},sheet:{strength:15},
    growth:{level:mode==='EARNED'?3:2,mode:'EARNED',die:10,modifier:1,fixedGain:7,evidence:'First achievement',face:2,gain:3,
      third:{mode,basis,fixedGain:17,rollGains:[41,42,43,44,45,46,47,48,49,50],subclass:subclasses[basis],evidence:['CHOOSE','EARNED'].includes(mode)?'New achievement':null,face:null,gain:mode==='EARNED'?17:null}}};
}
for(const [basis,subclass]of Object.entries(subclasses))test(basis+' third growth validates exact evidence and personal subclass decision',()=>{
  for(const mode of ['WAIT','LOCKED','REVIEW','CHOOSE','EARNED'])validateCampaignView(view(basis,mode));
  const ready=view(basis);
  for(const decision of ['FIXED','ROLL']){
    const input={decision,subclass},command=commandFor(ready,'GROWTH',input,null,operation,gameId);
    assert.deepEqual(validateRecovery(command),command);assert.equal(growthDecision(ready,'GROWTH',input),true);
    assert.throws(()=>commandFor(ready,'GROWTH',{decision},null,operation),/INVALID_COMMAND/);
  }
  assert.equal(growthDecision(view(basis,'REVIEW'),'GROWTH',{decision:'REVIEW'}),true);
  for(const input of [{decision:'REVIEW',subclass},{decision:'ROLL',subclass:'BAD'},{decision:'FIXED',subclass,fightingStyle:'DEFENSE'},
    {decision:'ROLL',subclass,face:10},{decision:'ROLL',subclass,gain:7}])assert.equal(growthInput(input),false);
  for(const patch of [{mode:'BAD'},{subclass:'BAD'},{basis:'UNKNOWN'},
    {evidence:null},{evidence:''},{face:1},{gain:7},{xp:900}])assert.throws(()=>validateCampaignView({...ready,growth:{...ready.growth,third:{...ready.growth.third,...patch}}}),/INVALID_RESPONSE/);
  const earned=view(basis,'EARNED');
  validateCampaignView({...earned,growth:{...earned.growth,third:{...earned.growth.third,face:1,gain:41}}});
  for(const patch of [{level:2},{third:undefined},{mode:'CHOOSE'},{third:{...earned.growth.third,face:11,gain:12}},
    {third:{...earned.growth.third,gain:8}},{third:{...earned.growth.third,evidence:null}}])
    assert.throws(()=>validateCampaignView({...earned,growth:{...earned.growth,...patch}}),/INVALID_RESPONSE/);
  assert.throws(()=>validateCampaignView({...ready,activity:{kind:'SHORT'}}),/INVALID_RESPONSE/);
  assert.equal(growthDecision({...ready,activity:{kind:'SHORT'}},'GROWTH',{decision:'ROLL',subclass}),false);
});
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};}
  append(node){this.children.push(node);}
  setAttribute(key,value){this.attributes[key]=value;}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
}
const walk=node=>[node,...node.children.flatMap(walk)];
function render(view,locale){
  const parent=new Element('main'),actions=new Element('nav'),sent=[];
  const t=key=>{assert.ok(Object.hasOwn(words[locale],key),key);return words[locale][key];};
  const add=(parent,tag,text='')=>{const node=new Element(tag);node.textContent=text;parent.append(node);return node;};
  const button=(parent,key,onclick)=>{const node=add(parent,'button',t(key));node.onclick=onclick;return node;};
  growthRecord(parent,{client:{view},actions,add,button,t,send:(verb,input)=>sent.push({verb,input})});
  return {parent,actions,sent,t};
}
for(const locale of ['RU','EN'])for(const [basis,subclass]of Object.entries(subclasses))test(locale+' '+basis+' third growth requires explicit choice and preserves both award results',()=>{
  const {parent,actions,sent,t}=render(view(basis),locale);
  const choice=walk(parent).find(node=>node.name==='growthSubclass');
  assert.ok(choice);assert.equal(Boolean(choice.checked),false);
  const section=walk(parent).find(node=>node.id==='growth-third');
  assert.equal(section.children[1].id,'growth-subclass');
  const controls=walk(actions).filter(node=>node.attributes['data-action']?.startsWith('growth-third-'));
  assert.equal(controls.length,2);assert.ok(controls.every(node=>node.disabled));
  const step=walk(parent).find(node=>node.id==='growth-subclass-step'),clear=walk(parent).find(node=>node.id==='growth-subclass-clear');
  assert.ok(step);assert.equal(step.textContent,t('growthSubclassPending'));assert.ok(clear);assert.equal(clear.hidden,true);
  assert.equal(parent.textContent.includes(t('growthDefer')),false);
  controls[0].onclick();assert.equal(sent.length,0);
  choice.checked=true;choice.onchange();assert.ok(controls.every(node=>!node.disabled));
  assert.equal(step.textContent,t('growthSubclassReady'));assert.equal(clear.hidden,false);assert.deepEqual(sent,[]);
  clear.onclick();assert.equal(choice.checked,false);assert.ok(controls.every(node=>node.disabled));
  assert.equal(step.textContent,t('growthSubclassPending'));assert.equal(clear.hidden,true);assert.deepEqual(sent,[]);
  choice.checked=true;choice.onchange();
  assert.ok(controls[0].textContent.includes(t('growthThirdFixed')));assert.ok(controls[1].textContent.includes(t('growthThirdRoll')));
  controls[1].onclick();assert.deepEqual(sent,[{verb:'GROWTH',input:{decision:'ROLL',subclass}}]);
  assert.ok(parent.textContent.includes(t('growthSubclass'+subclass)));
  assert.ok(parent.textContent.includes(t('growthSubclass'+subclass+'Help')));
  const earned=render(view(basis,'EARNED'),locale);
  assert.ok(earned.parent.textContent.includes('First achievement'));assert.ok(earned.parent.textContent.includes('New achievement'));
  assert.ok(earned.parent.textContent.includes('+3'));assert.ok(earned.parent.textContent.includes('+17'));
  assert.ok(earned.parent.textContent.includes(t('growthThirdEARNED')));
  assert.equal(walk(earned.actions).filter(node=>node.tagName==='button').length,0);
});
for(const locale of ['RU','EN'])test(locale+' real slot renderer retains full, pact and half-caster level3 shapes',()=>{
  for(const rows of [[{circle:1,maximum:4},{circle:2,maximum:2}],[{circle:2,maximum:2}],[{circle:1,maximum:3}]]){
    const {parent,t}=render(view(),locale),shown=[];
    const add=(parent,tag,text)=>{const node=new Element(tag);node.textContent=text??'';parent.append(node);return node;};
    spellSlots(parent,rows.map(row=>({...row,used:1,shortRestRecovery:0})),{add},t,(key,value)=>shown.push([key,value]));
    assert.deepEqual(shown.filter(([key])=>key==='circle').map(([,value])=>value),rows.map(row=>row.circle));
    assert.deepEqual(shown.filter(([key])=>key==='usedSlots').map(([,value])=>value),rows.map(row=>'1 / '+row.maximum));
  }
});


test('third ROLL recovery preserves exact subclass and becomes stale after earned award',()=>{
  const ready=view(),input={decision:'ROLL',subclass:'CHAMPION'};
  const command=commandFor(ready,'GROWTH',input,null,operation,gameId);
  const storage={getItem:()=>JSON.stringify(command)};
  const restored=new CampaignClient({storage});restored.gameId=gameId;restored.view=ready;
  assert.deepEqual(restored.pending,command);assert.equal(restored.isPendingStale(ready),false);
  assert.equal(restored.isPendingStale({...ready,growth:{...ready.growth,third:{...ready.growth.third,mode:'WAIT',evidence:null}}}),true);
  assert.equal(restored.isPendingStale(view('FIGHTER','EARNED')),true);
  assert.equal(growthDecision(ready,'GROWTH',{decision:'ROLL',subclass:'THIEF'}),false);
});
test('all gain values are server projections, including Draconic, without client formulas',()=>{
  for(const basis of ['FIGHTER','SORCERER']){
    const current=view(basis,'EARNED');
    current.growth.third.fixedGain=707;current.growth.third.gain=707;
    current.growth.third.rollGains=[101,307,211,415,809,613,719,823,929,1031];
    validateCampaignView(current);
    for(const [index,gain]of current.growth.third.rollGains.entries()){
      Object.assign(current.growth.third,{face:index+1,gain});validateCampaignView(current);
      assert.throws(()=>validateCampaignView({...current,growth:{...current.growth,third:{...current.growth.third,gain:17}}}),/INVALID_RESPONSE/);
    }
    current.growth.third.face=null;current.growth.third.gain=707;
    const {parent}=render(current,'EN');assert.ok(parent.textContent.includes('+707'));
  }
});
test('third projection rejects absent extra and malformed table fields without guessing rules',()=>{
  const current=view();
  for(const patch of [{basis:'ROGUE'},{basis:null},{fixedGain:0},{fixedGain:1.5},{fixedGain:'17'},
    {rollGains:null},{rollGains:[]},{rollGains:[41,42]},{rollGains:[41,42,43,44,45,46,47,48,49,50,51]},
    {rollGains:[41,42,43,44,45,46,47,48,49,0]},{rollGains:[41,42,43,44,45,46,47,48,49,1.5]},
    {rollGains:[41,42,43,44,45,46,47,48,49,'50']},{subclass:'toString'},{rollGains:new Array(10)}])
    assert.throws(()=>validateCampaignView({...current,growth:{...current.growth,third:{...current.growth.third,...patch}}}),/INVALID_RESPONSE/);
  for(const key of Object.keys(current.growth.third)){
    const third={...current.growth.third};delete third[key];
    assert.throws(()=>validateCampaignView({...current,growth:{...current.growth,third}}),/INVALID_RESPONSE/);
  }
});
