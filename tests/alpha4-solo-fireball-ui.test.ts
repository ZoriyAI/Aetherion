import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseFireballAim,fireballOptions,fireballMap} from '../web/play.js';

function option(centerFt:number,{self=false,targets=['main'],slotLevel=3,pool='standard'}:{self?:boolean;targets?:string[];slotLevel?:number;pool?:string}={}){
 return {id:`class:aim:fireball:${centerFt}:${slotLevel}:${pool}`,aim:{centerFt,mainFt:60,radiusFt:20,rangeFt:150,casterHit:self,targets,slotLevel,pool}};
}

test('Fireball defaults to safety, maximum enemy coverage, then distance to the main target',()=>{
 const choices=[option(10,{self:true,targets:['self','main','minion']}),option(60),option(50,{targets:['main','minion']}),option(45,{targets:['main','minion']})];
 assert.deepEqual(chooseFireballAim(choices),{centerFt:50,pool:'3:standard'});
});

test('Fireball refresh preserves the center and chosen slot without retaining a stale action ID',()=>{
 const previous={centerFt:45,pool:'4:pact'};
 assert.deepEqual(chooseFireballAim([option(60),option(45,{slotLevel:4,pool:'pact'})],previous),previous);
 assert.deepEqual(chooseFireballAim([option(60),option(45)],previous),{centerFt:45,pool:'3:standard'});
});

test('Fireball safely reselects when refreshed server actions no longer offer the old point',()=>{
 assert.deepEqual(chooseFireballAim([option(60),option(10,{self:true})],{centerFt:45,pool:'3:standard'}),{centerFt:60,pool:'3:standard'});
 assert.equal(chooseFireballAim([], {centerFt:45,pool:'3:standard'}),null);
});

test('equal Fireball previews prefer the lowest standard slot and retain explicit self hit when unavoidable',()=>{
 const choices=[option(60,{slotLevel:4}),option(60,{pool:'pact'}),option(60)];
 assert.deepEqual(chooseFireballAim(choices),{centerFt:60,pool:'3:standard'});
 assert.deepEqual(chooseFireballAim([option(10,{self:true})]),{centerFt:10,pool:'3:standard'});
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

test('top view uses actual XY positions, centered obstacles and equally sized five-foot cells',()=>{
 const model=fireballMap({...option(30).aim,sideFt:10,heightFt:5,mainSideFt:15,mainHeightFt:10,minionFt:45,minionSideFt:-10,minionHeightFt:0,obstacles:[{x:20,y:5,widthFt:5,heightFt:10,cover:2}]});
 assert.deepEqual(model.markers,[{id:'self',x:0,y:0,z:0},{id:'main',x:60,y:15,z:10},{id:'minion',x:45,y:-10,z:0}]);
 assert.equal(Math.abs(model.x(5)-model.x(0)),Math.abs(model.y(5)-model.y(0)));
 assert.ok(model.bounds.left<=0&&model.bounds.right>=60&&model.bounds.bottom<=-10&&model.bounds.top>=30);
 assert.equal(model.obstacles[0].x,20);assert.equal(model.groundIntersects,true);
 assert.equal(fireballMap({...option(30).aim,heightFt:25}).groundIntersects,false);
 assert.equal(fireballMap(option(30).aim).markers.some(m=>m.id==='minion'),false,'unknown minion position is not invented');
});

test('a refresh never combines a retained center with a payment only offered at another point',()=>{
 assert.deepEqual(chooseFireballAim([option(45),option(60,{slotLevel:4,pool:'pact'})],{centerFt:45,pool:'4:pact'}),{centerFt:45,pool:'3:standard'});
});
