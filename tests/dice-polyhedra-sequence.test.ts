import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
// @ts-ignore Browser adapters exercised with a deterministic frame/observer host.
import {mountDiceBatches,normalizePolyhedralResults} from '../web/dice-polyhedra.js';

function browser(t:TestContext){
 const frames=new Map<number,FrameRequestCallback>(),observers=new Set<any>();let serial=0;
 const globals={requestAnimationFrame:(callback:FrameRequestCallback)=>{frames.set(++serial,callback);return serial;},cancelAnimationFrame:(id:number)=>frames.delete(id),
  MutationObserver:class{callback:()=>void;constructor(callback:()=>void){this.callback=callback;observers.add(this);}observe(){}disconnect(){observers.delete(this);}}};
 for(const [key,value] of Object.entries(globals)){const descriptor=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{value,configurable:true});t.after(()=>{if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);});}
 return {frames,observers,flush(){const queued=[...frames];frames.clear();for(const [,callback] of queued)callback(0);},notify(){for(const observer of observers)observer.callback();}};
}
const host=()=>({dataset:{} as Record<string,string>});
function renderer(){
 const scenes:any[]=[];
 const mount=(host:any,value:any,roll:any,onPose:any)=>{
  const scene={host,value,roll,onPose,disposals:0};scenes.push(scene);host.dataset.diceRenderer='webgl';
  return()=>{scene.disposals++;delete host.dataset.diceRenderer;};
 };
 return {scenes,mount};
}
const position={x:1,y:2,z:3};

test('a long committed pool plays every batch, holds its final pose and exposes full/current metadata',t=>{
 const env=browser(t),h=host(),r=renderer(),complete:any[]=[],poses:any[]=[];
 const values=[{sides:20,value:17},...Array.from({length:20},(_,i)=>({sides:6,value:i%6+1})),{sides:100,value:100}];
 const dispose=mountDiceBatches(h,values,()=>{},{mountDice:r.mount,onPose:(p:any,done:boolean)=>poses.push({p,done}),onComplete:(all:any)=>complete.push(all)});
 assert.deepEqual(JSON.parse(h.dataset.diceAllResults),values);assert.equal(h.dataset.diceBatchCount,'3');
 assert.equal(h.dataset.diceComplete,'false');assert.equal(h.dataset.diceAnimationState,'playing');
 for(let i=0;i<3;i++){
  assert.equal(r.scenes.length,i+1);assert.equal(h.dataset.diceBatchIndex,String(i+1));assert.deepEqual(JSON.parse(h.dataset.diceCurrentResults),r.scenes[i].value);
  r.scenes[i].onPose(position,false);r.scenes[i].onPose(position,true);
  if(i<2){assert.equal(complete.length,0);assert.equal(r.scenes[i].disposals,0,'terminal pose gets a frame');env.flush();assert.equal(r.scenes[i].disposals,0);env.flush();assert.equal(r.scenes[i].disposals,1);}
 }
 assert.deepEqual(r.scenes.flatMap(scene=>scene.value),values);assert.deepEqual(complete,[values]);
 assert.equal(h.dataset.diceComplete,'true');assert.equal(h.dataset.diceAnimationState,'complete');assert.equal(r.scenes[2].disposals,0,'last result remains mounted');
 r.scenes[0].onPose(position,true);assert.equal(complete.length,1,'stale scene cannot finish a newer batch');
 assert.equal(poses.length,6);dispose();dispose();assert.equal(r.scenes[2].disposals,1);assert.deepEqual(h.dataset,{});assert.equal(env.observers.size,0);assert.equal(env.frames.size,0);
});

test('rerender cancels queued advancement and a stale disposer cannot clear the replacement tray',t=>{
 const env=browser(t),h=host(),r=renderer();
 const first=mountDiceBatches(h,Array.from({length:12},()=>({sides:8,value:4})),()=>{},{mountDice:r.mount});
 r.scenes[0].onPose(position,true);assert.equal(env.frames.size,1);
 const second=mountDiceBatches(h,[{sides:4,value:2}],()=>{},{mountDice:r.mount});
 assert.equal(r.scenes[0].disposals,1);assert.equal(env.frames.size,0);assert.equal(env.observers.size,1);
 first();env.flush();env.flush();assert.equal(r.scenes.length,2);assert.deepEqual(JSON.parse(h.dataset.diceAllResults),[{sides:4,value:2}]);
 second();assert.equal(r.scenes[1].disposals,1);assert.deepEqual(h.dataset,{});
});

test('initial and late static fallback finish large pools without waiting for impossible pose callbacks',t=>{
 const env=browser(t),h=host(),r=renderer();let completed=0;
 const dispose=mountDiceBatches(h,Array.from({length:9},()=>({sides:6,value:3})),()=>{},{mountDice:(...args:any[])=>{const close=(r.mount as any)(...args);h.dataset.diceRenderer='static';return close;},onComplete:()=>completed++});
 env.flush();env.flush();assert.equal(r.scenes.length,2);assert.equal(completed,1);assert.equal(h.dataset.diceAnimationState,'fallback');assert.equal(h.dataset.diceComplete,'true');dispose();
 const late=mountDiceBatches(h,[{sides:12,value:8}],()=>{},{mountDice:r.mount,onComplete:()=>completed++});
 h.dataset.diceRenderer='static';env.notify();assert.equal(completed,2);assert.equal(h.dataset.diceComplete,'true');late();assert.equal(env.observers.size,0);
});

function followDie(r:ReturnType<typeof renderer>,current:any,keeper:any){
 const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
 const fn=source.slice(source.indexOf('function followDie('),source.indexOf('\nfunction play(',source.indexOf('function followDie(')));
 const context:any={mountDice:r.mount,mountDiceBatches,normalizePolyhedralResults,current,keeper};
 const follow=runInNewContext('('+fn+')',context);
 return {follow,context};
}

test('followDie advances while keeper is absent, attaches a later keeper and uses the committed d20 once',t=>{
 const env=browser(t),h=host(),r=renderer(),{follow,context}=followDie(r,{lastRoll:{face:17}},undefined);
 const values=[{sides:20,value:17},...Array.from({length:8},()=>({sides:6,value:4}))];
 const dispose=follow(h,values,()=>{});r.scenes[0].onPose(position,false);r.scenes[0].onPose(position,true);env.flush();env.flush();
 assert.equal(r.scenes.length,2,'missing keeper never stops the queue');const targets:any[]=[],results:any[]=[];
 context.keeper={diceTarget:(target:any)=>targets.push(target),diceResult:(value:any)=>results.push(value)};
 r.scenes[1].onPose(position,false);assert.deepEqual(JSON.parse(JSON.stringify(targets.at(-1))),{x:.36,y:-.25,z:2.36});
 r.scenes[1].onPose(position,true);assert.deepEqual(results,[17]);assert.equal(targets.at(-1),null);dispose();dispose();assert.equal(r.scenes[1].disposals,1);
});

test('followDie preserves numeric, array and null calls; non-d20 HP never reuses an old attack result',t=>{
 const env=browser(t),h=host(),r=renderer(),results:any[]=[],{follow}=followDie(r,{lastRoll:{face:20}},{diceTarget(){},diceResult:(value:any)=>results.push(value)});
 for(const value of [7,[4,17],null]){const dispose=follow(h,value,()=>{});assert.deepEqual(r.scenes.at(-1).value,normalizePolyhedralResults(value));dispose();}
 const dispose=follow(h,[{sides:8,value:5}],()=>{});r.scenes.at(-1).onPose(position,true);assert.deepEqual(results,[]);assert.equal(h.dataset.diceComplete,'true');dispose();assert.equal(env.frames.size,0);
});
