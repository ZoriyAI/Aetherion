import {bloodiedFrenzy} from './party-monsters.ts';
import {partyIsSqueezing} from './party-movement-environment.ts';
import type {PartyCombat} from './party-combat.ts';
import {partyMasterySlowPenalty} from './party-mastery.ts';
import {PARTY_SPELLS,partyAreaContains,type PartySpell} from './party-spells.ts';
import {conditionEffects,rollDice,rollD20,resolveSavingThrow,type Condition} from '../packages/rules-engine/index.ts';
import {combatDodgeBenefits} from '../packages/rules-engine/combat.ts';
import type {RNG} from './game.ts';
import type {Ability} from './classes.ts';
import {hydratePartyGrid} from './party-grid.ts';
import {evaluateCover,type CoverLevel} from '../packages/rules-engine/tactical-grid.ts';
export type PartySpellEffect={id:string;sourceId:string;spellId:string;targets:string[];expiresAtMinute:number;dc:number;concentration:boolean;condition?:Condition;endOfSourceTurn?:number;excludedIds?:string[];damageDice?:number;damageType?:'radiant'|'necrotic';lastTriggeredTurn?:Record<string,number>};
export function partyCombatMinute(c:PartyCombat){return (c.startedAtMinute??0)+(c.state.round-1)/10+c.state.activeIndex/(10*c.state.initiative.length);}
export function refreshPartySpellEffects(c:PartyCombat){
 c.spellEffects??=[];
 c.spellEffects=c.spellEffects.filter(e=>e.expiresAtMinute>partyCombatMinute(c)&&(!e.concentration||c.state.actors[e.sourceId].concentrating===e.id&&conditionEffects(c.state.actors[e.sourceId].conditions,c.state.actors[e.sourceId].exhaustion).canConcentrate&&!c.state.actors[e.sourceId].dead));
 for(const [id,conditions] of Object.entries(c.spellConditionBase??{}))for(const [condition,base] of Object.entries(conditions)){
  const a=c.state.actors[id],present=base||c.spellEffects.some(e=>e.condition===condition&&e.targets.includes(id));
  a.conditions=a.conditions.filter(v=>v!==condition);if(present)a.conditions.push(condition as Condition);
 }
 // Gaining Incapacitated ends concentration immediately, including away from own turn.
 for(const a of Object.values(c.state.actors))if(!conditionEffects(a.conditions,a.exhaustion).canConcentrate)a.concentrating=null;
 const invalid=c.spellEffects.some(e=>e.concentration&&c.state.actors[e.sourceId].concentrating!==e.id);
 if(invalid)refreshPartySpellEffects(c);
 refreshPartyAuraSpeeds(c);
}
export function addPartySpellEffect(c:PartyCombat,effect:PartySpellEffect){
 c.spellEffects??=[];c.spellConditionBase??={};
 if(effect.condition)for(const id of effect.targets){c.spellConditionBase[id]??={};c.spellConditionBase[id][effect.condition]??=c.state.actors[id].conditions.includes(effect.condition);}
 c.spellEffects.push(effect);refreshPartySpellEffects(c);
}
export function partySpellD20Bonus(c:PartyCombat,id:string,rng:RNG){
 let bonus=0;for(const spell of ['bless','bane'])if(c.spellEffects?.some(e=>e.spellId===spell&&e.targets.includes(id)))bonus+=(spell==='bless'?1:-1)*rollDice(rng,1,4);return bonus;
}
export function partySpellAC(c:PartyCombat,id:string){return c.profiles[id].ac+(c.shields.includes(id)?5:0)+(c.spellEffects?.some(e=>e.spellId==='shield-of-faith'&&e.targets.includes(id))?2:0);}
export function partySpellSave(c:PartyCombat,id:string,ability:Ability,dc:number,rng:RNG,spellId?:string,saveBonus=0){
 const a=c.state.actors[id],p=c.profiles[id];
 if((ability==='str'||ability==='dex')&&conditionEffects(a.conditions,a.exhaustion).autoFailStrengthDexteritySaves){
  c.log.push(c.locale==='en-US'?`${p.name}: ${ability.toUpperCase()} save automatically fails · no roll.`:`${p.name}: спасбросок ${ability==='str'?'СИЛ':'ЛОВ'} автоматически провален · без броска.`);
  return {face:0,total:0,success:false,automaticFailure:true};
 }
 const advantage=bloodiedFrenzy(c,id)||ability==='dex'&&combatDodgeBenefits(a,true).dexteritySaveAdvantage||p.savingThrowAdvantages?.includes(ability);
 const disadvantage=ability==='dex'&&(a.conditions.includes('Restrained')||partyIsSqueezing(c,id))||spellId==='shatter'&&p.creatureType==='Construct';
 const face=rollD20(rng,!!advantage,disadvantage),bonus=p.saves[ability]+partySpellD20Bonus(c,id,rng)+saveBonus;
 const save=resolveSavingThrow(face,bonus,dc,ability,a.conditions);
 const name=c.locale==='en-US'?ability.toUpperCase():({str:'СИЛ',dex:'ЛОВ',con:'ТЕЛ',int:'ИНТ',wis:'МДР',cha:'ХАР'} as const)[ability];
 c.log.push(`${p.name}: ${name} ${face}${bonus>=0?'+':''}${bonus} = ${save.total} / ${c.locale==='en-US'?'DC':'СЛ'} ${dc} · ${save.success?'✓':'✗'}`);
 return save;
}
export function partySpellTargets(c:PartyCombat,from:string,spell:PartySpell,selection:string):string[]{
 if(!spell.area)return selection.replace(/^(blind|deaf)=/,'').split(',');
 const location=Number(selection.split('=')[1]);
 if(spell.area.shape==='sphere'){
  const scene=hydratePartyGrid(c),source=scene.tokens[from],origin={x:location,y:source.y,z:source.z};
  if(scene.bounds&&(['x','y','z'] as const).some(axis=>origin[axis]<scene.bounds!.min[axis]||origin[axis]>scene.bounds!.max[axis]))return [];
  if(evaluateCover(scene,source,origin)==='total')return [];
 }
 return Object.keys(c.state.actors).filter(id=>!c.state.actors[id].dead&&partyAreaContains(spell.area!,c.positions[from],location,c.positions[id])&&partySpellCover(c,from,spell,selection,id)!=='total');
}
/** Non-Fireball areas retain their declared legacy extent; obstruction and
 * DEX cover still resolve from that area's origin, never from the victim list. */
export function partySpellCover(c:PartyCombat,from:string,spell:PartySpell,selection:string,target:string):CoverLevel{
 const scene=hydratePartyGrid(c),source=scene.tokens[from],origin=spell.area?.shape==='sphere'?{x:Number(selection.split('=')[1]),y:source.y,z:source.z}:source;
 return evaluateCover(scene,origin,scene.tokens[target]);
}
export function partySpellTargetGroups(ids:string[],maximum:number):string[][]{
 const groups:string[][]=[];
 for(let mask=1;mask<2**ids.length;mask++){const set=ids.filter((_,i)=>mask&(1<<i));if(set.length<=maximum)groups.push(set);}
 return groups;
}
export function partySpellEndTurn(c:PartyCombat,id:string,rng:RNG){
 for(const e of c.spellEffects??[]){
  if(e.targets.includes(id)&&['hold-person','hold-monster','blindness-deafness'].includes(e.spellId)&&partySpellSave(c,id,PARTY_SPELLS[e.spellId].ability!,e.dc,rng,e.spellId).success)e.targets=e.targets.filter(t=>t!==id);
 }
 c.spellEffects=c.spellEffects?.filter(e=>!(e.sourceId===id&&e.endOfSourceTurn!==undefined&&e.endOfSourceTurn<c.state.turn));refreshPartySpellEffects(c);
}

export function inPartyGuardians(c:PartyCombat,e:PartySpellEffect,id:string,positions=c.positions){
 return e.spellId==='spirit-guardians'&&id!==e.sourceId&&!e.excludedIds?.includes(id)&&!c.state.actors[id].dead&&partyAreaContains({shape:'emanation',size:15},positions[e.sourceId],0,positions[id]);
}
export function refreshPartyAuraSpeeds(c:PartyCombat){
 c.auraBaseSpeeds??={};
 for(const a of Object.values(c.state.actors)){
  c.auraBaseSpeeds[a.id]??=a.speed;
  const base=Math.max(0,c.auraBaseSpeeds[a.id]-(c.slow[a.id]?10:0)-partyMasterySlowPenalty(c,a.id));
  const penalty=conditionEffects(a.conditions,a.exhaustion).speedPenaltyFeet;
  // Speed is already reduced by Exhaustion before the aura halves that Speed.
  // The combat engine subtracts this penalty at use, so retain its adapter basis.
  a.speed=c.spellEffects?.some(e=>inPartyGuardians(c,e,a.id))?Math.floor(Math.max(0,base-penalty)/2)+penalty:base;
 }
}
export function partyGuardiansTriggers(c:PartyCombat,mode:'created'|'move'|'end',mover?:string,previous?:Record<string,number>):{effectId:string;sourceId:string;targetId:string;dc:number;dice:number;type:'radiant'|'necrotic'}[]{
 const effects=[];
 for(const e of c.spellEffects??[])if(e.spellId==='spirit-guardians')for(const id of Object.keys(c.state.actors)){
  const crosses=(other:PartySpellEffect)=>{
   if(mode!=='move'||!previous||other.spellId!=='spirit-guardians'||id===other.sourceId||other.excludedIds?.includes(id)||c.state.actors[id].dead||mover!==id&&mover!==other.sourceId||inPartyGuardians(c,other,id,previous))return false;
   const before=previous[id]-previous[other.sourceId],after=c.positions[id]-c.positions[other.sourceId];
   return Math.min(before,after)<=15&&Math.max(before,after)>=-15;
  };
  const inside=inPartyGuardians(c,e,id),crossed=crosses(e);
  if(!(inside&&mode==='end'&&mover===id||crossed))continue;
  const strongest=(c.spellEffects??[]).filter(other=>inPartyGuardians(c,other,id)||crosses(other)).reduce((best,other)=>(other.damageDice??0)>=(best.damageDice??0)?other:best,e);if(strongest!==e)continue;
  e.lastTriggeredTurn??={};if(e.lastTriggeredTurn[id]===c.state.turn)continue;e.lastTriggeredTurn[id]=c.state.turn;
  effects.push({effectId:e.id,sourceId:e.sourceId,targetId:id,dc:e.dc,dice:e.damageDice!,type:e.damageType!});
 }
 return effects;
}
