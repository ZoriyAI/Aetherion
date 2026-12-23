/** PHB2024 pp363/366; SRD5.2 pp182/190. Unarmed control uses the
 * defender's save, never an attack roll or the 2014 contested check. */
import {bloodiedFrenzy} from './party-monsters.ts';
import type {PartyCombat} from './party-combat.ts';
import type {Session} from './session.ts';
import type {RNG} from './game.ts';
import {speciesDefinition} from './classes.ts';
import {characterEquipment} from './character-equipment.ts';
import {hydratePartyGrid} from './party-grid.ts';
import {coverBonus,evaluateCover,evaluateTacticalMove,gridDistanceFt,euclideanDistanceFt,validateTacticalScene,type GridPoint} from '../packages/rules-engine/tactical-grid.ts';
import {conditionEffects,modifier,proficiency,rollD20,skillBonus,resolveAbilityCheck,type Skill} from '../packages/rules-engine/index.ts';
import {combatDodgeBenefits} from '../packages/rules-engine/combat.ts';
import type {MonsterSize} from '../packages/rules-engine/events.ts';
import {resolveUnarmedControl} from './systems.ts';
import {partySpellSave} from './party-spell-effects.ts';

export type PartyGrapple={from:string;to:string;dc:number;reach:5};
export type PartyControlEffect={kind:'unarmed-control';from:string;to:string;mode:'grapple'|'push'|'prone';ability?:'str'|'dex';save?:{face:number;total:number;success:boolean;automaticFailure:boolean};inspirationChecked?:boolean;inspirationBonus?:number};
export type PartyEscapeEffect={kind:'grapple-escape';from:string;to:string;skill:'athletics'|'acrobatics';face?:number;bonus?:number;inspirationChecked?:boolean;inspirationBonus?:number};
export type PartyGrappleState={grapples?:PartyGrapple[];grappleConditionBase?:Record<string,boolean>;controlSizes?:Record<string,MonsterSize>};
type Choice={id:string;label:string;detail?:string};
const sizes:MonsterSize[]=['Tiny','Small','Medium','Large','Huge','Gargantuan'];
const label=(c:PartyCombat,ru:string,en:string)=>c.locale==='en-US'?en:ru;
export function partyCreatureSize(c:PartyCombat,actors:Record<string,Session>,id:string):MonsterSize|undefined{
 const explicit=c.controlSizes?.[id];if(explicit)return explicit;
 const block=c.monsters?.[id]?.block;if(block)return block.size;
 const g=actors[id];if(g){const options=speciesDefinition(g.pilot!.sheet.origin.speciesId).sizeOptions;return options.length===1?options[0]:undefined;}
 // These two source-owned gate statblocks are Medium humanoids.
 if(id==='npc-guard'||id==='npc-mage')return 'Medium';
}
export function partyGrappleDistance(c:PartyCombat,from:string,to:string):number{
 const s=hydratePartyGrid(c);return s.distanceMetric==='euclidean'?euclideanDistanceFt(s.tokens[from],s.tokens[to]):gridDistanceFt(s.tokens[from],s.tokens[to]);
}
export function refreshPartyGrapples(c:PartyCombat):void{
 c.grapples??=[];const prior=c.grapples;
 c.grapples=prior.filter(g=>{const a=c.state.actors[g.from],b=c.state.actors[g.to];return a&&b&&!a.dead&&!b.dead&&a.hp>0&&!conditionEffects(a.conditions,a.exhaustion).incapacitated&&partyGrappleDistance(c,g.from,g.to)<=g.reach;});
 const targets=new Set([...prior.map(g=>g.to),...Object.keys(c.grappleConditionBase??{})]);
 for(const id of targets){const a=c.state.actors[id];if(!a)continue;
  if(c.grapples.some(g=>g.to===id)){c.grappleConditionBase??={};c.grappleConditionBase[id]??=a.conditions.includes('Grappled');if(!a.conditions.includes('Grappled'))a.conditions.push('Grappled');}
  else if(c.grappleConditionBase?.[id]!==undefined){if(!c.grappleConditionBase[id])a.conditions=a.conditions.filter(v=>v!=='Grappled');delete c.grappleConditionBase[id];}
 }
}
export function partyGrappleFreeHands(c:PartyCombat,actors:Record<string,Session>,id:string):number{
 const g=actors[id];if(!g)return 0;
 const e=characterEquipment(g.pilot!.sheet),held=e.weapon!==null&&!c.weaponsStowed?.includes(id),shared=e.material?.form==='quarterstaff'&&e.weapon==='quarterstaff'&&held;
 const used=(e.shield?1:0)+(held?e.hands:0)+(e.offhand?1:0)+(e.material?.access==='held'&&!shared?1:0)+Number(Boolean(e.heldItem))+(c.grapples??[]).filter(v=>v.from===id).length;
 return Math.max(0,2-used);
}
function controlModifier(c:PartyCombat,actors:Record<string,Session>,id:string):number{
 const a=c.state.actors[id],g=actors[id],e=g&&characterEquipment(g.pilot!.sheet);
 const monkWeapon=e?.weapon===null||c.weaponsStowed?.includes(id)||['dagger','mace','quarterstaff','sickle','spear','shortsword'].includes(e?.weapon??'');
 const martial=g?.pilot!.sheet.classes.some(v=>v.classId==='monk')&&!e?.armor&&!e?.shield&&monkWeapon;
 return martial?Math.max(modifier(a.strength),modifier(a.dexterity)):modifier(a.strength);
}
export function partyControlDC(c:PartyCombat,actors:Record<string,Session>,id:string):number{return 8+controlModifier(c,actors,id)+proficiency(c.profiles[id].level);}
export function canPartyControl(c:PartyCombat,actors:Record<string,Session>,from:string,to:string,mode:PartyControlEffect['mode']):boolean{
 const a=c.state.actors[from],b=c.state.actors[to];if(!a||!b||from===to||a.dead||b.dead||a.hp<=0||!conditionEffects(a.conditions,a.exhaustion).canAct)return false;
 const own=partyCreatureSize(c,actors,from),target=partyCreatureSize(c,actors,to);if(!own||!target||sizes.indexOf(target)>sizes.indexOf(own)+1||partyGrappleDistance(c,from,to)>5)return false;
 const scene=c.tacticalScene!;if(evaluateCover(scene,scene.tokens[from],scene.tokens[to])==='total')return false;
 if(mode==='grapple'&&(partyGrappleFreeHands(c,actors,from)<1||(c.grapples??[]).some(g=>g.from===from&&g.to===to)))return false;
 if(c.monsters?.[to]?.block.conditionImmunities.includes(mode==='grapple'?'Grappled':'Prone')&&mode!=='push')return false;
 return true;
}
export function partyShoveDestination(c:PartyCombat,from:string,to:string,feet:5|10=5):GridPoint|undefined{
 const scene=hydratePartyGrid(c),a=scene.tokens[from],b=scene.tokens[to];
 // A straight five-foot push follows the declared actor/target geometry.
 const next={x:b.x+feet*Math.sign(b.x-a.x),y:b.y+feet*Math.sign(b.y-a.y),z:b.z+feet*Math.sign(b.z-a.z)};
 const ray={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},delta={x:next.x-b.x,y:next.y-b.y,z:next.z-b.z};
 if(ray.x*delta.y!==ray.y*delta.x||ray.x*delta.z!==ray.z*delta.x||ray.y*delta.z!==ray.z*delta.y)return;
 const travelled=scene.distanceMetric==='euclidean'?euclideanDistanceFt(b,{...b,...next}):gridDistanceFt(b,{...b,...next});
 return travelled===feet&&evaluateTacticalMove(scene,to,next).allowed?next:undefined;
}
export function applyPartyForcedPosition(c:PartyCombat,id:string,p:GridPoint):void{const s=hydratePartyGrid(c);if(!evaluateTacticalMove(s,id,p).allowed)throw new RangeError('Forced movement destination unavailable');Object.assign(s.tokens[id],p);c.positions[id]=p.x;c.gridPositionSnapshot![id]=p.x;validateTacticalScene(s);refreshPartyGrapples(c);}
export function partyGrappleChoices(c:PartyCombat,actors:Record<string,Session>,id:string):Choice[]{
 const g=actors[id],a=c.state.actors[id],choices:Choice[]=[];
 if(!g)return choices;
 if(!partyCreatureSize(c,actors,id))for(const size of speciesDefinition(g.pilot!.sheet.origin.speciesId).sizeOptions)choices.push({id:`control-size:${size}`,label:label(c,`Размер героя: ${size==='Small'?'Маленький':'Средний'}`,`Character size: ${size}`)});
 if(c.state.ledger.action===null||c.state.ledger.attacksRemaining>0)for(const to of Object.keys(c.state.actors))if(c.state.actors[to].side!==a.side){
  for(const mode of ['grapple','push','prone'] as const)if(canPartyControl(c,actors,id,to,mode)&&(mode!=='push'||partyShoveDestination(c,id,to)))choices.push({id:`${mode==='grapple'?'grapple':`shove-${mode}`}:${to}`,label:label(c,`${mode==='grapple'?'Захват':mode==='push'?'Толкнуть на 5 фт от себя':'Сбить с ног'}: ${c.profiles[to].name}`,`${mode==='grapple'?'Grapple':mode==='push'?'Shove 5 ft away':'Shove Prone'}: ${c.profiles[to].name}`),detail:label(c,`Одна атака · спасбросок СИЛ или ЛОВ цели, СЛ ${partyControlDC(c,actors,id)}`,`One attack · target chooses STR or DEX save, DC ${partyControlDC(c,actors,id)}`)});
 }
 for(const grip of c.grapples??[]){
  if(grip.from===id)choices.push({id:`release-grapple:${grip.to}`,label:label(c,`Отпустить: ${c.profiles[grip.to].name} · без действия`,`Release ${c.profiles[grip.to].name} · no action`)});
  if(grip.to===id&&c.state.ledger.action===null)for(const skill of ['athletics','acrobatics'] as const)choices.push({id:`escape-grapple:${skill}:${grip.from}`,label:label(c,`Вырваться: ${skill==='athletics'?'Атлетика':'Акробатика'} · действие, СЛ ${grip.dc}`,`Escape: ${skill==='athletics'?'Athletics':'Acrobatics'} · Action, DC ${grip.dc}`)});
 }
 return choices;
}
export function setPartyControlSize(c:PartyCombat,actors:Record<string,Session>,id:string,value:string):void{
 if(partyCreatureSize(c,actors,id)||!speciesDefinition(actors[id].pilot!.sheet.origin.speciesId).sizeOptions.includes(value as 'Small'|'Medium'))throw new RangeError('Creature size choice unavailable');
 (c.controlSizes??={})[id]=value as MonsterSize;
}
export function releasePartyGrapple(c:PartyCombat,from:string,to:string):void{
 if(!c.grapples?.some(g=>g.from===from&&g.to===to))throw new RangeError('No such grapple');
 c.grapples=c.grapples.filter(g=>g.from!==from||g.to!==to);refreshPartyGrapples(c);
}
export function partyGrappledAttackDisadvantage(c:PartyCombat,from:string,to:string):boolean{return (c.grapples??[]).some(g=>g.to===from&&g.from!==to);}
export function partyControlSaveAbility(c:PartyCombat,id:string,dc:number):'str'|'dex'{
 const a=c.state.actors[id],p=c.profiles[id];
 const chance=(ability:'str'|'dex')=>{let success=0;const adv=bloodiedFrenzy(c,id)||ability==='dex'&&combatDodgeBenefits(a,true).dexteritySaveAdvantage||p.savingThrowAdvantages?.includes(ability),dis=ability==='dex'&&a.conditions.includes('Restrained');for(let i=1;i<=20;i++)for(let j=1;j<=20;j++)if((adv&&!dis?Math.max(i,j):dis&&!adv?Math.min(i,j):i)+p.saves[ability]>=dc)success++;return success;};
 return chance('dex')>chance('str')?'dex':'str';
}
export function rollPartyControl(c:PartyCombat,actors:Record<string,Session>,effect:PartyControlEffect,rng:RNG):void{
 effect.ability??=partyControlSaveAbility(c,effect.to,partyControlDC(c,actors,effect.from));
 if(!effect.save){
  const p=c.profiles[effect.to],prior=p.savingThrowAdvantages;
  if(actors[effect.to]?.pilot?.sheet.active.rage)p.savingThrowAdvantages=[...(prior??[]),'str'];
  const scene=hydratePartyGrid(c),cover=evaluateCover(scene,scene.tokens[effect.from],scene.tokens[effect.to]);
  try{effect.save=partySpellSave(c,effect.to,effect.ability,partyControlDC(c,actors,effect.from),rng,undefined,effect.ability==='dex'?coverBonus(cover).dexSaveBonus??0:0);}finally{p.savingThrowAdvantages=prior;}
 }
}
export function applyPartyControl(c:PartyCombat,actors:Record<string,Session>,effect:PartyControlEffect):boolean{
 const save=effect.save!,dc=partyControlDC(c,actors,effect.from),total=save.total+(effect.inspirationBonus??0),success=!save.automaticFailure&&total>=dc;
 if(!save.automaticFailure)c.lastRoll={actorId:effect.to,kind:'saving-throw',ability:effect.ability,face:save.face,bonus:save.total-save.face,total,success,...(effect.inspirationBonus?{bardicBonus:effect.inspirationBonus}:{})};
 const result=resolveUnarmedControl({kind:effect.mode==='grapple'?'grapple':'shove',strengthModifier:controlModifier(c,actors,effect.from),proficiencyBonus:proficiency(c.profiles[effect.from].level),targetSaveAbility:effect.ability!,targetSaveTotal:save.automaticFailure?dc-1:total,shoveMode:effect.mode==='prone'?'prone':'push'});
 if(result.success){
  if(effect.mode==='grapple'){c.grapples??=[];c.grapples.push({from:effect.from,to:effect.to,dc,reach:5});refreshPartyGrapples(c);}
  else if(effect.mode==='prone'){if(!c.state.actors[effect.to].conditions.includes('Prone'))c.state.actors[effect.to].conditions.push('Prone');}
  else {const next=partyShoveDestination(c,effect.from,effect.to);if(next)applyPartyForcedPosition(c,effect.to,next);refreshPartyGrapples(c);}
 }
 c.log.push(label(c,`${c.profiles[effect.from].name} → ${c.profiles[effect.to].name}: ${effect.mode==='grapple'?'захват':effect.mode==='prone'?'толчок на землю':'толчок на 5 фт'} · ${result.success?'успех':'цель устояла'}.`,`${c.profiles[effect.from].name} → ${c.profiles[effect.to].name}: ${effect.mode==='grapple'?'Grapple':effect.mode==='prone'?'Shove Prone':'Shove 5 ft'} · ${result.success?'success':'target resists'}.`));return result.success;
}
export function rollPartyEscape(c:PartyCombat,actors:Record<string,Session>,effect:PartyEscapeEffect,rng:RNG):void{
 if(effect.face!==undefined)return;const a=c.state.actors[effect.from],g=actors[effect.from],skill=effect.skill as Skill;
 const bonus=g?skillBonus(g.pilot!.sheet.abilities,skill,c.profiles[effect.from].level,g.hero.expertiseSkills?.includes(skill)?'expertise':g.hero.skillProficiencies?.includes(skill)?'proficient':'none',a.exhaustion):a.checkBonuses[skill]??modifier(effect.skill==='athletics'?a.strength:a.dexterity)-2*a.exhaustion;
 effect.bonus=bonus+(g?.hero.jackOfAllTrades&&!g.hero.skillProficiencies?.includes(skill)?Math.floor(proficiency(c.profiles[effect.from].level)/2):0);
 effect.face=rollD20(rng,effect.skill==='athletics'&&!!g?.pilot!.sheet.active.rage,conditionEffects(a.conditions,a.exhaustion).abilityCheckDisadvantage);
}
export function applyPartyEscape(c:PartyCombat,effect:PartyEscapeEffect):boolean{
 const grip=c.grapples?.find(g=>g.to===effect.from&&g.from===effect.to);if(!grip)return true;
 const total=effect.face!+effect.bonus!+(effect.inspirationBonus??0),success=resolveAbilityCheck(effect.face!,effect.bonus!+(effect.inspirationBonus??0),grip.dc,c.state.actors[effect.from].conditions).success;
 c.lastRoll={actorId:effect.from,kind:'ability-check',ability:effect.skill==='athletics'?'str':'dex',face:effect.face!,bonus:effect.bonus!,total,success,...(effect.inspirationBonus?{bardicBonus:effect.inspirationBonus}:{})};
 c.log.push(label(c,`${c.profiles[effect.from].name}: ${effect.skill==='athletics'?'Атлетика':'Акробатика'} ${effect.face} ${effect.bonus!>=0?'+':''}${effect.bonus} = ${total} / СЛ ${grip.dc} · ${success?'вырвался':'захват сохраняется'}.`,`${c.profiles[effect.from].name}: ${effect.skill==='athletics'?'Athletics':'Acrobatics'} ${effect.face} ${effect.bonus!>=0?'+':''}${effect.bonus} = ${total} / DC ${grip.dc} · ${success?'escaped':'still Grappled'}.`));
 if(success)releasePartyGrapple(c,effect.to,effect.from);return success;
}
export function partyDragPlan(c:PartyCombat,actors:Record<string,Session>,from:string,to:string,delta:number):{source:GridPoint;target:GridPoint;extraCost:number}|undefined{
 const grip=c.grapples?.find(g=>g.from===from&&g.to===to);if(!grip||![-5,5].includes(delta))return;
 const original=hydratePartyGrid(c),scene=structuredClone(original),a=scene.tokens[from],b=scene.tokens[to],source={x:a.x+delta,y:a.y,z:a.z},target={x:b.x+delta,y:b.y,z:b.z};
 // Validate both routes against the final simultaneous formation, with only the
 // moving partner removed from occupancy during each admission check.
 b.alive=false;const first=evaluateTacticalMove(scene,from,source);b.alive=true;a.alive=false;const second=evaluateTacticalMove(scene,to,target);a.alive=true;
 if(!first.allowed||!second.allowed)return;
 const own=partyCreatureSize(c,actors,from),other=partyCreatureSize(c,actors,to);if(!own||!other)return;
 const extraCost=other==='Tiny'||sizes.indexOf(own)-sizes.indexOf(other)>=2?0:Math.abs(delta);
 return {source,target,extraCost};
}
export function applyPartyDrag(c:PartyCombat,from:string,to:string,plan:{source:GridPoint;target:GridPoint}):void{
 const s=hydratePartyGrid(c);Object.assign(s.tokens[from],plan.source);Object.assign(s.tokens[to],plan.target);
 c.positions[from]=plan.source.x;c.positions[to]=plan.target.x;c.gridPositionSnapshot![from]=plan.source.x;c.gridPositionSnapshot![to]=plan.target.x;validateTacticalScene(s);refreshPartyGrapples(c);
}
