import {createHash} from 'node:crypto';
import type {UnifiedTacticalScene} from '../packages/rules-engine/tactical-grid.ts';

/** Bind the mechanics to this campaign. Translations and actor display names
 * may change on a read-only reconnect and do not affect targeting. */
export function geometryDigest(campaignId:string,scene:UnifiedTacticalScene){
 const tokens=Object.keys(scene.tokens).sort().map(id=>{
  const t=scene.tokens[id];
  return [id,t.side,t.x,t.y,t.z,t.sizeFt,t.alive];
 });
 const obstacles=scene.obstacles.map(o=>[o.id,o.kind,o.x,o.y,o.z,o.widthFt,o.heightFt,o.verticalHeightFt,o.cover,o.blocksLineOfEffect]);
 const flammables=scene.flammables.map(o=>[o.id,o.x,o.y,o.z,o.wornOrCarried,o.ignited]);
 const bounds=scene.bounds&&[scene.bounds.min,scene.bounds.max].map(p=>[p.x,p.y,p.z]);
 const canonical={campaignId,version:scene.geometryVersion,mode:scene.mode,step:scene.gridStepFt,
  metric:scene.distanceMetric??'grid_5ft',bounds,tokens,obstacles,flammables};
 return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/** Only a migration or an accepted server action can commit a new layout. */
export function sealGrid(campaignId:string,scene:UnifiedTacticalScene){
 scene.tacticalLock={lockedBeforeChoice:true,geometry_digest:geometryDigest(campaignId,scene)};
}
export function verifyGrid(campaignId:string,scene?:UnifiedTacticalScene){
 if(scene&&(!scene.tacticalLock||scene.tacticalLock.lockedBeforeChoice!==true||scene.tacticalLock.geometry_digest!==geometryDigest(campaignId,scene)))
  throw new RangeError('Tactical scene no longer matches the saved turn');
}

/** Legacy packets remain valid for ordinary actions. An area commitment must
 * prove it was previewed against this exact board, including after resuming. */
export function matchesTacticalTurn(scene:UnifiedTacticalScene|undefined,provided:string|undefined,action?:string){
 const expected=scene?.tacticalLock?.geometry_digest;
 const committing=typeof action==='string'&&(action.startsWith('class:aim:fireball:')||action.startsWith('cast:fireball:')||action.startsWith('class:entangle:')||action.startsWith('class:moonbeam:'));
 if(committing&&(!expected||provided===undefined))return false;
 return provided===undefined||provided===expected;
}
