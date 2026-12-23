/** SRD5.2 pp29,48,54,58,62,89–91. Explicit weapon selections unlock
 * masteries; owning a weapon or having a class never selects one for a player. */
import type {Session} from './session.ts';
import {classDefinition,type ClassId} from './classes.ts';
import {CAMPAIGN_MARKET} from './campaign-market.ts';
import type {Action} from './contract.ts';
import type {PartyCombat} from './party-combat.ts';
import type {PartyWeapon} from './party-combat-rules.ts';
import {characterEquipment,CHARACTER_WEAPONS,type WeaponId} from './character-equipment.ts';
import {modifier,type WeaponMastery} from '../packages/rules-engine/index.ts';
import {evaluateCover,gridDistanceFt,euclideanDistanceFt} from '../packages/rules-engine/tactical-grid.ts';
import {partyCreatureSize,partyShoveDestination,applyPartyForcedPosition} from './party-grapple.ts';
import {partySpellSave} from './party-spell-effects.ts';
import type {RNG} from './game.ts';
import {masteryCapacity} from './weapon-mastery-capacity.ts';
export {masteryCapacity} from './weapon-mastery-capacity.ts';

export type PartyMasteryTraining={byClass:Partial<Record<ClassId,WeaponId[]>>;replacements?:Partial<Record<ClassId,{restEndedAt:number;count:number}>>};
export type MasterySession=Session&{partyMasteryTraining?:PartyMasteryTraining};
type TimedMark={from:string;to:string;expiresAtTurn:number};
export type PartyMasteryState={mastery?:{sap:TimedMark[];vex:TimedMark[];slow:TimedMark[];cleave:Record<string,number>;lightStarted:Record<string,number>;lightUsed:Record<string,number>}};
export type PartyMasteryEffect={kind:'weapon-mastery';from:string;to:string;weaponId:WeaponId;weapon:PartyWeapon;mastery:WeaponMastery;hit:boolean;dealtDamage:boolean;abilityModifier:number;proficiency:number;offered?:boolean;choice?:string;save?:{face:number;total:number;success:boolean;automaticFailure:boolean};inspirationChecked?:boolean;inspirationBonus?:number};
export type MasteryAttackIdentity={weaponId?:WeaponId;masteryExtra?:'nick'|'light'|'cleave'};
const label=(g:Session|undefined,ru:string,en:string)=>g?.config.locale==='en-US'?en:ru;
const names:Record<WeaponMastery,[string,string]>={cleave:['Рассекающее','Cleave'],graze:['Задевающее','Graze'],nick:['Быстрое','Nick'],push:['Отталкивающее','Push'],sap:['Ослабляющее','Sap'],slow:['Замедляющее','Slow'],topple:['Опрокидывающее','Topple'],vex:['Отвлекающее','Vex']};
const otherWeaponRu:Partial<Record<WeaponId,string>>={greataxe:'Секира',greatsword:'Двуручный меч',longbow:'Длинный лук',shortbow:'Короткий лук',rapier:'Рапира',quarterstaff:'Боевой посох',spear:'Копьё',mace:'Булава'};
export function weaponName(g:Session,id:WeaponId):string{
 const diegetic=g.config.worldRoster?.lexicon.find(item=>item.canonicalId==='item:'+id)?.diegeticName;if(diegetic)return diegetic;
 if(g.config.locale==='en-US')return CHARACTER_WEAPONS[id].name;
 const market=Object.hasOwn(CAMPAIGN_MARKET,id)?CAMPAIGN_MARKET[id as keyof typeof CAMPAIGN_MARKET]:undefined;
 const translated=market?.ru??otherWeaponRu[id];if(!translated)throw new RangeError('Missing weapon translation');return translated;
}
function className(g:Session,id:ClassId):string{return g.config.worldRoster?.classes.find(cls=>cls.canonicalId==='class:'+id)?.diegeticName??classDefinition(id).name[g.config.locale==='ru-RU'?'ru':'en'];}
const state=(c:PartyCombat)=>c.mastery??={sap:[],vex:[],slow:[],cleave:{},lightStarted:{},lightUsed:{}};
const living=(c:PartyCombat,id:string)=>!!c.state.actors[id]&&!c.state.actors[id].dead&&c.state.actors[id].hp>0;
function distance(c:PartyCombat,from:string,to:string){const s=c.tacticalScene;if(!s?.tokens[from]||!s.tokens[to])throw new RangeError('Mastery requires authoritative tactical positions');return s.distanceMetric==='euclidean'?euclideanDistanceFt(s.tokens[from],s.tokens[to]):gridDistanceFt(s.tokens[from],s.tokens[to]);}
function targetable(c:PartyCombat,from:string,to:string){const s=c.tacticalScene!;return evaluateCover(s,s.tokens[from],s.tokens[to])!=='total';}
function nextOwnTurn(c:PartyCombat,id:string){const n=c.state.initiative.length,at=c.state.initiative.findIndex(v=>v.actorId===id);return c.state.turn+((at-c.state.activeIndex+n)%n||n);}

function allowed(classId:ClassId,weaponId:WeaponId){const w=CHARACTER_WEAPONS[weaponId];return !!w&&(classId==='barbarian'?!w.ranged:classId==='rogue'?w.category==='simple'||!!w.finesse||!!w.light:['fighter','paladin','ranger'].includes(classId));}
export function hasPartyMastery(g:Session|undefined,weaponId:WeaponId):boolean{
 const training=(g as MasterySession|undefined)?.partyMasteryTraining;if(!g?.pilot||!training)return false;
 const chosen=Object.values(training.byClass).flat();if(new Set(chosen).size!==chosen.length)return false;
 return g.pilot.sheet.classes.some(cls=>{const list=training.byClass[cls.classId];return list&&list.length<=masteryCapacity(cls.classId,cls.level)&&new Set(list).size===list.length&&list.every(id=>allowed(cls.classId,id))&&list.includes(weaponId);});
}
export function masteryTrainingActions(g:Session):Action[]{
 if(!g.config.strictDnd2024||g.enemy||g.pending||g.hero.hp<=0)return [];
 const training=(g as MasterySession).partyMasteryTraining,actions:Action[]=[],weapons=Object.keys(CHARACTER_WEAPONS) as WeaponId[],allSelected=Object.values(training?.byClass??{}).flat();
 for(const cls of g.pilot?.sheet.classes??[]){
  const cap=masteryCapacity(cls.classId,cls.level),selected=training?.byClass[cls.classId]??[],rest=g.lastLongRestEndedAt;
  if(!cap)continue;
  for(const weaponId of weapons){if(!allowed(cls.classId,weaponId)||allSelected.includes(weaponId))continue;const w=CHARACTER_WEAPONS[weaponId],title=names[w.mastery];
   if(selected.length<cap)actions.push({id:`mastery:learn:${cls.classId}:${weaponId}`,label:label(g,`Мастерство: ${weaponName(g,weaponId)} · ${title[0]}`,`Weapon Mastery: ${weaponName(g,weaponId)} · ${title[1]}`),detail:label(g,`Выбор оружия · ${className(g,cls.classId)}: ${selected.length}/${cap}. Предмет не выдаётся.`,`Choose weapon mastery · ${className(g,cls.classId)}: ${selected.length}/${cap}. No item is granted.`),kind:'skill'});
   if(rest===undefined)continue;
   const replaced=training?.replacements?.[cls.classId],limit=['fighter','barbarian'].includes(cls.classId)?1:cap;
   if(replaced?.restEndedAt===rest&&replaced.count>=limit)continue;
   for(const old of selected)actions.push({id:`mastery:replace:${cls.classId}:${old}:${weaponId}`,label:label(g,`После долгого отдыха: заменить ${weaponName(g,old)} на ${weaponName(g,weaponId)}`,`After Long Rest: replace ${weaponName(g,old)} with ${weaponName(g,weaponId)}`),kind:'skill'});
  }
 }
 return actions;
}
export function actMasteryTraining(g:Session,id:string):void{
 const action=masteryTrainingActions(g).find(a=>a.id===id);if(!action)throw new RangeError('Mastery selection unavailable');
 const [,kind,className,first,second]=id.split(':'),classId=className as ClassId,actor=g as MasterySession;
 const training=actor.partyMasteryTraining??={byClass:{}},list=training.byClass[classId]??=[];
 if(kind==='learn')list.push(first as WeaponId);
 else{list[list.indexOf(first as WeaponId)]=second as WeaponId;const prior=training.replacements?.[classId],restEndedAt=g.lastLongRestEndedAt!;(training.replacements??={})[classId]={restEndedAt,count:prior?.restEndedAt===restEndedAt?prior.count+1:1};}
 g.gm=action.label;g.chronicle.push(g.gm);
}

export function refreshPartyMasteries(c:PartyCombat,endOfActorTurn?:string):void{
 const m=c.mastery;if(!m)return;
 m.sap=m.sap.filter(v=>v.expiresAtTurn>c.state.turn);m.slow=m.slow.filter(v=>v.expiresAtTurn>c.state.turn);
 m.vex=m.vex.filter(v=>v.expiresAtTurn>c.state.turn||v.expiresAtTurn===c.state.turn&&endOfActorTurn!==v.from);
}
export function partyMasterySlowPenalty(c:PartyCombat,id:string){return c.mastery?.slow.some(v=>v.to===id&&v.expiresAtTurn>c.state.turn)?10:0;}
/** Called only for a real first attack d20, never saves, movement or repeats. */
export function consumePartyMasteryAttack(c:PartyCombat,from:string,to:string){
 refreshPartyMasteries(c);const m=c.mastery;if(!m)return {advantage:false,disadvantage:false};
 const advantage=m.vex.some(v=>v.from===from&&v.to===to),disadvantage=m.sap.some(v=>v.to===from);
 m.vex=m.vex.filter(v=>v.from!==from||v.to!==to);m.sap=m.sap.filter(v=>v.to!==from);return {advantage,disadvantage};
}
export function notePartyLightAttack(c:PartyCombat,actors:Record<string,Session>,from:string,identity:MasteryAttackIdentity){
 if(identity.masteryExtra||!identity.weaponId||!CHARACTER_WEAPONS[identity.weaponId].light||c.state.initiative[c.state.activeIndex].actorId!==from||c.state.ledger.action!=='Attack'&&c.state.ledger.actionSurge!=='Attack')return;
 const e=characterEquipment(actors[from].pilot!.sheet);if(e.weapon===identity.weaponId&&!c.weaponsStowed?.includes(from))state(c).lightStarted[from]=c.state.turn;
}
export function masteryEffectFor(c:PartyCombat,actors:Record<string,Session>,attack:{from:string;to:string;weapon:PartyWeapon;spellId?:string}&MasteryAttackIdentity,hit:boolean,dealtDamage:boolean):PartyMasteryEffect|undefined{
 const id=attack.weaponId,g=actors[attack.from];if(!id||!g||attack.spellId||!hasPartyMastery(g,id)||c.weaponsStowed?.includes(attack.from))return;
 const mastery=CHARACTER_WEAPONS[id].mastery;if(mastery==='nick')return;
 return {kind:'weapon-mastery',from:attack.from,to:attack.to,weaponId:id,weapon:structuredClone(attack.weapon),mastery,hit,dealtDamage,abilityModifier:attack.weapon.flat,proficiency:g.pilot!.sheet.proficiencyBonus};
}
export function partyMasteryChoices(c:PartyCombat,actors:Record<string,Session>,e:PartyMasteryEffect){
 const g=actors[e.from],m=state(c),choices:{id:string;label:string}[]=[];if(!g)return choices;
 const add=(id:string,ru:string,en:string)=>choices.push({id:'mastery:'+id,label:label(g,ru,en)});
 if(e.mastery==='graze'&&!e.hit&&e.abilityModifier>0)add('graze',`Задевающее: ${e.abilityModifier} урона · без реакции`,`Graze: ${e.abilityModifier} damage · no Reaction`);
 if(!e.hit)return choices;
 if(e.mastery==='cleave'&&!e.weapon.ranged&&m.cleave[e.from]!==c.state.turn)for(const id of Object.keys(c.state.actors))if(id!==e.to&&living(c,id)&&c.state.actors[id].side!==c.state.actors[e.from].side&&distance(c,e.to,id)<=5&&distance(c,e.from,id)<=e.weapon.range&&targetable(c,e.from,id))add('cleave:'+id,`Рассекающее: ${c.profiles[id].name} · дополнительная атака без положительного модификатора урона`,`Cleave: ${c.profiles[id].name} · extra attack without positive ability damage modifier`);
 if(e.mastery==='push'&&living(c,e.to)&&['Tiny','Small','Medium','Large'].includes(partyCreatureSize(c,actors,e.to)??''))for(const feet of [5,10] as const)if(partyShoveDestination(c,e.from,e.to,feet))add('push:'+feet,`Отталкивающее: ${c.profiles[e.to].name} на ${feet} фт строго от себя`,`Push ${c.profiles[e.to].name} ${feet} ft straight away`);
 if(e.mastery==='slow'&&e.dealtDamage)add('slow',`Замедляющее: ${c.profiles[e.to].name} · скорость −10 фт`,`Slow ${c.profiles[e.to].name} · Speed −10 ft`);
 if(e.mastery==='topple'&&living(c,e.to)&&!c.monsters?.[e.to]?.block.conditionImmunities.includes('Prone'))add('topple',`Опрокидывающее: спасбросок ТЕЛ цели, СЛ ${8+e.abilityModifier+e.proficiency}`,`Topple: target CON save, DC ${8+e.abilityModifier+e.proficiency}`);
 return choices;
}
/** Mandatory hit properties have no optional spending or forced movement. */
export function applyMandatoryPartyMastery(c:PartyCombat,e:PartyMasteryEffect):void{
 if(!e.hit)return;const m=state(c),mark={from:e.from,to:e.to,expiresAtTurn:nextOwnTurn(c,e.from)};
 if(e.mastery==='sap')m.sap.push(mark);
 if(e.mastery==='vex'&&e.dealtDamage){m.vex=m.vex.filter(v=>v.from!==e.from||v.to!==e.to);m.vex.push(mark);}
 if(e.mastery==='sap'||e.mastery==='vex'&&e.dealtDamage)c.log.push(c.locale==='en-US'?`${c.profiles[e.from].name}: ${names[e.mastery][1]} → ${c.profiles[e.to].name}.`:`${c.profiles[e.from].name}: ${names[e.mastery][0]} → ${c.profiles[e.to].name}.`);
}
export function rollPartyTopple(c:PartyCombat,e:PartyMasteryEffect,rng:RNG):void{
 if(e.choice!=='mastery:topple'||e.save)return;e.save=partySpellSave(c,e.to,'con',8+e.abilityModifier+e.proficiency,rng);
}
export function applyPartyMasteryChoice(c:PartyCombat,actors:Record<string,Session>,e:PartyMasteryEffect,damage:(amount:number)=>void,extraAttack:(target:string,weapon:PartyWeapon,kind:'cleave')=>void):void{
 if(!e.choice||e.choice==='decline')return;
 if(!partyMasteryChoices(c,actors,e).some(option=>option.id===e.choice))throw new RangeError('Mastery choice unavailable');
 const m=state(c),[,kind,value]=e.choice.split(':');
 if(kind==='graze')damage(Math.max(0,e.abilityModifier));
 else if(kind==='cleave'){m.cleave[e.from]=c.state.turn;extraAttack(value,{...e.weapon,flat:Math.min(0,e.abilityModifier)},'cleave');}
 else if(kind==='push'){const destination=partyShoveDestination(c,e.from,e.to,Number(value) as 5|10);if(!destination)throw new RangeError('Push destination unavailable');applyPartyForcedPosition(c,e.to,destination);}
 else if(kind==='slow')m.slow.push({from:e.from,to:e.to,expiresAtTurn:nextOwnTurn(c,e.from)});
 else if(kind==='topple'){
  if(!e.save)throw new RangeError('Topple requires its actual CON saving throw');const total=e.save.total+(e.inspirationBonus??0),success=total>=8+e.abilityModifier+e.proficiency;
  c.lastRoll={actorId:e.to,kind:'saving-throw',ability:'con',face:e.save.face,bonus:e.save.total-e.save.face,total,success,...(e.inspirationBonus?{bardicBonus:e.inspirationBonus}:{})};
  if(!success&&!c.state.actors[e.to].conditions.includes('Prone'))c.state.actors[e.to].conditions.push('Prone');
 }
 c.log.push(label(actors[e.from],`${c.profiles[e.from].name}: ${names[e.mastery][0]} → ${c.profiles[e.to].name}.`,`${c.profiles[e.from].name}: ${names[e.mastery][1]} → ${c.profiles[e.to].name}.`));
}
function lightTargets(c:PartyCombat,actors:Record<string,Session>,id:string,mode:'nick'|'bonus'){
 const g=actors[id],e=g&&characterEquipment(g.pilot!.sheet),m=c.mastery;
 if(!g||!e?.offhand||!e.weapon||!CHARACTER_WEAPONS[e.weapon].light||c.weaponsStowed?.includes(id)||m?.lightStarted[id]!==c.state.turn||m.lightUsed[id]===c.state.turn||c.state.initiative[c.state.activeIndex].actorId!==id||c.state.ledger.action!=='Attack'&&c.state.ledger.actionSurge!=='Attack')return [];
 if(mode==='nick'&&(!hasPartyMastery(g,e.offhand)||CHARACTER_WEAPONS[e.offhand].mastery!=='nick')||mode==='bonus'&&c.state.ledger.bonusAction!==null)return [];
 return Object.values(c.state.actors).filter(a=>a.side!==c.state.actors[id].side&&living(c,a.id)&&distance(c,id,a.id)<=5&&targetable(c,id,a.id)).map(a=>({id:mode==='nick'?'mastery:nick:'+a.id:'light-attack:'+a.id,label:mode==='nick'?label(g,`Быстрое: ${c.profiles[a.id].name} · дополнительная атака: ${weaponName(g,e.offhand!)}, без бонусного действия`,`Nick: ${c.profiles[a.id].name} · extra ${weaponName(g,e.offhand!)} attack, no Bonus Action`):label(g,`Лёгкое оружие: ${c.profiles[a.id].name} · дополнительная атака: ${weaponName(g,e.offhand!)} · бонусное действие`,`Light weapon: ${c.profiles[a.id].name} · extra ${weaponName(g,e.offhand!)} attack · Bonus Action`)}));
}
export function partyNickChoices(c:PartyCombat,actors:Record<string,Session>,id:string){return lightTargets(c,actors,id,'nick');}
export function partyLightChoices(c:PartyCombat,actors:Record<string,Session>,id:string){return lightTargets(c,actors,id,'bonus');}
export function takePartyNick(c:PartyCombat,actors:Record<string,Session>,id:string,action:string):{target:string;weapon:PartyWeapon;weaponId:WeaponId}{
 if(!partyNickChoices(c,actors,id).some(a=>a.id===action))throw new RangeError('Nick extra attack unavailable');
 return takeLight(c,actors,id,action.split(':')[2]);
}
export function takePartyLight(c:PartyCombat,actors:Record<string,Session>,id:string,action:string):{target:string;weapon:PartyWeapon;weaponId:WeaponId}{
 if(!partyLightChoices(c,actors,id).some(a=>a.id===action))throw new RangeError('Light extra attack unavailable');
 return takeLight(c,actors,id,action.slice('light-attack:'.length));
}
function takeLight(c:PartyCombat,actors:Record<string,Session>,id:string,target:string):{target:string;weapon:PartyWeapon;weaponId:WeaponId}{
 const g=actors[id],weaponId=characterEquipment(g.pilot!.sheet).offhand!,w=CHARACTER_WEAPONS[weaponId],ability=w.finesse?Math.max(modifier(g.pilot!.sheet.abilities.str),modifier(g.pilot!.sheet.abilities.dex)):modifier(g.pilot!.sheet.abilities[w.ability]);
 state(c).lightUsed[id]=c.state.turn;return {target,weaponId,weapon:{...w,flat:Math.min(0,ability),bonus:ability+g.pilot!.sheet.proficiencyBonus-2*c.state.actors[id].exhaustion}};
}
