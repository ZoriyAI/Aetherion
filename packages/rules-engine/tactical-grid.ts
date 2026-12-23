/** Shared server geometry, not a spell/damage resolver.
 * PHB 2024: /spell-descriptions#Fireball, /rules-glossary#AreaofEffect and #Cover.
 * Fireball has no around-corners exception. Total Cover excludes locations;
 * partial cover retains its +2/+5 Dexterity-save benefit.
 *
 * Table policy: coordinates are 5-ft cell anchors; Sphere membership uses those
 * anchors, including its origin and radius boundary. grid_5ft uses the largest
 * axis displacement (including diagonals); euclidean is an explicit alternative.
 * These rasterization/metric choices are table conventions, not invented RAW.
 * widthFt/heightFt describe an obstacle's XY footprint. Legacy obstacles without
 * verticalHeightFt are vertical columns; explicit height enables elevated rays.
 * No mutation, RNG, HP/slot accounting, or caller-controlled cover bypass.
 */
export type CoverLevel='none'|'half'|'three_quarters'|'total';
export interface GridPoint{x:number;y:number;z:number}
export interface GridToken extends GridPoint{id:string;name:string;side:'party'|'enemy'|'neutral';sizeFt:5|10|15|20;alive:boolean}
export interface TacticalObstacle{
 id:string;kind:'pillar'|'wall'|'low_wall'|'arrow_slit'|'barricade';x:number;y:number;
 widthFt:number;heightFt:number;cover:Exclude<CoverLevel,'none'>;blocksLineOfEffect:boolean;
 /** Vertical base and finite height; omitted height preserves the 2D column. */
 z?:number;verticalHeightFt?:number;
}
export interface FlammableObject{id:string;labelRu:string;labelEn:string;x:number;y:number;z?:number;wornOrCarried:boolean;ignited:boolean}
export interface UnifiedTacticalScene{
 lighting?:'bright'|'dim'|'darkness';
 tacticalLock?:{lockedBeforeChoice:true;geometry_digest:string};
 geometryVersion:2;mode:'solo'|'party';gridStepFt:5;tokens:Record<string,GridToken>;
 obstacles:TacticalObstacle[];flammables:FlammableObject[];
 migratedFrom:'native_v2'|'solo_zones_v1'|'party_1d_v1';
 distanceMetric?:'grid_5ft'|'euclidean';bounds?:{min:GridPoint;max:GridPoint};
}
export interface LegacySoloEnemy{name:string;hp:number;zone:number;arena?:string;minion?:{name:string;hp:number;adjacentToMain?:boolean}}
export interface SphereAimEvaluation{
 validOrigin:boolean;blockedByObstacleId?:string;outOfRange:boolean;affectedEnemies:string[];affectedAllies:string[];
 hitsCasterSelf:boolean;ignitedFlammables:FlammableObject[];coverByTarget:Record<string,CoverLevel>;
}
/** Admission limits protect numeric precision and bounded work, not D&D ranges. */
export const TACTICAL_GRID_LIMITS=Object.freeze({coordinateFt:100_000,extentFt:100_000,maxTokens:512,maxObstacles:512,maxFlammables:2048});
const ranks:Record<CoverLevel,number>={none:0,half:1,three_quarters:2,total:3};
const covers=new Set(['none','half','three_quarters','total']);
const obstacleKinds=new Set(['pillar','wall','low_wall','arrow_slit','barricade']);
const own=(value:object,key:string)=>Object.hasOwn(value,key);
function fail(message:string):never{throw new RangeError(message)}
function record(value:unknown,label:string):asserts value is Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))fail(`Invalid ${label}`)}
function text(value:unknown,label:string,max=256):asserts value is string{if(typeof value!=='string'||!value.trim()||value.length>max)fail(`Invalid ${label}`)}
function id(value:unknown):asserts value is string{text(value,'geometry id',128);if(['__proto__','prototype','constructor'].includes(value))fail('Reserved geometry id')}
function bool(value:unknown,label:string):asserts value is boolean{if(typeof value!=='boolean')fail(`Invalid ${label}`)}
function scalar(value:unknown,label:string,limit:number,positive=false):asserts value is number{
 if(typeof value!=='number'||!Number.isSafeInteger(value)||Math.abs(value)>limit||value%5!==0||positive&&value<=0)fail(`Invalid ${label}: bounded 5-ft integer required`);
}
function point(value:unknown,label='point'):asserts value is GridPoint{
 record(value,label);for(const axis of ['x','y','z'])scalar(value[axis],`${label}.${axis}`,TACTICAL_GRID_LIMITS.coordinateFt);
}
function same(a:GridPoint,b:GridPoint){return a.x===b.x&&a.y===b.y&&a.z===b.z}
function insideBounds(scene:UnifiedTacticalScene,p:GridPoint){const b=scene.bounds;return !b||p.x>=b.min.x&&p.x<=b.max.x&&p.y>=b.min.y&&p.y<=b.max.y&&p.z>=b.min.z&&p.z<=b.max.z}
function collection(value:unknown,label:string,max:number):asserts value is unknown[]{if(!Array.isArray(value)||value.length>max)fail(`Invalid ${label} count`)}
/** Validates structure/limits, not movement legality. Legacy actors may overlap;
 * migrations guarantee distinct starting cells, while movement owns occupancy. */
export function validateTacticalScene(value:unknown):asserts value is UnifiedTacticalScene{
 record(value,'scene');if(value.geometryVersion!==2||value.gridStepFt!==5||!['solo','party'].includes(value.mode as string)||!['native_v2','solo_zones_v1','party_1d_v1'].includes(value.migratedFrom as string))fail('Invalid tactical scene version or policy');
 if(value.lighting!==undefined&&!['bright','dim','darkness'].includes(value.lighting as string))fail('Unknown light');
 if(value.distanceMetric!==undefined&&!['grid_5ft','euclidean'].includes(value.distanceMetric as string))fail('Unknown distance metric');
 const scene=value as unknown as UnifiedTacticalScene;
 if(scene.bounds!==undefined){record(scene.bounds,'bounds');point(scene.bounds.min,'bounds.min');point(scene.bounds.max,'bounds.max');for(const axis of ['x','y','z'] as const)if(scene.bounds.min[axis]>scene.bounds.max[axis])fail('Reversed tactical bounds')}
 record(scene.tokens,'tokens');const entries=Object.entries(scene.tokens);if(entries.length>TACTICAL_GRID_LIMITS.maxTokens)fail('Too many tactical tokens');
 for(const [key,token] of entries){id(key);record(token,'token');id(token.id);if(token.id!==key)fail('Token key/id mismatch');text(token.name,'token name');point(token,'token');bool(token.alive,'token alive');if(!['party','enemy','neutral'].includes(token.side)||![5,10,15,20].includes(token.sizeFt))fail('Invalid token side or size');if(!insideBounds(scene,token))fail('Token outside tactical bounds')}
 collection(scene.obstacles,'obstacles',TACTICAL_GRID_LIMITS.maxObstacles);collection(scene.flammables,'flammables',TACTICAL_GRID_LIMITS.maxFlammables);
 const obstacleIds=new Set<string>();for(const obs of scene.obstacles){record(obs,'obstacle');id(obs.id);if(obstacleIds.has(obs.id))fail('Duplicate obstacle id');obstacleIds.add(obs.id);if(!obstacleKinds.has(obs.kind)||!['half','three_quarters','total'].includes(obs.cover))fail('Invalid obstacle kind or cover');
  point({x:obs.x,y:obs.y,z:obs.z??0},'obstacle');scalar(obs.widthFt,'obstacle width',TACTICAL_GRID_LIMITS.extentFt,true);scalar(obs.heightFt,'obstacle height',TACTICAL_GRID_LIMITS.extentFt,true);bool(obs.blocksLineOfEffect,'blocksLineOfEffect');
  if(obs.blocksLineOfEffect!==(obs.cover==='total'))fail('Total Cover must block line of effect; partial cover cannot become a total blocker');
  if(obs.verticalHeightFt!==undefined)scalar(obs.verticalHeightFt,'vertical height',TACTICAL_GRID_LIMITS.extentFt,true);
 }
 const objectIds=new Set<string>();for(const obj of scene.flammables){record(obj,'flammable');id(obj.id);if(objectIds.has(obj.id))fail('Duplicate flammable id');objectIds.add(obj.id);text(obj.labelRu,'flammable RU label');text(obj.labelEn,'flammable EN label');point({x:obj.x,y:obj.y,z:obj.z??0},'flammable');bool(obj.wornOrCarried,'wornOrCarried');bool(obj.ignited,'ignited');if(!insideBounds(scene,{x:obj.x,y:obj.y,z:obj.z??0}))fail('Object outside tactical bounds')}
}
export function gridDistanceFt(a:GridPoint,b:GridPoint):number{point(a);point(b);return Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y),Math.abs(a.z-b.z))}
export function euclideanDistanceFt(a:GridPoint,b:GridPoint):number{point(a);point(b);return Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)}
function distance(scene:UnifiedTacticalScene,a:GridPoint,b:GridPoint){return scene.distanceMetric==='euclidean'?euclideanDistanceFt(a,b):gridDistanceFt(a,b)}
/** Open obstacle interiors: a tangential ray or outward ray beginning on a face
 * is clear; a ray entering the obstacle from that face is blocked. Endpoint
 * contact alone does not put a target behind cover. Source inside solid cover
 * is blocked, including a zero-length aim into that solid cell. */
function segmentEntry(a:GridPoint,b:GridPoint,box:TacticalObstacle,includeBase=true):number|null{
 let enter=0,leave=1;
 const axes:[number,number,number,number][]=[
  [a.x,b.x,box.x-box.widthFt/2,box.x+box.widthFt/2],
  [a.y,b.y,box.y-box.heightFt/2,box.y+box.heightFt/2],
  ...(box.verticalHeightFt===undefined?[]:[[a.z,b.z,box.z??0,(box.z??0)+box.verticalHeightFt] as [number,number,number,number]]),
 ];
 for(const [index,[start,end,min,max]] of axes.entries()){const delta=end-start;if(delta===0){if((index===2&&includeBase?start<min:start<=min)||start>=max)return null;continue}let first=(min-start)/delta,last=(max-start)/delta;if(first>last)[first,last]=[last,first];enter=Math.max(enter,first);leave=Math.min(leave,last);if(enter>=leave)return null}
 return enter<1&&leave>0?Math.max(0,enter):null;
}
function endpointToken(token:GridToken,from:GridPoint,to:GridPoint){return same(token,from)||same(token,to)}
function checkedCover(scene:UnifiedTacticalScene,from:GridPoint,to:GridPoint,ignoreIds:readonly string[]):CoverLevel{
 let best:CoverLevel='none';for(const obs of scene.obstacles)if(segmentEntry(from,to,obs)!==null&&ranks[obs.cover]>ranks[best])best=obs.cover;
 if(best==='total')return best;
 for(const token of Object.values(scene.tokens)){
  if(!token.alive||endpointToken(token,from,to)||ignoreIds.includes(token.id))continue;
  const body:TacticalObstacle={id:token.id,kind:'barricade',x:token.x,y:token.y,z:token.z,widthFt:token.sizeFt,heightFt:token.sizeFt,verticalHeightFt:token.sizeFt,cover:'half',blocksLineOfEffect:false};
  // z is the creature's base, not the centre of its vertical body. The base
  // plane is included so ground rays retain their intervening-creature cover.
  if(segmentEntry(from,to,body)!==null&&ranks.half>ranks[best])best='half';
 }
 return best;
}
export function evaluateCover(scene:UnifiedTacticalScene,from:GridPoint,to:GridPoint,ignoreIds:string[]=[]):CoverLevel{
 validateTacticalScene(scene);point(from);point(to);if(!insideBounds(scene,from)||!insideBounds(scene,to))fail('Cover endpoint outside tactical bounds');
 if(!Array.isArray(ignoreIds)||ignoreIds.length>2)fail('Only source/target token exclusions are permitted');
 for(const key of ignoreIds){id(key);const token=own(scene.tokens,key)?scene.tokens[key]:undefined;if(!token||!endpointToken(token,from,to))fail('Cannot ignore an intervening cover token')}
 return checkedCover(scene,from,to,ignoreIds);
}
export function coverBonus(cover:CoverLevel):{acBonus:number|null;dexSaveBonus:number|null;targetable:boolean}{
 if(!covers.has(cover))fail('Unknown cover level');
 if(cover==='total')return {acBonus:null,dexSaveBonus:null,targetable:false};
 const bonus=cover==='half'?2:cover==='three_quarters'?5:0;return {acBonus:bonus,dexSaveBonus:bonus,targetable:true};
}
/** Derive direct targeting only from the current board. Cover is a physical
 * barrier. Light, senses and a spell's sight requirement remain separate. */
export function directTargetGeometry(scene:UnifiedTacticalScene, sourceId:string, targetId:string) {
 id(sourceId); id(targetId);
 if(!own(scene.tokens,sourceId)||!own(scene.tokens,targetId))throw new RangeError('Missing direct target or source');
 const from=scene.tokens[sourceId],to=scene.tokens[targetId];
 const cover=evaluateCover(scene,from,to,[sourceId,targetId]);
 const distanceFeet=scene.distanceMetric==='euclidean'?euclideanDistanceFt(from,to):gridDistanceFt(from,to);
 return {distanceFeet,cover,...coverBonus(cover)};
}
/** Mechanical scene facts supplied before play. A generator cannot set a
 * target, a bonus or a result. Table policy fixes the interpretation of cover. */
export type EncounterTerrain = {
 distanceMetric?: 'grid_5ft'|'euclidean';
 obstacles: Omit<TacticalObstacle, 'blocksLineOfEffect'>[];
}
export function terrainObstacles(terrain:EncounterTerrain):TacticalObstacle[] {
 return terrain.obstacles.map(o=>({...o,blocksLineOfEffect:o.cover==='total'}));
}
export function installEncounterTerrain(scene:UnifiedTacticalScene,terrain:EncounterTerrain) {
 const obstacles=terrainObstacles(terrain);
 const candidate={...scene,obstacles,distanceMetric:terrain.distanceMetric??scene.distanceMetric};
 validateTacticalScene(candidate);
 for(const t of Object.values(scene.tokens)){
  if(obstacles.some(o=>o.blocksLineOfEffect&&Math.abs(o.x-t.x)<(t.sizeFt+o.widthFt)/2&&
   Math.abs(o.y-t.y)<(t.sizeFt+o.heightFt)/2&&(o.z??0)<t.z+t.sizeFt&&
   (o.verticalHeightFt===undefined||(o.z??0)+o.verticalHeightFt>t.z)))throw new RangeError('Solid terrain overlaps a starting token');
 }
 scene.obstacles=obstacles;
 scene.distanceMetric=candidate.distanceMetric;
}
/** The same rule applies when previewing or committing an area in any mode.
 * Generated options can extend off an edge. Omit those candidates only. */
export function canPlaceArea(scene:UnifiedTacticalScene,source:GridPoint,origin:GridPoint,rangeFt:number) {
 validateTacticalScene(scene);point(source);point(origin);
 if(!Number.isFinite(rangeFt)||rangeFt<0)throw new RangeError('Invalid area range');
 if(!insideBounds(scene,source)||!insideBounds(scene,origin))return false;
 return distance(scene,source,origin)<=rangeFt&&checkedCover(scene,source,origin,[])!=='total';
}
export type TacticalMoveAdmission={allowed:true}|{allowed:false;reason:'invalid_destination'|'outside_bounds'|'occupied'|'solid_obstacle';blockerId?:string};
/** Validate a straight move without mutating its source. A creature cannot end
 * its move in another living creature's space. Passing through creatures is
 * separate from endpoint occupancy; solid geometry blocks the swept body.
 * Adjacent footprint edges and flush vertical faces do not overlap. */
export function evaluateTacticalMove(scene:UnifiedTacticalScene,actorId:string,destination:GridPoint):TacticalMoveAdmission{
 validateTacticalScene(scene);id(actorId);const mover=own(scene.tokens,actorId)?scene.tokens[actorId]:undefined;if(!mover)fail('Unknown moving token');
 try{point(destination,'movement destination')}catch(error){if(error instanceof RangeError)return {allowed:false,reason:'invalid_destination'};throw error}
 if(!insideBounds(scene,destination))return {allowed:false,reason:'outside_bounds'};
 for(const other of Object.values(scene.tokens))if(other.id!==actorId&&other.alive&&
  Math.abs(destination.x-other.x)<(mover.sizeFt+other.sizeFt)/2&&Math.abs(destination.y-other.y)<(mover.sizeFt+other.sizeFt)/2&&
  destination.z<other.z+other.sizeFt&&destination.z+mover.sizeFt>other.z)return {allowed:false,reason:'occupied',blockerId:other.id};
 for(const obstacle of scene.obstacles){if(!obstacle.blocksLineOfEffect)continue;
  const swept:TacticalObstacle={...obstacle,widthFt:obstacle.widthFt+mover.sizeFt,heightFt:obstacle.heightFt+mover.sizeFt,
   ...(obstacle.verticalHeightFt===undefined?{}:{z:(obstacle.z??0)-mover.sizeFt,verticalHeightFt:obstacle.verticalHeightFt+mover.sizeFt})};
  if(segmentEntry(mover,destination,swept,false)!==null)return {allowed:false,reason:'solid_obstacle',blockerId:obstacle.id};
 }
 return {allowed:true};
}
function hp(value:unknown,label:string){if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)fail(`Invalid ${label}`)}
function token(id:string,name:string,side:GridToken['side'],p:GridPoint,alive:boolean):GridToken{return {id,name,side,...p,sizeFt:5,alive}}
function overlapsObstacle(p:GridPoint,obstacle:TacticalObstacle){return Math.abs(p.x-obstacle.x)<(5+obstacle.widthFt)/2&&Math.abs(p.y-obstacle.y)<(5+obstacle.heightFt)/2}
export function migrateSoloZonesToGrid(input:{heroName:string;heroHp:number;heroDead?:boolean;terrain?:EncounterTerrain;enemy:LegacySoloEnemy}):UnifiedTacticalScene{
 record(input,'solo migration');text(input.heroName,'hero name');hp(input.heroHp,'hero HP');record(input.enemy,'enemy');text(input.enemy.name,'enemy name');hp(input.enemy.hp,'enemy HP');if(![0,1,2].includes(input.enemy.zone))fail('Unknown legacy solo zone');
 if(input.heroDead!==undefined)bool(input.heroDead,'hero dead');
 const mainX=[5,20,50][input.enemy.zone],tokens:Record<string,GridToken>={hero:token('hero',input.heroName,'party',{x:0,y:0,z:0},input.heroDead!==true),main:token('main',input.enemy.name,'enemy',{x:mainX,y:0,z:0},input.enemy.hp>0)};
 const obstacles:TacticalObstacle[]=input.terrain?terrainObstacles(input.terrain):input.enemy.arena==='spire'?[{id:'spire-pillar-1',kind:'pillar',x:10,y:5,widthFt:5,heightFt:5,cover:'total',blocksLineOfEffect:true}]:[];
 if(input.enemy.minion){const minion=input.enemy.minion;text(minion.name,'minion name');hp(minion.hp,'minion HP');if(minion.adjacentToMain!==undefined)bool(minion.adjacentToMain,'adjacentToMain');const adjacent=minion.adjacentToMain!==false;
  const candidates=adjacent?[{x:mainX,y:5,z:0},{x:mainX,y:-5,z:0},{x:mainX+5,y:0,z:0},{x:mainX-5,y:0,z:0}]:[{x:mainX+15,y:0,z:0},{x:mainX+15,y:5,z:0},{x:mainX+15,y:-5,z:0}];
  const p=candidates.find(p=>!Object.values(tokens).some(t=>same(t,p))&&!obstacles.some(o=>overlapsObstacle(p,o)));if(!p)fail('No unoccupied legacy minion placement');tokens.minion=token('minion',minion.name,'enemy',p,minion.hp>0);
 }
 const scene:UnifiedTacticalScene={geometryVersion:2,mode:'solo',gridStepFt:5,distanceMetric:'grid_5ft',tokens,obstacles,flammables:[],migratedFrom:'solo_zones_v1'};if(input.terrain)installEncounterTerrain(scene,input.terrain);else validateTacticalScene(scene);return scene;
}
export function migrateParty1DToGrid(input:{positions:Record<string,number>;profiles:Record<string,{name:string;side:'party'|'enemy';alive:boolean}>}):UnifiedTacticalScene{
 record(input,'party migration');record(input.positions,'legacy positions');record(input.profiles,'legacy profiles');if(Object.keys(input.positions).length>TACTICAL_GRID_LIMITS.maxTokens)fail('Too many legacy tokens');
 const tokens:Record<string,GridToken>={},perX=new Map<number,number>();
 for(const [key,x] of Object.entries(input.positions)){id(key);scalar(x,'legacy X',TACTICAL_GRID_LIMITS.coordinateFt);if(!own(input.profiles,key))fail(`Missing legacy profile: ${key}`);const profile=input.profiles[key];record(profile,'legacy profile');text(profile.name,'profile name');bool(profile.alive,'profile alive');if(!['party','enemy'].includes(profile.side))fail('Invalid legacy side');
  const index=perX.get(x)??0;perX.set(x,index+1);const y=index===0?0:Math.ceil(index/2)*5*(index%2?1:-1);tokens[key]=token(key,profile.name,profile.side,{x,y,z:0},profile.alive);
 }
 const scene:UnifiedTacticalScene={geometryVersion:2,mode:'party',gridStepFt:5,distanceMetric:'grid_5ft',tokens,obstacles:[],flammables:[],migratedFrom:'party_1d_v1'};validateTacticalScene(scene);return scene;
}
function empty(outOfRange=false,blockedByObstacleId?:string):SphereAimEvaluation{return {validOrigin:false,outOfRange,...(blockedByObstacleId?{blockedByObstacleId}:{}),affectedEnemies:[],affectedAllies:[],hitsCasterSelf:false,ignitedFlammables:[],coverByTarget:{}}}
export function evaluateSphereAoE(input:{scene:UnifiedTacticalScene;casterId:string;origin:GridPoint;rangeFt:number;radiusFt:number;spreadsAroundCorners?:boolean;ignitesUnattendedFlammables:boolean}):SphereAimEvaluation{
 record(input,'sphere input');validateTacticalScene(input.scene);id(input.casterId);point(input.origin,'origin');scalar(input.rangeFt,'spell range',TACTICAL_GRID_LIMITS.extentFt);scalar(input.radiusFt,'sphere radius',TACTICAL_GRID_LIMITS.extentFt);if(input.rangeFt<0||input.radiusFt<0)fail('Range and radius must be nonnegative');bool(input.ignitesUnattendedFlammables,'ignitesUnattendedFlammables');if(input.spreadsAroundCorners!==undefined&&input.spreadsAroundCorners!==false)fail('D&D 2024 Sphere cannot bypass cover');
 const {scene,origin}=input,caster=own(scene.tokens,input.casterId)?scene.tokens[input.casterId]:undefined;if(!caster)fail(`Unknown caster: ${input.casterId}`);if(!caster.alive)fail('Inactive caster');if(!insideBounds(scene,origin))fail('Origin outside tactical bounds');
 if(distance(scene,caster,origin)>input.rangeFt)return empty(true);
 const blockers=scene.obstacles.map(obs=>({obs,entry:obs.blocksLineOfEffect?segmentEntry(caster,origin,obs):null})).filter((b):b is {obs:TacticalObstacle;entry:number}=>b.entry!==null).sort((a,b)=>a.entry-b.entry||a.obs.id.localeCompare(b.obs.id));
 // Reject the selected aim point. The caller can explicitly select the near-side
 // point described in the PHB; never detonate silently at an unseen substitute.
 if(blockers.length)return empty(false,blockers[0].obs.id);
 const result:SphereAimEvaluation={...empty(),validOrigin:true};
 for(const current of Object.values(scene.tokens)){
  if(!current.alive||distance(scene,origin,current)>input.radiusFt)continue;
  const cover=checkedCover(scene,origin,current,[]);result.coverByTarget[current.id]=cover;if(cover==='total')continue;
  if(current.id===caster.id)result.hitsCasterSelf=true;else if(current.side===caster.side)result.affectedAllies.push(current.id);else result.affectedEnemies.push(current.id);
 }
 if(input.ignitesUnattendedFlammables)for(const obj of scene.flammables){const p={x:obj.x,y:obj.y,z:obj.z??0};if(!obj.wornOrCarried&&!obj.ignited&&distance(scene,origin,p)<=input.radiusFt&&checkedCover(scene,origin,p,[])!=='total')result.ignitedFlammables.push({...obj})}
 return result;
}
