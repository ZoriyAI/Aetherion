import {activeMoonbeam,moonbeamContains} from './solo-moonbeam.ts';
import {campaignMarketCount,campaignMarketConsume,campaignMarketState} from './campaign-market.ts';
import {createWorldPhysicsProfile,resolveElementalInteraction} from './world-physics.ts';
import type {Game} from './game.ts';
import type {ClassGame} from './class-actions.ts';
import {lightingEffects} from './systems.ts';
import {soloGridView} from './solo-grid.ts';
import {conditionEffects,type Condition} from '../packages/rules-engine/index.ts';
import {directTargetGeometry,coverBonus} from '../packages/rules-engine/tactical-grid.ts';

export type AmbientLight='bright'|'dim'|'darkness';
export type CampaignEnvironment={
 // Placed point lights stay at the location, with an explicit end time.
 placedLamps?:Record<string,boolean>;
 lights?:Record<string,{kind:'torch'|'magic'|'lamp';expiresAt:number;brightFt:number;dimFt:number}>;
 enemyDarkvisionFt?:Partial<Record<'main'|'minion',number>>;
};
/** SRD 5.2, Lamp and Oil. The lamp stays at this location, so it cannot
 * simultaneously be traded or relit elsewhere. Refueling costs one flask. */
export function canLightLamp(g:Game){
 return g.config.strictDnd2024&&!localLight(g).source
  &&(g.environment?.placedLamps?.[g.node]===true||campaignMarketCount(g,'lamp')>0)
  &&campaignMarketCount(g,'oil')>0&&campaignMarketCount(g,'tinderbox')>0;
}
export function placeLamp(g:Game){
 if(!canLightLamp(g))throw Error('Lamp, tinderbox and fuel required');
 const ignition=resolveElementalInteraction(createWorldPhysicsProfile({elementalInteractions:[{id:'fire-fuel'}]}),{damageType:'fire',oil:true});
 if(!ignition.ignites)throw Error('Oil did not ignite');
 const e=g.environment??={},placed=e.placedLamps??={},lights=e.lights??={};
 const held=campaignMarketState(g).held;
 if(!placed[g.node])held.lamp=campaignMarketCount(g,'lamp')-1;
 campaignMarketConsume(g,'oil');placed[g.node]=true;
 lights[g.node]={kind:'lamp',expiresAt:g.minutes+360,brightFt:15,dimFt:30};
}
export function takeSpentLamp(g:Game){
 const placed=g.environment?.placedLamps;
 if(!placed?.[g.node]||localLight(g).source==='lamp')throw Error('No empty lamp here');
 campaignMarketState(g).held.lamp=campaignMarketCount(g,'lamp')+1;
 placed[g.node]=false;
}
export function localLight(g:Game,distance=0,point?:import('../packages/rules-engine/tactical-grid.ts').GridPoint){
 const hour=Math.floor(g.minutes/60)%24;
 let ambient=g.enemy?.tacticalScene?.lighting??g.graph.find(n=>n.id===g.node)?.lighting??
  (hour>=6&&hour<18?'bright':g.config.setting==='cyberpunk'?'dim':'darkness');
 const beam=activeMoonbeam(g),position=point??g.enemy?.tacticalScene?.tokens.hero;
 if(beam&&position&&ambient==='darkness'&&moonbeamContains(beam.origin,position)&&!g.flags.some(f=>['antimagic','emp_antimagic'].includes(f)))ambient='dim';
 const source=g.environment?.lights?.[g.node];
 if(source&&source.expiresAt>g.minutes&&distance<=source.brightFt+source.dimFt){
  const light:AmbientLight=distance<=source.brightFt||ambient==='bright'?'bright':'dim';
  return {light,source:source.kind};
 }
 return {light:ambient,source:undefined};
}
function senses(g:Game){return (g as ClassGame).pilot?.sheet.originMechanics;}
function visibility(g:Game,feet:number,blocked=false,point?:import('../packages/rules-engine/tactical-grid.ts').GridPoint){
 const darkvision=senses(g)?.darkvisionFt??0;
 return lightingEffects({light:localLight(g,feet,point).light,distanceFeet:feet,senses:darkvision?{darkvision}:{},targetBehindTotalCover:blocked});
}
export function visualCheck(g:Game){
 if(!g.config.strictDnd2024)return {visible:true,disadvantage:false};
 const v=visibility(g,0);
 return {visible:v.canSeeTarget&&!g.hero.conditions.includes('Blinded'),disadvantage:v.perceptionDisadvantage};
}
export function attackContext(g:Game,target:'main'|'minion'=g.combatTarget){
 const normal={sees:true,seen:true,cover:coverBonus('none')};
 if(!g.enemy||!g.config.strictDnd2024)return normal;
 const scene=soloGridView(g),from=scene.tokens.hero,to=scene.tokens[target];
 if(!to)return normal;
 const {distanceFeet:feet,cover:grade}=directTargetGeometry(scene,'hero',target);
 const cover=coverBonus(grade);
 const darkvision=g.environment?.enemyDarkvisionFt?.[target]??0;
 // An observer sees the light on the target, not the light at their own feet.
 const seen=lightingEffects({light:localLight(g).light,distanceFeet:feet,senses:darkvision?{darkvision}:{},
   targetBehindTotalCover:!cover.targetable,targetInvisible:g.hero.conditions.includes('Invisible')}).canSeeTarget;
 const sees=visibility(g,feet,!cover.targetable,to).canSeeTarget&&!g.hero.conditions.includes('Blinded');
 return {seen,sees,cover};
}
export function canHideHere(g:Game){
 if(!g.config.strictDnd2024)return g.node==='spire'&&g.enemy!.zone!==0;
 const e=g.enemy!;
 return (['main','minion'] as const).every(id=>{
  if((id==='main'?e.hp:e.minion?.hp??0)<=0)return true;
  const ctx=attackContext(g,id);
  return !ctx.seen&&(!ctx.cover.targetable||ctx.cover.acBonus===5||localLight(g).light==='darkness');
 });
}
export function canDodge(g:Game){
 const state=conditionEffects(g.hero.conditions as Condition[],g.hero.exhaustion);
 return state.canAct&&!state.speedZero&&(senses(g)?.speedFt??30)>state.speedPenaltyFeet;
}
