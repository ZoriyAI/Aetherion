import type {Scene} from './table-scene.ts'
import {localLight,type AmbientLight} from './campaign-environment.ts'
import {lightingEffects} from './systems.ts'

/** The table's graph owns location lighting; the observer owns the actual clock.
 * Empty light manifests do not grant a torch or turn night into daylight. */
export function tableAmbientLight(s:Scene,id=s.floor):AmbientLight{
 const actor=s.actors[id];if(!actor)throw new Error('Unknown table observer')
 return localLight({...actor,node:s.campaign?.current??actor.node,graph:s.campaign?.graph.nodes??actor.graph,environment:undefined}).light
}

/** Exploration observes this immediate location, not a fabricated distant target.
 * Placed sources illuminate the shared location until their real expiry time.
 * Tactical light radii need tactical positions and are not ambient board light. */
export function tableSight(s:Scene,id:string,distanceFeet=0){
 const actor=s.actors[id];if(!actor)throw new Error('Unknown table observer')
 const node=s.campaign?.current??actor.node,graph=s.campaign?.graph.nodes??actor.graph
 let light=tableAmbientLight(s,id)
 const rank={darkness:0,dim:1,bright:2}
 for(const owner of Object.values(s.actors)){
  const source=owner.environment?.lights?.[node];if(!source)continue
  const illuminated=localLight({...actor,node,graph,environment:{lights:{[node]:source}}},distanceFeet)
  if(rank[illuminated.light]>rank[light])light=illuminated.light
 }
 const darkvision=actor.pilot?.sheet.originMechanics.darkvisionFt
 const vision=lightingEffects({light,distanceFeet,senses:darkvision?{darkvision}:{}})
 const blinded=actor.hero.conditions.includes('Blinded')
 return {light,effectiveLight:vision.effectiveLight,visible:!blinded&&vision.canSeeTarget,disadvantage:vision.perceptionDisadvantage,reason:blinded?'blinded' as const:!vision.canSeeTarget?'darkness' as const:undefined}
}
