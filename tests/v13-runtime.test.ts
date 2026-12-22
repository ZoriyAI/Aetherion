import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWorldObject,damageWorldObject,resolveUnarmedControl,underwaterAttack} from '../src/systems.ts';
import {createWorldPhysicsProfile,coverEffects,resolveFalling,suffocationEndOfTurn,burningStartOfTurn} from '../src/world-physics.ts';
import {createArtifactState,attuneArtifact,castChargedArtifact,frostWand} from '../src/artifacts.ts';

test('v13 authored object defaults preserve current HP, custom profiles and raw threshold policy',()=>{
 const sample=createWorldObject({id:'sample',name:'Cloth',material:'cloth',size:'small',damageThreshold:3})
 assert.equal(damageWorldObject(sample,2,'fire').damage,0)
 const cloth=createWorldObject({id:'cloth',name:'Cloth',material:'cloth',size:'medium',damageThreshold:5,hp:9});
 assert.equal(cloth.ac,11);assert.equal(cloth.maxHp,18);
 assert.equal(damageWorldObject(cloth,3,'fire').damage,0);
 assert.equal(damageWorldObject(cloth,5,'fire').damage,10);
 assert.equal(damageWorldObject(cloth,5,'fire').object.hp,0);
 for(const type of ['poison','psychic'] as const)assert.equal(damageWorldObject(cloth,100,type).damage,0);
 const immune={...cloth,immunities:[...cloth.immunities,'fire' as const]};
 assert.equal(damageWorldObject(immune,100,'fire').damage,0);
 const huge=createWorldObject({id:'huge',name:'Huge',material:'stone',size:'huge',maxHp:90,hp:60,ac:22});
 const damaged=damageWorldObject(huge,7,'thunder');assert.equal(damaged.object.hp,53);assert.equal(damaged.object.ac,22);
 assert.equal(cloth.hp,9);
 assert.throws(()=>damageWorldObject(cloth,-1,'fire'));
});

test('v13 grapple/shove respects real final save totals and validated creature sizes',()=>{
 const input={kind:'grapple' as const,strengthModifier:3,proficiencyBonus:2,targetSaveAbility:'dex' as const,targetSaveTotal:12,attackerSizeRank:2,targetSizeRank:3};
 assert.equal(resolveUnarmedControl(input).condition,'grappled');
 assert.equal(resolveUnarmedControl({...input,targetSaveTotal:13}).success,false);
 assert.equal(resolveUnarmedControl({...input,targetSizeRank:4}).success,false);
 assert.equal(resolveUnarmedControl({...input,kind:'shove',shoveMode:'prone'}).condition,'prone');
 assert.throws(()=>resolveUnarmedControl({...input,targetSizeRank:6}));
 assert.throws(()=>resolveUnarmedControl({...input,attackerSizeRank:undefined}));
});

test('v13 underwater ranged attacks always have disadvantage with exact range boundary',()=>{
 const input={kind:'ranged' as const,damageType:'piercing' as const,distanceFeet:30,normalRangeFeet:30,swimSpeed:true};
 assert.deepEqual(underwaterAttack(input),{disadvantage:true,automaticMiss:false});
 assert.deepEqual(underwaterAttack({...input,distanceFeet:31}),{disadvantage:true,automaticMiss:true});
 assert.deepEqual(underwaterAttack({kind:'melee',damageType:'piercing'}),{disadvantage:false,automaticMiss:false});
 assert.throws(()=>underwaterAttack({...input,distanceFeet:NaN}));
});

test('v13 cover and falling retain live world gravity and validated real dice',()=>{
 assert.deepEqual(coverEffects('three-quarters'),{armorClassBonus:5,dexteritySaveBonus:5,directlyTargetable:true});
 assert.equal(coverEffects('total').directlyTargetable,false);
 assert.throws(()=>coverEffects('invalid' as 'none'));
 const physics=createWorldPhysicsProfile();let rolls=0;
 assert.equal(resolveFalling(physics,500,()=>{rolls++;return 6;}).damage,120);assert.equal(rolls,20);
 assert.equal(resolveFalling(createWorldPhysicsProfile({gravityG:0}),100,()=>{throw new Error('unexpected roll');}).damage,0);
 assert.equal(resolveFalling(createWorldPhysicsProfile({gravityG:1.5}),20,()=>6).damage,18);
 assert.throws(()=>resolveFalling(physics,10,()=>7));
 assert.throws(()=>resolveFalling(physics,-1,()=>1));
});

test('v13 suffocation adds exhaustion after exhausted breath without a save',()=>{
 const result=suffocationEndOfTurn(4);assert.equal(result.exhaustion,5);assert.equal(result.d20Penalty,10);assert.equal(result.speedFeet,5);
 assert.equal(suffocationEndOfTurn(5).dead,true);assert.equal(suffocationEndOfTurn(6).exhaustion,6);
 assert.throws(()=>suffocationEndOfTurn(6.5));
});

test('v13 last charge records the actual destruction die and preserves retained artifact identity',()=>{
 const item=frostWand('wand');item.charges=1;
 const state=attuneArtifact(createArtifactState([item]),'wand',{shortRestCompleted:true,level:5});
 const rolls=[3,4,1];const result=castChargedArtifact(state,'wand',1,{level:5,proficiency:3},()=>rolls.shift()!);
 assert.equal(result.damage,7);assert.equal(result.destructionRoll,1);assert.equal(result.destroyed,true);
 assert.equal(result.state.items[0].id,'wand');assert.equal(result.state.items[0].destroyed,true);assert.deepEqual(result.state.attunedIds,[]);
 assert.equal(state.items[0].charges,1);assert.equal(state.items[0].destroyed,undefined);
 const surviving=castChargedArtifact(state,'wand',1,{level:5,proficiency:3},(_min,max)=>max);
 assert.equal(surviving.destructionRoll,20);assert.equal(surviving.destroyed,false);
 const charged=frostWand('charged');const chargedState=attuneArtifact(createArtifactState([charged]),'charged',{shortRestCompleted:true,level:5});
 let calls=0;const ordinary=castChargedArtifact(chargedState,'charged',1,{level:5,proficiency:3},()=>{calls++;return 1;});
 assert.equal(ordinary.destructionRoll,null);assert.equal(calls,2);
 assert.throws(()=>castChargedArtifact(state,'wand',1,{level:5,proficiency:3},()=>21));
});

test('v13 burning uses d4 and rejects a d6-only face',()=>{
 assert.deepEqual(burningStartOfTurn(true,(_min,max)=>max),{damage:4,type:'fire'});
 assert.throws(()=>burningStartOfTurn(true,()=>5));
 assert.equal(burningStartOfTurn(false,()=>{throw new Error('unexpected roll');}).damage,0);
});
