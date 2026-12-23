/** Server-owned Fireball geometry. Legacy weapon/aura distances remain on positions. */
import type {PartyCombat} from './party-combat.ts';
import {TACTICAL_GRID_LIMITS,migrateParty1DToGrid,validateTacticalScene,evaluateSphereAoE,evaluateTacticalMove,type TacticalMoveAdmission,type UnifiedTacticalScene,type GridPoint,type SphereAimEvaluation} from '../packages/rules-engine/tactical-grid.ts';
export type PartyGridAim={origin:GridPoint;evaluation:SphereAimEvaluation};
export class PartyGridMigrationError extends RangeError{
 readonly code='PARTY_GRID_MISSING_ENEMY_POSITION';
 readonly actorId:string;
 constructor(actorId:string){super(`PARTY_GRID_MISSING_ENEMY_POSITION: ${actorId}`);this.name='PartyGridMigrationError';this.actorId=actorId;}
}
/** Separate the original 1D positions (preserve every known X) from a missing
 * seat. Only the latter uses the v2 four-seat fallback. Never guess enemy X. */
function initialFormation(c:PartyCombat):UnifiedTacticalScene{
 const seats=c.players;
 const entries=Object.entries(c.positions);
 const profiles=Object.fromEntries(Object.entries(c.state.actors).map(([id,a])=>[id,{name:c.profiles[id].name,side:a.side as 'party'|'enemy',alive:!a.dead}]));
 for(const [id,profile] of Object.entries(profiles))if(profile.side==='enemy'&&(!Object.hasOwn(c.positions,id)||!Number.isFinite(c.positions[id])))throw new PartyGridMigrationError(id);
 const missing=seats.filter(id=>!Object.hasOwn(c.positions,id));
 if(missing.length){
  const fallback=[0,0,0,-5];
  for(const id of missing){
   const index=seats.indexOf(id);
   if(index>3||profiles[id]?.side!=='party')throw new RangeError('Unknown legacy seat');
   entries.push([id,fallback[index]]);
  }
 }
 // A stored player order takes priority over arbitrary JSON object key order.
 const order=new Map(seats.map((id,index)=>[id,index]));
 entries.sort(([a],[b])=>(order.get(a)??seats.length)-(order.get(b)??seats.length));
 const scene=migrateParty1DToGrid({positions:Object.fromEntries(entries),profiles});
 for(const id of missing){
  const p=scene.tokens[id],y=[0,5,-5,0][seats.indexOf(id)];
  if(!Object.values(scene.tokens).some(t=>t.id!==id&&t.x===p.x&&t.y===y&&t.z===p.z))p.y=y;
  c.positions[id]=p.x;
 }
 return scene;
}
/** Idempotent mutable hydration, safe inside the repository's existing transaction.
 * Never rebuild a v2 board or alter unresolved effects, windows, HP or resources.
 */
export function hydratePartyGrid(c:PartyCombat):UnifiedTacticalScene{
 if(!c.tacticalScene)c.tacticalScene=initialFormation(c);
 const scene=c.tacticalScene;
 validateTacticalScene(scene);
 for(const id of Object.keys(scene.tokens))if(!Object.hasOwn(c.state.actors,id))throw new RangeError(`Tactical token has no combat actor: ${id}`);
 const previous=c.gridPositionSnapshot;
 for(const [id,a] of Object.entries(c.state.actors)){
  const token=scene.tokens[id];if(!token)throw new RangeError(`Tactical scene is missing combat actor: ${id}`);
  const legacy=c.positions[id];if(!Number.isFinite(legacy))throw new RangeError(`Missing legacy position: ${id}`);
  if(previous&&previous[id]!==undefined){
   const axisChanged=legacy!==previous[id],gridChanged=token.x!==previous[id];
   if(axisChanged&&gridChanged&&legacy!==token.x)throw new RangeError(`Conflicting tactical and legacy positions: ${id}`);
   if(axisChanged)token.x=legacy;else if(gridChanged)c.positions[id]=token.x;
  }else c.positions[id]=token.x;
  token.alive=!a.dead;token.name=c.profiles[id].name;
 }
 validateTacticalScene(scene);
 c.gridPositionSnapshot??={};for(const id of Object.keys(c.state.actors))c.gridPositionSnapshot[id]=c.positions[id];
 return scene;
}
export function partyGridMove(c:PartyCombat,id:string,x:number,y?:number):TacticalMoveAdmission{
 const scene=hydratePartyGrid(c),token=scene.tokens[id];if(!token)throw new RangeError('Unknown moving actor');
 return evaluateTacticalMove(scene,id,{x,y:y??token.y,z:token.z});
}
export function partyGridPosition(c:PartyCombat,id:string,x:number,y?:number):void{
 const admission=partyGridMove(c,id,x,y);if(!admission.allowed)throw new RangeError(`Tactical movement rejected: ${admission.reason}${admission.blockerId?`: ${admission.blockerId}`:''}`);
 const scene=c.tacticalScene!,token=scene.tokens[id];
 token.x=x;if(y!==undefined)token.y=y;c.positions[id]=x;c.gridPositionSnapshot![id]=x;validateTacticalScene(scene);
}
export function partyGridPoint(selection:string):GridPoint|undefined{
 const match=/^point=(-?\d+)(?:,(-?\d+),(-?\d+))?$/.exec(selection);if(!match)return;
 const point={x:Number(match[1]),y:Number(match[2]??0),z:Number(match[3]??0)};
 if(Object.values(point).some(v=>!Number.isSafeInteger(v)||Math.abs(v)>TACTICAL_GRID_LIMITS.coordinateFt||v%5!==0))return;
 return point;
}
export function partyFireballAim(c:PartyCombat,from:string,selection:string):PartyGridAim|undefined{
 const origin=partyGridPoint(selection);if(!origin)return;
 const scene=hydratePartyGrid(c);return evaluatePartyFireball(scene,from,origin);
}
function evaluatePartyFireball(scene:UnifiedTacticalScene,from:string,origin:GridPoint):PartyGridAim|undefined{
 if(!scene.bounds&&origin.z<0)return;
 if(scene.bounds&&(['x','y','z'] as const).some(axis=>origin[axis]<scene.bounds!.min[axis]||origin[axis]>scene.bounds!.max[axis]))return;
 const evaluation=evaluateSphereAoE({scene,casterId:from,origin,rangeFt:150,radiusFt:20,spreadsAroundCorners:false,ignitesUnattendedFlammables:true});
 if(!evaluation.validOrigin)return;
 return {origin,evaluation};
}
export function partyGridTargets(aim:PartyGridAim,from:string):string[]{return [...(aim.evaluation.hitsCasterSelf?[from]:[]),...aim.evaluation.affectedAllies,...aim.evaluation.affectedEnemies];}
function behindEnemies(scene:UnifiedTacticalScene,from:string):GridPoint|undefined{
 const enemies=Object.values(scene.tokens).filter(t=>t.alive&&t.side!==scene.tokens[from].side);if(!enemies.length)return;
 const caster=scene.tokens[from],squared=(p:GridPoint)=>(p.x-caster.x)**2+(p.y-caster.y)**2+(p.z-caster.z)**2;
 const rear=[...enemies].sort((a,b)=>squared(b)-squared(a)||a.id.localeCompare(b.id))[0],center={x:rear.x,y:rear.y,z:rear.z};
 const axis=Math.abs(center.x-caster.x)>=Math.abs(center.y-caster.y)?'x':'y';
 center[axis]+=20*(Math.sign(center[axis]-caster[axis])||1);return center;
}
function outcome(aim:PartyGridAim,from:string):string{
 return JSON.stringify([partyGridTargets(aim,from).sort().map(id=>[id,aim.evaluation.coverByTarget[id]??'none']),aim.evaluation.ignitedFlammables.map(o=>o.id).sort()]);
}
/** Speech aliases point only to an offered outcome with identical membership,
 * cover and ignition. No client, classifier or language model chooses victims. */
export function partyFireballDeclarations(c:PartyCombat,from:string,aim:PartyGridAim):string[]{
 const scene=hydratePartyGrid(c),aliases=new Set<string>(),signature=outcome(aim,from);
 const offer=(origin:GridPoint,labels:{ru:string;en:string})=>{const other=evaluatePartyFireball(scene,from,origin);if(other&&outcome(other,from)===signature){aliases.add(labels.ru);aliases.add(labels.en);}};
 for(const token of Object.values(scene.tokens).filter(t=>t.alive)){
  const point={x:token.x,y:token.y,z:token.z},other=evaluatePartyFireball(scene,from,point);if(other)offer(point,partyFireballDeclaration(c,from,other));
 }
 for(const object of scene.flammables)if(!object.ignited&&!object.wornOrCarried)offer({x:object.x,y:object.y,z:object.z??0},{ru:`Поджечь ${object.labelRu}`,en:`Ignite ${object.labelEn}`});
 const behind=behindEnemies(scene,from);if(behind)offer(behind,{ru:'За спинами врагов',en:'Behind the enemies'});
 return [...aliases];
}
/** Diegetic anchors describe a server-selected area; persisted point IDs stay intact. */
export function partyFireballDeclaration(c:PartyCombat,from:string,aim:PartyGridAim):{ru:string;en:string}{
 const scene=hydratePartyGrid(c),squared=(p:{x:number;y:number;z?:number})=>(p.x-aim.origin.x)**2+(p.y-aim.origin.y)**2+((p.z??0)-aim.origin.z)**2;
 const object=aim.evaluation.ignitedFlammables.find(o=>squared(o)===0);
 if(object)return {ru:`Поджечь: ${object.labelRu}`,en:`Ignite: ${object.labelEn}`};
 const nearest=Object.values(scene.tokens).filter(t=>t.alive).sort((a,b)=>squared(a)-squared(b)||a.id.localeCompare(b.id))[0];
 if(!nearest)return {ru:'В выбранной области',en:'In the chosen area'};
 if(nearest.id===from)return {ru:'Вокруг себя',en:'Around myself'};
 const caster=scene.tokens[from],beyond=(aim.origin.x-nearest.x)*(nearest.x-caster.x)+(aim.origin.y-nearest.y)*(nearest.y-caster.y)+(aim.origin.z-nearest.z)*(nearest.z-caster.z);
 if(nearest.side==='enemy'&&beyond>0&&aim.evaluation.affectedEnemies.length)return {ru:'За спинами врагов',en:'Behind the enemies'};
 if(nearest.id==='npc-guard')return {ru:'У дозорного',en:'Near the guard'};
 if(nearest.id==='npc-mage')return {ru:'У вражеского мага',en:'Near the enemy mage'};
 return {ru:`Рядом с ${nearest.side==='party'?'героем ':''}«${nearest.name}»`,en:`Near ${nearest.name}`};
}
/** Visible ground/elevation-plane suggestions; authoritative admission also validates
 * any requested 3D grid point through the same ordinary spell action validator. */
export function partyFireballSelections(c:PartyCombat,from:string):string[]{
 const scene=hydratePartyGrid(c),caster=scene.tokens[from],candidates=new Set<string>();
 // Legacy actions remain valid on direct request. Show one useful suggestion per
 // exact affected set, cover/save modifiers and unattended-object ignition set.
 for(const o of scene.flammables)if(!o.wornOrCarried&&!o.ignited)candidates.add('point='+[o.x,o.y,o.z??0].join(','));
 for(const token of Object.values(scene.tokens))candidates.add(`point=${token.x}`);
 for(let x=caster.x-150;x<=caster.x+150;x+=5)candidates.add(`point=${x}`);
 for(const token of Object.values(scene.tokens).filter(t=>t.alive))for(let dx=-20;dx<=20;dx+=5)for(let dy=-20;dy<=20;dy+=5){
  const x=token.x+dx,y=token.y+dy,z=token.z;
  if(Math.max(Math.abs(x-caster.x),Math.abs(y-caster.y),Math.abs(z-caster.z))<=150)candidates.add(`point=${x},${y},${z}`);
 }
 // Append new verbal anchors after every historical candidate, preserving the
 // representative action IDs of pending declarations in earlier saves.
 for(const token of Object.values(scene.tokens))candidates.add(`point=${token.x},${token.y},${token.z}`);
 const behind=behindEnemies(scene,from);if(behind)candidates.add(`point=${behind.x},${behind.y},${behind.z}`);
 const outcomes=new Map<string,string>();
 for(const selection of candidates){
  const point=partyGridPoint(selection);if(!point)continue;
  const aim=evaluatePartyFireball(scene,from,point);if(!aim)continue;
  if(!partyGridTargets(aim,from).length&&!aim.evaluation.ignitedFlammables.length)continue;
  const signature=outcome(aim,from);
  if(!outcomes.has(signature))outcomes.set(signature,selection);
 }
 return [...outcomes.values()];
}
export function ignitePartyGridObjects(c:PartyCombat,aim:PartyGridAim):void{
 const ids=new Set(aim.evaluation.ignitedFlammables.map(o=>o.id));
 for(const object of c.tacticalScene!.flammables)if(ids.has(object.id))object.ignited=true;
}

/** Return just the first legal 5 ft step. The next step is planned only after
 * Opportunity Attacks, Ready, hazards and forced displacement have resolved. */
export function approachStep(c:PartyCombat,id:string,target:string,steps:number):GridPoint|undefined{
 const scene=hydratePartyGrid(c),start=scene.tokens[id],goal=scene.tokens[target];
 if(!start||!goal||steps<1||scene.distanceMetric!=='grid_5ft')return;
 const distance=(p:GridPoint)=>Math.max(Math.abs(p.x-goal.x),Math.abs(p.y-goal.y),Math.abs(p.z-goal.z));
 if(distance(start)<=5)return;
 const shadow={...scene,tokens:{...scene.tokens,[id]:{...start}}};
 const seen=new Set([start.x+','+start.y]);
 const frontier:{point:GridPoint;depth:number;first?:GridPoint}[]=[{point:start,depth:0}];
 let best=distance(start),first:GridPoint|undefined;
 for(let i=0;i<frontier.length;i++){
  const current=frontier[i];if(current.depth>=steps)continue;
  Object.assign(shadow.tokens[id],current.point);
  const neighbors:GridPoint[]=[];
  for(const dx of [-5,0,5])for(const dy of [-5,0,5]){
   const p={x:current.point.x+dx,y:current.point.y+dy,z:start.z};
   if(!seen.has(p.x+','+p.y))neighbors.push(p);
  }
  const length=(p:GridPoint)=>Math.abs(p.x-goal.x)+Math.abs(p.y-goal.y);
  neighbors.sort((a,b)=>distance(a)-distance(b)||length(a)-length(b));
  for(const point of neighbors){
   if(!evaluateTacticalMove(shadow,id,point).allowed)continue;
   seen.add(point.x+','+point.y);
   const next={point,depth:current.depth+1,first:current.first??point};
   if(distance(point)<=5)return next.first;
   if(distance(point)<best){best=distance(point);first=next.first;}
   frontier.push(next);
  }
 }
 return first;
}
