import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ArtifactError,createArtifactState,attuneArtifact,unattuneArtifact,breakCurseBinding,
  castChargedArtifact,rechargeArtifacts,applyArtifactAuras,damageWithTempHp,
  castArtifactScroll,resolveSentientConflict,craftArtifact,frostWand,dawnAmulet,valorBanner,
} from '../src/artifacts.ts';
import type {Artifact,ArtifactRNG,ArtifactState} from '../src/artifacts.ts';

const high:ArtifactRNG=(_min,max)=>max;
const low:ArtifactRNG=min=>min;
const noRoll:ArtifactRNG=()=>{throw new Error('Unexpected random draw');};
const context={level:5,proficiency:3,distanceFt:0,combatId:'combat1',turnId:'turn1'};
const base=(id:string,extra:Partial<Artifact>={}):Artifact=>({id,templateId:id,name:id,rarity:'uncommon',requiresAttunement:true,...extra});
const tune=(state:ArtifactState,id:string,level=5)=>attuneArtifact(state,id,{shortRestCompleted:true,level});
const rejects=(fn:()=>unknown,code:string)=>assert.throws(fn,(e:Error)=>e instanceof ArtifactError&&e.code===code);

test('attunement requires a short rest, rejects duplicate templates and caps at three',()=>{
  const initial=createArtifactState([base('ring1',{templateId:'protection'}),base('ring2',{templateId:'protection'}),base('cloak'),base('staff'),base('fourth')]);
  const before=JSON.stringify(initial);
  rejects(()=>attuneArtifact(initial,'ring1',{shortRestCompleted:false,level:3}),'attunement-needs-short-rest');
  let state=tune(initial,'ring1');assert.equal(initial.attunedIds.length,0);
  assert.deepEqual(tune(state,'ring1'),state);rejects(()=>tune(state,'ring2'),'duplicate-attunement');
  state=tune(tune(state,'cloak'),'staff');assert.equal(state.attunedIds.length,3);rejects(()=>tune(state,'fourth'),'attunement-cap');
  const released=unattuneArtifact(state,'cloak');assert.equal(released.attunedIds.length,2);assert.equal(state.attunedIds.length,3);assert.equal(tune(released,'fourth').attunedIds.length,3);
  assert.equal(JSON.stringify(initial),before);
});

test('charged spell scales two d6 up to four d6, uses PB for noncasters and preserves source',()=>{
  const state=tune(createArtifactState([frostWand('wand')]),'wand');const before=JSON.stringify(state);
  const cast=castChargedArtifact(state,'wand',3,{level:3,proficiency:2},high);
  assert.equal(cast.damage,24);assert.equal(cast.damageType,'cold');assert.equal(cast.slowFt,10);assert.equal(cast.attackBonus,2);assert.equal(cast.saveDC,13);assert.equal(cast.state.items[0].charges,4);assert.equal(cast.destroyed,false);
  assert.equal(castChargedArtifact(state,'wand',1,{level:3,proficiency:2,spellAbilityModifier:3},low).attackBonus,5);
  rejects(()=>castChargedArtifact(state,'wand',4,{level:3,proficiency:2},noRoll),'insufficient-charges');
  rejects(()=>castChargedArtifact(state,'wand',0,{level:3,proficiency:2},noRoll),'insufficient-charges');
  rejects(()=>castChargedArtifact(state,'wand',1,{level:3,proficiency:2,antiMagic:true},noRoll),'antimagic');
  rejects(()=>castChargedArtifact(createArtifactState([frostWand('wand')]),'wand',1,{level:3,proficiency:2},noRoll),'inactive-item');
  assert.equal(JSON.stringify(state),before);
});

test('last-charge natural one destroys but preserves the artifact record and frees attunement',()=>{
  const wand=frostWand('last');wand.charges=1;const state=tune(createArtifactState([wand]),'last');
  const result=castChargedArtifact(state,'last',1,{level:5,proficiency:3},low);
  assert.equal(result.damage,2);assert.equal(result.destroyed,true);assert.equal(result.state.items.length,1);assert.equal(result.state.items[0].destroyed,true);assert.equal(result.state.items[0].charges,0);assert.deepEqual(result.state.attunedIds,[]);assert.equal(state.items[0].charges,1);
  rejects(()=>castChargedArtifact(result.state,'last',1,{level:5,proficiency:3},noRoll),'inactive-item');
  const survived=castChargedArtifact(state,'last',1,{level:5,proficiency:3},high);assert.equal(survived.destroyed,false);assert.equal(survived.state.items[0].charges,0);
  rejects(()=>castChargedArtifact(survived.state,'last',1,{level:5,proficiency:3},noRoll),'insufficient-charges');
  assert.equal(castChargedArtifact(tune(createArtifactState([frostWand('rare','rare')]),'rare'), 'rare',1,{level:5,proficiency:3},high).saveDC,15);
  assert.equal(castChargedArtifact(tune(createArtifactState([frostWand('very','veryRare')]),'very'), 'very',1,{level:5,proficiency:3},high).saveDC,17);
});

test('dawn and reactor recharge use monotonic replay-safe events, cap charges and skip destroyed items',()=>{
  const wand=frostWand('dawn');wand.charges=1;const reactor=frostWand('reactor');reactor.charges=0;reactor.recharge!.triggers=['reactor'];const dust=frostWand('dust');dust.charges=0;dust.destroyed=true;
  const initial=createArtifactState([wand,reactor,dust]);const first=rechargeArtifacts(initial,{trigger:'dawn',ordinal:1},high);
  assert.equal(first.items[0].charges,7);assert.equal(first.items[1].charges,0);assert.equal(first.items[2].charges,0);assert.equal(initial.items[0].charges,1);
  assert.deepEqual(rechargeArtifacts(first,{trigger:'dawn',ordinal:1},noRoll),first);
  const later=rechargeArtifacts(first,{trigger:'dawn',ordinal:2},low);assert.deepEqual(rechargeArtifacts(later,{trigger:'dawn',ordinal:1},noRoll),later);
  const charged=rechargeArtifacts(later,{trigger:'reactor',ordinal:0},low);assert.equal(charged.items[1].charges,2);assert.equal(charged.lastRecharge.reactor,0);
});

test('auras take strongest same-type effects, cap all passive bonuses and honor distance',()=>{
  const a=base('a',{aura:{radiusFt:10,acBonus:1,saveBonus:1,dimLightFt:10,resistances:['cold']}});
  const b=base('b',{aura:{radiusFt:15,acBonus:2,saveBonus:2,resistances:['cold'],immunities:['extreme-cold']}});
  const c=base('c',{passive:{acBonus:1,saveBonus:2}});
  const initial=tune(tune(tune(createArtifactState([a,b,c]),'a'),'b'),'c');const before=JSON.stringify(initial);
  const own=applyArtifactAuras(initial,context,0);assert.equal(own.acBonus,2);assert.equal(own.saveBonus,3);assert.deepEqual(own.resistances,['cold']);assert.deepEqual(own.immunities,['extreme-cold']);assert.equal(own.dimLightFt,10);
  const ally=applyArtifactAuras(initial,{...context,distanceFt:12},0);assert.equal(ally.acBonus,2);assert.equal(ally.saveBonus,2);assert.equal(ally.dimLightFt,0);
  const far=applyArtifactAuras(initial,{...context,distanceFt:16},0);assert.equal(far.acBonus,0);assert.equal(far.saveBonus,0);assert.deepEqual(far.resistances,[]);
  const suppressed=applyArtifactAuras(initial,{...context,antiMagic:true},4);assert.equal(suppressed.acBonus,0);assert.equal(suppressed.saveBonus,0);assert.equal(suppressed.tempHp,4);
  assert.equal(JSON.stringify(initial),before);
  const duplicateAuras=createArtifactState([base('x',{requiresAttunement:false,aura:{radiusFt:10,acBonus:1,saveBonus:1}}),base('y',{requiresAttunement:false,aura:{radiusFt:10,acBonus:1,saveBonus:1}})]);
  const combined=applyArtifactAuras(duplicateAuras,context,0);assert.equal(combined.acBonus,1);assert.equal(combined.saveBonus,1);
});

test('tier-one temp HP is once per combat; repeating grants never stack or heal HP',()=>{
  const item=base('ward',{aura:{radiusFt:10,tempHp:{amount:'proficiency',frequency:'combat'}}});let state=tune(createArtifactState([item]),'ward',3);
  const first=applyArtifactAuras(state,{...context,level:3,proficiency:2},0);assert.equal(first.tempHp,2);state=first.state;
  const hit=damageWithTempHp(20,first.tempHp,5);assert.deepEqual(hit,{hp:17,tempHp:0});
  assert.equal(applyArtifactAuras(state,{...context,level:3,proficiency:2,turnId:'turn2'},hit.tempHp).tempHp,0);
  assert.equal(applyArtifactAuras(state,{...context,level:3,proficiency:2,combatId:'combat2'},0).tempHp,2);
  assert.equal(applyArtifactAuras(state,{...context,level:3,proficiency:2,combatId:'combat2'},8).tempHp,8);
  assert.deepEqual(damageWithTempHp(10,7,3),{hp:10,tempHp:4});assert.deepEqual(damageWithTempHp(3,2,10),{hp:0,tempHp:0});
});

test('recurring temp HP requires rare tier and level five, refreshes once per new turn',()=>{
  const banner=valorBanner('banner');rejects(()=>createArtifactState([{...banner,rarity:'uncommon'}]),'regenerating-aura-rarity');
  rejects(()=>tune(createArtifactState([banner]),'banner',4),'regenerating-aura-level');
  const initial=tune(createArtifactState([banner]),'banner',5);const first=applyArtifactAuras(initial,context,0);assert.equal(first.tempHp,3);assert.deepEqual(first.immunities,['Frightened']);
  assert.equal(applyArtifactAuras(first.state,context,0).tempHp,0);
  assert.equal(applyArtifactAuras(first.state,{...context,turnId:'turn2'},0).tempHp,3);
  assert.equal(applyArtifactAuras(first.state,{...context,turnId:'turn2'},9).tempHp,9);
  assert.equal(applyArtifactAuras(first.state,{...context,level:4,turnId:'turn3'},0).tempHp,0);
});

test('a cursed binding blocks unattunement and Remove Curse breaks only the binding',()=>{
  const item=base('curse',{curse:{revealed:false,bound:false}});const initial=createArtifactState([item]);const bound=tune(initial,'curse');assert.equal(bound.items[0].curse!.bound,true);assert.equal(initial.items[0].curse!.bound,false);
  rejects(()=>unattuneArtifact(bound,'curse'),'curse-bound');const released=breakCurseBinding(bound,'curse');assert.deepEqual(released.items[0].curse,{revealed:false,bound:false});assert.deepEqual(released.attunedIds,[]);assert.equal(released.items.length,1);assert.equal(bound.items[0].curse!.bound,true);
});

test('scrolls need no attunement, consume once, and check only above the caster slot level',()=>{
  const scroll=base('scroll',{requiresAttunement:false,scroll:{spellId:'fireball',spellLevel:3}});const state=createArtifactState([scroll]);
  const easy=castArtifactScroll(state,'scroll',{maxSpellLevel:3,spellAbilityModifier:2},noRoll);assert.equal(easy.success,true);assert.equal(easy.dc,null);assert.equal(easy.roll,null);assert.equal(easy.state.items[0].consumed,true);assert.equal(state.items[0].consumed,undefined);
  rejects(()=>castArtifactScroll(easy.state,'scroll',{maxSpellLevel:3,spellAbilityModifier:2},noRoll),'inactive-item');
  const failed=castArtifactScroll(state,'scroll',{maxSpellLevel:1,spellAbilityModifier:2},()=>10);assert.equal(failed.dc,13);assert.equal(failed.total,12);assert.equal(failed.success,false);assert.equal(failed.state.items[0].consumed,true);
  const exact=castArtifactScroll(state,'scroll',{maxSpellLevel:1,spellAbilityModifier:3},()=>10);assert.equal(exact.success,true);
  rejects(()=>castArtifactScroll(state,'scroll',{maxSpellLevel:3,spellAbilityModifier:2,antiMagic:true},noRoll),'antimagic');
});

test('sentient purpose conflicts use CHA save DC12+item modifier with no natural twenty override',()=>{
  const item=base('mind',{sentience:{purpose:'Protect the grove',egoCharisma:18,alignment:'neutral good'}});
  const peaceful=resolveSentientConflict(item,2,false,noRoll);assert.deepEqual(peaceful,{success:true,dc:null,roll:null,total:null});
  const success=resolveSentientConflict(item,2,true,()=>14);assert.equal(success.dc,16);assert.equal(success.success,true);
  assert.equal(resolveSentientConflict(item,2,true,()=>13).success,false);
  assert.equal(resolveSentientConflict(item,-10,true,high).success,false);
});

test('crafting charges exact v6 gold/time, requires tool proficiency, and retains every prior item',()=>{
  for(const [rarity,gold,days] of [['common',50,5],['uncommon',200,10],['rare',2000,50]] as const){
    const initial=createArtifactState([base('old')]);const item=base('new',{rarity});const made=craftArtifact(initial,item,{gold,days,toolProficient:true});assert.equal(made.gold,0);assert.equal(made.days,0);assert.equal(made.state.items.length,2);assert.equal(initial.items.length,1);
    rejects(()=>craftArtifact(initial,item,{gold:gold-1,days,toolProficient:true}),'crafting-resources');rejects(()=>craftArtifact(initial,item,{gold,days:days-1,toolProficient:true}),'crafting-resources');rejects(()=>craftArtifact(initial,item,{gold,days,toolProficient:false}),'crafting-tools');
  }
  rejects(()=>craftArtifact(createArtifactState(),base('legend',{rarity:'legendary'}),{gold:10000,days:1000,toolProficient:true}),'unsupported-crafting-rarity');
});

test('artifact state and effect results round-trip through JSON without mutating inputs',()=>{
  const original=createArtifactState([dawnAmulet('amulet'),frostWand('wand')]);let state=tune(tune(original,'amulet'),'wand');
  const result=castChargedArtifact(state,'wand',1,{level:5,proficiency:3},high);assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
  const aura=applyArtifactAuras(result.state,context,0);assert.deepEqual(JSON.parse(JSON.stringify(aura)),aura);assert.deepEqual(JSON.parse(JSON.stringify(aura.state)),aura.state);assert.equal(original.attunedIds.length,0);assert.equal(state.items[1].charges,7);
  rejects(()=>createArtifactState([frostWand('same'),frostWand('same')]),'duplicate-item-id');
  rejects(()=>castChargedArtifact(state,'wand',1,{level:5,proficiency:3},()=>99),'invalid-rng');
});

test('restored or forged JSON cannot bypass cap or duplicate attunement through aura evaluation',()=>{
  const state=createArtifactState([base('a'),base('b'),base('c'),base('d')]);state.attunedIds=['a','b','c','d'];
  rejects(()=>applyArtifactAuras(state,context,0),'attunement-cap');
  const duplicate=createArtifactState([base('one',{templateId:'ring'}),base('two',{templateId:'ring'})]);duplicate.attunedIds=['one','two'];
  rejects(()=>applyArtifactAuras(duplicate,context,0),'duplicate-attunement');
});
