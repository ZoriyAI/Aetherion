import test from 'node:test';
import assert from 'node:assert/strict';
import {declarationChoices,fireballOptions} from '../web/play.js';

function option(centerFt:number,{self=false,targets=['main'],slotLevel=3,pool='standard'}:{self?:boolean;targets?:string[];slotLevel?:number;pool?:string}={}){
 return {id:`class:aim:fireball:${centerFt}:${slotLevel}:${pool}`,aim:{centerFt,mainFt:60,radiusFt:20,rangeFt:150,casterHit:self,targets,slotLevel,pool}};
}

test('no best spot is chosen for the player, even with one legal answer',()=>{
 for(const actions of [[],[option(70)],[option(10,{self:true,targets:['main','self']}),option(60)]]){
  assert.equal(declarationChoices(actions).selected,undefined);
 }
});

test('only an unambiguous current GM suggestion can prefill the declaration',()=>{
 const speech={...option(45),suggested:true},conflict={...option(50),suggested:true};
 assert.equal(declarationChoices([option(60),speech]).selected,speech);
 assert.deepEqual(declarationChoices([option(60),speech]).choices,[speech]);
 assert.equal(declarationChoices([speech,conflict]).selected,undefined);
 assert.equal(declarationChoices([option(45)]).selected,undefined);
 assert.equal(declarationChoices([{...speech,id:'class:aim:fireball:60:3:standard'}]).selected,undefined);
});

test('different locations with identical consequences share one reply; cover, fires and allies stay distinct',()=>{
 const plain=option(45),withCover={...plain,aim:{...plain.aim,cover:{main:2}}};
 const fire=(id:string)=>({...plain,aim:{...plain.aim,ignitions:[id],fires:1}});
 const ally=option(10,{targets:['main','ally']});
 const results=[plain,withCover,fire('oil'),fire('cloth'),ally];
 assert.deepEqual(declarationChoices([...results,option(50)]).choices,results);
});

test('slot changes retain the same consequences only where actually offered',()=>{
 const third=option(60),fourth=option(50,{slotLevel:4}),pact=option(65,{slotLevel:4,pool:'pact',targets:['main','ally']});
 const attach=(value:typeof third,key:string)=>({...value,aim:{...value.aim,effectKey:key}});
 const offered=[attach(pact,'risk'),attach(fourth,'safe'),attach(third,'safe')];
 assert.equal(declarationChoices(offered).payment,'3:standard');
 assert.equal(declarationChoices(offered,'4:standard','safe').selected?.id,fourth.id);
 assert.equal(declarationChoices(offered,'4:pact','safe').selected,undefined);
 assert.equal(declarationChoices(offered,'4:pact','risk').selected?.id,pact.id);
 assert.equal(declarationChoices(offered,'5:pact','safe').selected,undefined);
});

test('server IDs must match every coordinate and payment; offset controls are not cast options',()=>{
 const base=option(60),space={...base,id:'class:aim:fireball:60:-5:10:3:standard',aim:{...base.aim,sideFt:-5,heightFt:10,mainSideFt:5,mainHeightFt:0}};
 assert.deepEqual(fireballOptions([base,space,{id:'class:aim:offset:-5:0',label:'Y -5'}]),[base,space]);
 for(const invalid of [
  {...space,id:'class:aim:fireball:60:0:10:3:standard'},
  {...space,id:'class:aim:fireball:60:3:standard'},
  {...base,id:'class:aim:fireball:60:4:standard'},
  {...base,aim:{...base.aim,mainSideFt:NaN}},
 ])assert.deepEqual(fireballOptions([invalid]),[]);
});

test('Fireball accepts objects-only server choices and rejects malformed ally or fire evidence',()=>{
 const objects={...option(90,{targets:[]}),aim:{...option(90,{targets:[]}).aim,fires:2}};
 assert.deepEqual(fireballOptions([objects]),[objects]);
 for(const extra of [{ally:{x:0,y:NaN,z:0}},{ally:{x:0,y:5}},{ally:{x:0,y:5,z:0,name:5}},{fires:-1},{fires:0.5}]){
  assert.deepEqual(fireballOptions([{...objects,aim:{...objects.aim,...extra}}]),[]);
 }
});
