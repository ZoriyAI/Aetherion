import type {Game,RNG} from './game.ts';
import {buildCharacter} from './classes.ts';
import {characterArmorClass,CHARACTER_WEAPONS} from './character-equipment.ts';
import {applyDamage,type DamageDefense} from '../packages/rules-engine/damage.ts';
import {deathSave,modifier,rollDie,savingThrowBonus,type DeathState} from '../packages/rules-engine/index.ts';

export type SupportProfile={
 id:string;statSource:'migrated_support_v2';role:'cleric'|'rogue'|'fighter';level:number;
 hp:number;maxHp:number;ac:number;dexSaveBonus:number;death:DeathState;stable:boolean;dead:boolean;
 strike?:Strike;defenses?:DamageDefense;recoveryDueAtMinute?:number;
};

function supportSheet(role:SupportProfile['role'],level:number){
 return buildCharacter({classId:role,level,origin:{speciesId:'human',backgroundId:role==='rogue'?'criminal':role==='cleric'?'acolyte':'soldier'}});
}

type Strike={count:number;sides:number;reach:number;bonus:number;flat:number};
function equippedStrike(sheet:ReturnType<typeof supportSheet>):Strike|undefined{
 const key=sheet.equipment?.weapon;
 if(!key)return;
 const w=CHARACTER_WEAPONS[key];
 if(w.ranged)return;
 const flat=modifier(sheet.abilities[w.ability]);
 return {count:w.count,sides:w.sides,reach:w.range,bonus:flat+sheet.proficiencyBonus,flat};
}
export function supportStrike(a:SupportProfile){
 // Saves predating equipment retain the level at which the ally joined.
 return a.strike??=equippedStrike(supportSheet(a.role,a.level));
}

/** This is a table choice for old support records, never a claim about the
 * NPC's past stats. Use the existing class sheets and freeze the result once.
 * A later encounter cannot revive, heal or rescale an existing companion. */
export function bindSupport(g:Game,id:string){
 if(!id||!g.enemy)throw new RangeError('Missing support identity');
 const profiles=g.supportAllies??=[];
 let profile=profiles.find(a=>a.id===id);
 if(!profile){
  const role=id==='order_light'?'cleric':id==='shadow_guild'?'rogue':'fighter';
  const sheet=supportSheet(role,g.hero.level);
  const dexSaveBonus=savingThrowBonus(sheet.abilities.dex,sheet.totalLevel,sheet.savingThrows.includes('dex'));
  profile={id,statSource:'migrated_support_v2',role,level:sheet.totalLevel,ac:characterArmorClass(sheet),strike:equippedStrike(sheet),
   hp:sheet.maxHp,maxHp:sheet.maxHp,dexSaveBonus,death:{success:0,failure:0},dead:false,stable:false};
  profiles.push(profile);
 }
 g.enemy.supportId=id;
 return profile;
}
export function combatSupport(g:Game){
 const id=g.enemy?.supportId;
 return id?g.supportAllies?.find(a=>a.id===id):undefined;
}
export function burnSupport(ally:SupportProfile,damage:number){
 const result=applyDamage({strictDnd2024:true,target:{...ally,tempHP:0,partySize:1},components:[{type:'fire',amount:damage}]});
 const {hp,death,dead,stable}=result.target;
 Object.assign(ally,{hp,death,dead,stable});
 if(!stable)ally.recoveryDueAtMinute=undefined;
 return result.hpDamage-result.overflow;
}
export function supportTurn(g:Game,rng:RNG){
 const a=combatSupport(g);
 if(!a||a.hp>0||a.dead||a.stable)return;
 const face=rollDie(rng,20),r=deathSave(face,a.death);
 a.death={success:r.success,failure:r.failure};a.dead=r.dead;a.stable=r.stable;
 if(r.revived)a.hp=1;
 if(r.stable)a.recoveryDueAtMinute=g.minutes+60*rollDie(rng,4);
 const name=g.enemy?.tacticalScene?.tokens.ally?.name??a.id;
 const result=r.dead?['погибает','dies']:r.stable?['стабилизирован','stable']:r.revived?['приходит в себя','regains consciousness']:[a.death.success+' / '+a.death.failure,a.death.success+' / '+a.death.failure];
 g.chronicle.push(name+(g.config.locale==='ru-RU'?' · спасбросок от смерти ':' · death save ')+face+' · '+result[g.config.locale==='ru-RU'?0:1]);
}
export function recoverSupport(g:Game,longRest=false){
 for(const a of g.supportAllies??[]){
  if(a.dead)continue;
  if(a.stable&&a.recoveryDueAtMinute!==undefined&&g.minutes>=a.recoveryDueAtMinute){
   a.hp=1;a.stable=false;a.death={success:0,failure:0};a.recoveryDueAtMinute=undefined;
  }
  if(longRest&&a.hp>0)a.hp=a.maxHp;
 }
}
