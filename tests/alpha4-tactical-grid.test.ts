import test from 'node:test';
import assert from 'node:assert/strict';
import {gridDistanceFt,euclideanDistanceFt,migrateSoloZonesToGrid,migrateParty1DToGrid,evaluateCover,coverBonus,evaluateSphereAoE,validateTacticalScene,TACTICAL_GRID_LIMITS} from '../packages/rules-engine/tactical-grid.ts';
import type {UnifiedTacticalScene,GridToken,TacticalObstacle,FlammableObject,GridPoint,CoverLevel} from '../packages/rules-engine/tactical-grid.ts';
const p=(x=0,y=0,z=0):GridPoint=>({x,y,z});
const token=(id:string,x:number,y=0,side:GridToken['side']='enemy',z=0):GridToken=>({id,name:id,...p(x,y,z),side,sizeFt:5,alive:true});
const wall=(id='wall',x=10,y=0,widthFt=5,heightFt=40,cover:Exclude<CoverLevel,'none'>='total'):TacticalObstacle=>({id,kind:'wall',x,y,widthFt,heightFt,cover,blocksLineOfEffect:cover==='total'});
function scene():UnifiedTacticalScene{return {geometryVersion:2,mode:'party',gridStepFt:5,distanceMetric:'grid_5ft',tokens:{caster:token('caster',0,0,'party'),enemy:token('enemy',20)},obstacles:[],flammables:[],migratedFrom:'native_v2'}}
function sphere(s:UnifiedTacticalScene,origin=p(),radiusFt=20,rangeFt=150){return evaluateSphereAoE({scene:s,casterId:'caster',origin,rangeFt,radiusFt,spreadsAroundCorners:false,ignitesUnattendedFlammables:true})}
const object=(id:string,x:number,y=0,wornOrCarried=false,ignited=false):FlammableObject=>({id,labelRu:id,labelEn:id,x,y,wornOrCarried,ignited});

test('an open map admits both 25 and 30 ft for every legacy neighbour of a target at 20 ft',()=>{
 const s=scene();
 for(const metric of ['grid_5ft','euclidean'] as const){
  s.distanceMetric=metric;
  for(const dx of [-5,0,5])for(const dy of [-5,0,5]){
   if(dx===0&&dy===0)continue;
   s.tokens.minion=token('minion',20+dx,dy);
   for(const x of [25,30]){
    const r=sphere(s,p(x));
    assert.ok(r.validOrigin);
    assert.equal(r.hitsCasterSelf,false);
    assert.deepEqual(r.affectedEnemies.slice().sort(),['enemy','minion']);
   }
  }
 }
});

test('grid metric is the declared table policy, including diagonal/elevation; Euclidean remains distinct',()=>{
 assert.equal(gridDistanceFt(p(),p(15,20,10)),20);assert.equal(gridDistanceFt(p(-5,-5,-5),p(5,5,5)),10);assert.equal(euclideanDistanceFt(p(),p(15,20)),25);
 const s=scene();s.tokens.enemy=token('enemy',20,20);assert.deepEqual(sphere(s).affectedEnemies,['enemy']);s.distanceMetric='euclidean';assert.deepEqual(sphere(s).affectedEnemies,[]);
});

test('4+ colliding party actors use [0,+5,-5,+10,-10,+15] and each X column restarts independently',()=>{
 const input={positions:{a:0,b:0,c:0,d:0,e:20,f:20,g:0,h:0},profiles:Object.fromEntries(['a','b','c','d','e','f','g','h'].map(id=>[id,{name:id,side:'party' as const,alive:true}]))};
 const old=structuredClone(input),s=migrateParty1DToGrid(input);assert.deepEqual(['a','b','c','d'].map(id=>s.tokens[id].y),[0,5,-5,10]);assert.deepEqual(['e','f'].map(id=>s.tokens[id].y),[0,5]);assert.equal(s.tokens.g.y,-10);assert.equal(s.tokens.h.y,15);
 assert.equal(new Set(Object.values(s.tokens).map(t=>`${t.x}:${t.y}:${t.z}`)).size,8);assert.deepEqual(input,old);assert.equal(s.distanceMetric,'grid_5ft');assert.deepEqual(migrateParty1DToGrid(input),s);
});

test('solo zone migration preserves life flags and actual Spire obstacle, with adjacent minion outside its footprint',()=>{
 for(const zone of [0,1,2]){const s=migrateSoloZonesToGrid({heroName:'Hero',heroHp:0,enemy:{name:'Enemy',hp:10,zone,arena:'spire',minion:{name:'Minion',hp:0,adjacentToMain:true}}});
  assert.equal(s.tokens.main.x,[5,20,50][zone]);assert.equal(s.tokens.hero.alive,true);assert.equal(s.tokens.minion.alive,false);assert.equal(gridDistanceFt(s.tokens.main,s.tokens.minion),5);assert.equal(s.obstacles.length,1);const o=s.obstacles[0],m=s.tokens.minion;assert.ok(Math.abs(m.x-o.x)>=(5+o.widthFt)/2||Math.abs(m.y-o.y)>=(5+o.heightFt)/2);
 }
 assert.equal(migrateSoloZonesToGrid({heroName:'Hero',heroHp:10,enemy:{name:'Enemy',hp:1,zone:0}}).obstacles.length,0);
 assert.equal(migrateSoloZonesToGrid({heroName:'Hero',heroHp:0,heroDead:true,enemy:{name:'Enemy',hp:1,zone:0}}).tokens.hero.alive,false);
 assert.equal(migrateSoloZonesToGrid({heroName:'Hero',heroHp:10,enemy:{name:'Enemy',hp:1,zone:0,minion:{name:'Minion',hp:1,adjacentToMain:false}}}).tokens.minion.x,20);
});

for(const cover of ['none','half','three_quarters','total'] as const)test(`cover ${cover} has finite-or-null JSON bonuses and retains the strongest single benefit`,()=>{
 const expected={none:0,half:2,three_quarters:5,total:null}[cover];assert.deepEqual(coverBonus(cover),{acBonus:expected,dexSaveBonus:expected,targetable:cover!=='total'});assert.deepEqual(JSON.parse(JSON.stringify(coverBonus(cover))),coverBonus(cover));
 const s=scene();if(cover!=='none')s.obstacles.push(wall('selected',10,0,5,40,cover));assert.equal(evaluateCover(s,p(),p(20)),cover);
 if(cover==='three_quarters'){s.obstacles.unshift(wall('lower',5,0,5,40,'half'));assert.equal(evaluateCover(s,p(),p(20)),cover)}
});

test('source and target creatures never confer cover to their own endpoints; an intervening live creature does',()=>{
 const s=scene();assert.equal(evaluateCover(s,s.tokens.caster,s.tokens.enemy), 'none');s.tokens.ally=token('ally',10,0,'party');assert.equal(evaluateCover(s,p(),p(20)),'half');
 assert.throws(()=>evaluateCover(s,p(),p(20),['ally']),/intervening/);assert.equal(evaluateCover(s,p(),p(20),['caster','enemy']),'half');s.tokens.ally.alive=false;assert.equal(evaluateCover(s,p(),p(20)),'none');
});

test('Sphere includes its origin, caster, allies, radius boundary and all sides without targeting only enemies',()=>{
 const s=scene();s.tokens.ally=token('ally',0,20,'party');s.tokens.neutral=token('neutral',-20,0,'neutral');s.tokens.out=token('out',25);const r=sphere(s);
 assert.equal(r.validOrigin,true);assert.equal(r.hitsCasterSelf,true);assert.deepEqual(r.affectedAllies,['ally']);assert.deepEqual(r.affectedEnemies,['enemy','neutral']);assert.ok(!r.affectedEnemies.includes('out'));
 const zero=sphere(s,p(),0,0);assert.equal(zero.hitsCasterSelf,true);assert.deepEqual(zero.affectedEnemies,[]);
});

test('2024 Fireball cannot spread around corners; Total Cover excludes locations while partial cover keeps +2/+5',()=>{
 const s=scene();s.obstacles=[wall()];const covered=sphere(s);assert.equal(covered.validOrigin,true);assert.deepEqual(covered.affectedEnemies,[]);assert.equal(covered.coverByTarget.enemy,'total');
 assert.throws(()=>evaluateSphereAoE({scene:s,casterId:'caster',origin:p(),rangeFt:150,radiusFt:20,spreadsAroundCorners:true,ignitesUnattendedFlammables:true}),/cannot bypass/);
 for(const cover of ['half','three_quarters'] as const){s.obstacles=[wall('partial',10,0,5,40,cover)];const r=sphere(s);assert.deepEqual(r.affectedEnemies,['enemy']);assert.equal(r.coverByTarget.enemy,cover);assert.equal(coverBonus(r.coverByTarget.enemy).dexSaveBonus,cover==='half'?2:5)}
});

test('clear path checks report nearest blocker independently of input order and do not silently substitute a detonation point',()=>{
 const s=scene();s.obstacles=[wall('far',15),wall('near',5)];const r=sphere(s,p(20));assert.equal(r.validOrigin,false);assert.equal(r.blockedByObstacleId,'near');assert.equal(r.outOfRange,false);assert.deepEqual(r.affectedEnemies,[]);
 assert.equal(sphere(s,p(155)).outOfRange,true);s.obstacles=[];assert.equal(sphere(s,p(150)).validOrigin,true);
});

test('obstacle faces distinguish outgoing, incoming, tangential and zero-length source-cell rays',()=>{
 const s=scene();s.obstacles=[wall('face',5,0,10,10)];
 assert.equal(evaluateCover(s,p(0),p(-10)),'none');assert.equal(evaluateCover(s,p(0),p(20)),'total');assert.equal(evaluateCover(s,p(0,5),p(20,5)),'none');
 assert.equal(sphere(s,p()).validOrigin,true);s.tokens.caster.x=5;assert.equal(sphere(s,p(5)).validOrigin,false);
 const empty=scene();assert.equal(sphere(empty,p()).validOrigin,true);assert.equal(sphere(empty,p()).coverByTarget.caster,'none');
});

test('explicit obstacle vertical span blocks ground rays and allows rays above its top',()=>{
 const s=scene();s.obstacles=[{...wall(),z:0,verticalHeightFt:5}];assert.equal(evaluateCover(s,p(),p(20)),'total');assert.equal(evaluateCover(s,p(0,0,5),p(20,0,5)),'none');
 s.obstacles=[wall()];assert.equal(evaluateCover(s,p(0,0,20),p(20,0,20)),'total');
});

test('DEF-06 creature cover starts at its base: Large bodies cover ground and five feet, never below their base',()=>{
 const s=scene();s.tokens.large={...token('large',10),sizeFt:10};
 for(const z of [0,5])assert.equal(evaluateCover(s,p(0,0,z),p(20,0,z)),'half');
 for(const z of [-5,10])assert.equal(evaluateCover(s,p(0,0,z),p(20,0,z)),'none');
 s.tokens.large.z=10;
 assert.equal(evaluateCover(s,p(0,0,5),p(20,0,5)),'none');
 assert.equal(evaluateCover(s,p(0,0,10),p(20,0,10)),'half');
});

test('only exposed unattended unburned flammables ignite, with the same range and Total Cover test as creatures',()=>{
 const s=scene();s.obstacles=[wall()];s.flammables=[object('near',5),object('behind-wall',20),object('carried',0,5,true),object('already-burning',0,-5,false,true),object('outside',25)];const old=structuredClone(s);
 assert.deepEqual(sphere(s).ignitedFlammables.map(o=>o.id),['near']);assert.deepEqual(s,old);
 s.obstacles=[wall('half',10,0,5,40,'half')];assert.deepEqual(sphere(s).ignitedFlammables.map(o=>o.id),['near','behind-wall']);
 const r=sphere(s);r.ignitedFlammables[0].ignited=true;assert.equal(s.flammables[0].ignited,false);
});

test('finite board bounds admit edge origins and clip membership to scene entries, without allowing off-board aim',()=>{
 const s=scene();s.bounds={min:p(-20,-20),max:p(20,20)};assert.equal(sphere(s,p(20)).validOrigin,true);assert.throws(()=>sphere(s,p(25)),/outside tactical bounds/);
 assert.throws(()=>evaluateCover(s,p(-25),p()),/outside tactical bounds/);s.tokens.off=token('off',25);assert.throws(()=>validateTacticalScene(s),/outside tactical bounds/);
});

test('legacy projected token overlap is admitted, while initial migration still never duplicates cells',()=>{
 const s=scene();s.tokens.enemy.x=0;assert.doesNotThrow(()=>validateTacticalScene(s));assert.equal(sphere(s,p(),0).hitsCasterSelf,true);assert.deepEqual(sphere(s,p(),0).affectedEnemies,['enemy']);
});

test('invalid coordinates, counts, flags, ids, sources and extents fail explicitly without mutation',()=>{
 const mutations:((s:UnifiedTacticalScene)=>void)[]=[s=>{s.geometryVersion=1 as 2},s=>{s.gridStepFt=10 as 5},s=>{s.tokens.enemy.x=Number.NaN},s=>{s.tokens.enemy.x=Infinity},s=>{s.tokens.enemy.x=3},s=>{s.tokens.enemy.x=TACTICAL_GRID_LIMITS.coordinateFt+5},s=>{s.tokens.enemy.id='wrong'},s=>{s.tokens.enemy.alive=1 as unknown as boolean},s=>{s.tokens.enemy.sizeFt=0 as 5},s=>{s.distanceMetric='unknown' as 'grid_5ft'},s=>{s.obstacles=[{...wall(),blocksLineOfEffect:false}]},s=>{s.obstacles=[{...wall(),cover:'half',blocksLineOfEffect:true}]},s=>{s.obstacles=[{...wall(),widthFt:0}]},s=>{s.obstacles=[wall(),wall()]},s=>{s.flammables=[object('x',0),object('x',5)]},s=>{s.bounds={min:p(5),max:p()}},s=>{s.obstacles=Array.from({length:TACTICAL_GRID_LIMITS.maxObstacles+1},(_,i)=>wall(String(i)))},s=>{s.tokens=Object.fromEntries(Array.from({length:TACTICAL_GRID_LIMITS.maxTokens+1},(_,i)=>[String(i),token(String(i),0)]))}];
 for(const mutate of mutations){const s=scene();mutate(s);const copy=structuredClone(s);assert.throws(()=>validateTacticalScene(s),RangeError);assert.deepEqual(s,copy)}
 for(const n of [-5,Infinity,NaN,1,100005])assert.throws(()=>sphere(scene(),p(),n),RangeError);
 assert.throws(()=>migrateParty1DToGrid({positions:{missing:0},profiles:{}}),/Missing legacy profile/);
 assert.throws(()=>migrateSoloZonesToGrid({heroName:'Hero',heroHp:1,enemy:{name:'Enemy',hp:1,zone:3}}),/Unknown legacy solo zone/);
 assert.throws(()=>coverBonus('other' as CoverLevel),/Unknown cover/);
});

test('JSON round-trip preserves the complete evaluation and original input remains immutable',()=>{
 const s=scene();s.flammables=[object('wood',5,5)];s.obstacles=[wall('partial',10,0,5,5,'three_quarters')];const before=structuredClone(s),r=sphere(s);assert.deepEqual(s,before);assert.deepEqual(JSON.parse(JSON.stringify(r)),r);assert.deepEqual(sphere(JSON.parse(JSON.stringify(s))),r);
});
