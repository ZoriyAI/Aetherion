/** Server-owned Fireball geometry. Legacy weapon/aura distances remain on positions. */
import type {PartyCombat} from './party-combat.ts';
import {TACTICAL_GRID_LIMITS,migrateParty1DToGrid,validateTacticalScene,evaluateSphereAoE,type UnifiedTacticalScene,type GridPoint,type SphereAimEvaluation} from '../packages/rules-engine/tactical-grid.ts';
export type PartyGridAim={origin:GridPoint;evaluation:SphereAimEvaluation};
/** Separate the original 1D positions (preserve every known X) from a missing
 * seat. Only the latter uses the v2 four-seat fallback. Never guess enemy X. */
function initialFormation(c:PartyCombat):UnifiedTacticalScene{
 const seats=c.players;
 const entries=Object.entries(c.positions);
 const profiles=Object.fromEntries(Object.entries(c.state.actors).map(([id,a])=>[id,{name:c.profiles[id].name,side:a.side as 'party'|'enemy',alive:!a.dead}]));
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
export function partyGridPosition(c:PartyCombat,id:string,x:number):void{
 const scene=hydratePartyGrid(c),token=scene.tokens[id];if(!token)throw new RangeError('Unknown moving actor');
 if(!Number.isFinite(x)||x%5!==0)throw new RangeError('Legacy movement must finish on the 5-foot grid');
 token.x=x;c.positions[id]=x;c.gridPositionSnapshot![id]=x;validateTacticalScene(scene);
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
 if(scene.bounds&&(['x','y','z'] as const).some(axis=>origin[axis]<scene.bounds!.min[axis]||origin[axis]>scene.bounds!.max[axis]))return;
 const evaluation=evaluateSphereAoE({scene,casterId:from,origin,rangeFt:150,radiusFt:20,spreadsAroundCorners:false,ignitesUnattendedFlammables:true});
 if(!evaluation.validOrigin)return;
 return {origin,evaluation};
}
export function partyGridTargets(aim:PartyGridAim,from:string):string[]{return [...(aim.evaluation.hitsCasterSelf?[from]:[]),...aim.evaluation.affectedAllies,...aim.evaluation.affectedEnemies];}
/** Visible ground/elevation-plane suggestions; authoritative admission also validates
 * any requested 3D grid point through the same ordinary spell action validator. */
export function partyFireballSelections(c:PartyCombat,from:string):string[]{
 const scene=hydratePartyGrid(c),caster=scene.tokens[from],candidates=new Set<string>();
 // Legacy actions remain valid on direct request. Show one useful suggestion per
 // exact affected set, cover/save modifiers and unattended-object ignition set.
 for(const token of Object.values(scene.tokens))candidates.add(`point=${token.x}`);
 for(let x=caster.x-150;x<=caster.x+150;x+=5)candidates.add(`point=${x}`);
 for(const token of Object.values(scene.tokens).filter(t=>t.alive))for(let dx=-20;dx<=20;dx+=5)for(let dy=-20;dy<=20;dy+=5){
  const x=token.x+dx,y=token.y+dy,z=token.z;
  if(Math.max(Math.abs(x-caster.x),Math.abs(y-caster.y),Math.abs(z-caster.z))<=150)candidates.add(`point=${x},${y},${z}`);
 }
 const outcomes=new Map<string,string>();
 for(const selection of candidates){
  const point=partyGridPoint(selection);if(!point)continue;
  const aim=evaluatePartyFireball(scene,from,point);if(!aim)continue;
  const targets=partyGridTargets(aim,from).sort(),objects=aim.evaluation.ignitedFlammables.map(o=>o.id).sort();
  if(!targets.length&&!objects.length)continue;
  const signature=JSON.stringify([targets.map(id=>[id,aim.evaluation.coverByTarget[id]??'none']),objects]);
  if(!outcomes.has(signature))outcomes.set(signature,selection);
 }
 return [...outcomes.values()];
}
export function ignitePartyGridObjects(c:PartyCombat,aim:PartyGridAim):void{
 const ids=new Set(aim.evaluation.ignitedFlammables.map(o=>o.id));
 for(const object of c.tacticalScene!.flammables)if(ids.has(object.id))object.ignited=true;
}
