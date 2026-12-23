import type {PartyCombat} from './party-combat.ts';
import type {Session} from './session.ts';
import type {MoveIntent} from '../packages/rules-engine/combat.ts';
import {computeMovementCostFeet2024} from '../engine/world_physics_environment_v14.ts';
import {movementSpeed} from '../packages/rules-engine/index.ts';
import {createWorldPhysicsProfile,jumpDistance,resolveJump} from './world-physics.ts';
import {partyGridMove} from './party-grid.ts';

/** Server-authored facts for the actor's current route/space. A declaration to
 * climb or swim cannot manufacture a wall, water, narrow passage or speed. */
export type PartyMovementEnvironment={source:string;mode:'walk'|'climb'|'swim';difficultTerrain?:boolean;squeezing?:boolean;specialSpeedFeet?:number};
export type PartyMovementEnvironmentState={movementEnvironment?:Record<string,PartyMovementEnvironment>};
export function setPartyMovementEnvironment(c:PartyCombat,id:string,facts:PartyMovementEnvironment){
 if(!c.state.actors[id])throw new RangeError('Unknown movement actor');
 if(!facts.source.trim()||!['walk','climb','swim'].includes(facts.mode))throw new RangeError('Movement requires an authored source and mode');
 for(const value of [facts.difficultTerrain,facts.squeezing])if(value!==undefined&&typeof value!=='boolean')throw new RangeError('Movement facts must be explicit');
 if(facts.specialSpeedFeet!==undefined&&(!Number.isFinite(facts.specialSpeedFeet)||facts.specialSpeedFeet<=0||facts.mode==='walk'))throw new RangeError('Special movement speed requires a positive authored climb/swim speed');
 (c.movementEnvironment??={})[id]=structuredClone(facts);
}
export function partyMovementPlan(c:PartyCombat,id:string,feet:number){
 if(!Number.isFinite(feet)||feet<0)throw new RangeError('Invalid movement distance');
 const facts=c.movementEnvironment?.[id],actor=c.state.actors[id];
 const special=facts?.specialSpeedFeet!==undefined;
 const intent:MoveIntent={feet,difficultTerrain:!!facts?.difficultTerrain,squeezing:!!facts?.squeezing,
  climbing:facts?.mode==='climb',swimming:facts?.mode==='swim',hasClimbSpeed:special,hasSwimSpeed:special};
 const cost=computeMovementCostFeet2024(feet,!!intent.difficultTerrain,(!!intent.climbing||!!intent.swimming)&&!special,!!intent.squeezing)+(actor.conditions.includes('Prone')?feet:0);
 return {intent,cost,speedFeet:movementSpeed(facts?.specialSpeedFeet??actor.speed,actor.conditions,actor.exhaustion),baseSpeedFeet:facts?.specialSpeedFeet??actor.speed};
}
export function partyIsSqueezing(c:PartyCombat,id:string){return c.movementEnvironment?.[id]?.squeezing===true;}
export type PartyJump={kind:'long'|'high';feet:number;runUpFeet:number};
export function partyJumpPlan(c:PartyCombat,actors:Record<string,Session>,id:string,jump:PartyJump){
 const actor=c.state.actors[id],g=actors[id],facts=c.movementEnvironment?.[id];
 if(!g||!actor||actor.conditions.includes('Prone')||facts&&facts.mode!=='walk'||c.grapples?.some(v=>v.from===id))throw new RangeError('Jump requires free on-foot movement');
 if(!['long','high'].includes(jump.kind)||!Number.isSafeInteger(jump.feet)||!jump.feet||![0,10].includes(jump.runUpFeet))throw new RangeError('Invalid jump declaration');
 if(jump.kind==='long'&&jump.feet%5!==0)throw new RangeError('Long-jump destination must use the current 5ft grid');
 const direction=Math.sign(jump.feet),feet=Math.abs(jump.feet),runUp=partyMovementPlan(c,id,jump.runUpFeet);
 const profile=createWorldPhysicsProfile({gravityG:g.config.gravityG??1});
 const left=runUp.speedFeet*(1+c.state.ledger.dashCount)-c.state.ledger.movementSpent;
 const cost=runUp.cost+feet*(facts?.squeezing?2:1);
 resolveJump(profile,{kind:jump.kind,strengthScore:actor.strength,runUpFeet:jump.runUpFeet,distanceFeet:feet,movementAvailableFeet:Math.max(0,left)});
 if(cost>left)throw new RangeError('Insufficient movement for this jump route');
 const to=c.positions[id]+direction*(jump.runUpFeet+(jump.kind==='long'?feet:0));
 if(!partyGridMove(c,id,to).allowed&&to!==c.positions[id])throw new RangeError('Jump route blocked');
 return {to,cost,feet,profile,landingCheck:jump.kind==='long'&&!!facts?.difficultTerrain};
}
export function partyJumpChoices(c:PartyCombat,actors:Record<string,Session>,id:string){
 const g=actors[id],actor=c.state.actors[id],choices:{id:string;label:string;detail:string}[]=[];
 if(!g||!actor)return choices;
 const ru=g.config.locale==='ru-RU';
 for(const kind of ['long','high'] as const)for(const runUpFeet of [0,10]){
  const maximum=jumpDistance(createWorldPhysicsProfile({gravityG:g.config.gravityG??1}),{kind,strengthScore:actor.strength,runUpFeet});
  const step=kind==='long'?5:1;
  for(let feet=step;feet<=maximum;feet+=step)for(const direction of kind==='high'&&runUpFeet===0?[1]:[-1,1]){
   const jump={kind,feet:feet*direction,runUpFeet};
   let plan;try{plan=partyJumpPlan(c,actors,id,jump);}catch(error){if(error instanceof RangeError)continue;throw error;}
   choices.push({id:`jump:${kind}:${jump.feet}:${runUpFeet}`,label:ru?`Прыжок ${kind==='long'?'в длину':'в высоту'} ${feet} фт${runUpFeet?` · разбег 10 фт ${direction>0?'вперёд':'назад'}`:kind==='long'?` · ${direction>0?'вперёд':'назад'}, с места`:' · с места'}`:`${kind==='long'?'Long':'High'} Jump ${feet} ft${runUpFeet?` · 10ft run-up ${direction>0?'forward':'backward'}`:kind==='long'?` · ${direction>0?'forward':'backward'}, standing`:' · standing'}`,
    detail:(ru?`Перемещение: ${plan.cost} фт. Действие не тратится.`:`Movement: ${plan.cost} ft. No Action cost.`)+(plan.landingCheck?(ru?' Приземление: Ловкость (Акробатика) СЛ 10, при провале Ничком.':' Landing: DC 10 Dexterity (Acrobatics), Prone on failure.'):'')});
  }
 }
 return choices;
}
