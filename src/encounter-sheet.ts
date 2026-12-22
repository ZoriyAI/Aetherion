import type { DiceSpec, HeroCombatSheet } from '../engine/encounter_director_v10.ts';
import type { Game } from './game.ts';
import type { ClassId } from './classes.ts';
import type { PilotState } from './progression.ts';

type ActualCombat = { ac:number; atkBonus:number; damageBonus:number; attacksPerAction:number; weaponDice:[number,number] };
const legacyClasses:Record<Game['config']['archetype'],ClassId> = {
 VANGUARD:'barbarian', STRIKER:'fighter', MARKSMAN:'ranger', CASTER:'wizard', SUPPORT:'cleric', SPECIALIST:'rogue',
};
const classNames:Record<ClassId,HeroCombatSheet['cls']> = {
 barbarian:'Barbarian', bard:'Bard', cleric:'Cleric', druid:'Druid', fighter:'Fighter', monk:'Monk',
 paladin:'Paladin', ranger:'Ranger', rogue:'Rogue', sorcerer:'Sorcerer', warlock:'Warlock', wizard:'Wizard',
};
const dice = (count:number,sides:number,flat=0):DiceSpec => ({count,sides,flat});

/** Pure adapter to the author's v10 forecasting contract, not a damage resolver.
 * Base combat values are supplied by the same game path that executes attacks.
 * Class burst templates follow build_hero in the owner-provided v10 simulator;
 * their stat terms and availability come from the current serialized character.
 * The v10 contract has one burst/heal profile and one die kind per profile.
 */
export function combatSheetV10(g:Game, actual:ActualCombat):HeroCombatSheet {
 const pilot=(g as Game & {pilot?:PilotState}).pilot;
 const sheet=pilot?.sheet;
 const id=sheet?.classId??g.config.classId??legacyClasses[g.config.archetype];
 const level=g.hero.level;
 const classLevel=sheet?.classes.find(c=>c.classId===id)?.level??level;
 const stats=sheet?.abilities??g.hero.stats;
 const mod=(ability:string)=>Math.floor((stats[ability as keyof typeof stats]-10)/2);
 const key:Record<ClassId,string>={barbarian:'str',bard:'cha',cleric:'wis',druid:'wis',fighter:'str',monk:'dex',paladin:'str',ranger:'dex',rogue:'dex',sorcerer:'cha',warlock:'cha',wizard:'int'};
 const stat=mod(key[id]);
 const spellStat=mod(id==='paladin'?'cha':id==='ranger'?'wis':key[id]);
 const antiMagic=g.flags.includes('emp_antimagic')||g.flags.includes('antimagic');
 const resource=(name:string)=>sheet?(sheet.resources[name]?.remaining??0):g.hero.resource;
 const standard=(sheet?.slots.standard??(g.config.archetype==='SUPPORT'?g.role.slots:[])).map((remaining,i)=>g.config.archetype==='SUPPORT'?Math.min(remaining,g.role.slots[i]??0):remaining);
 const pact=sheet?.slots.pact;
 const slotsAt=(minimum:number)=>antiMagic?0:standard.reduce((sum,n,i)=>sum+(i+1>=minimum?n:0),0)+(pact&&pact.level>=minimum?pact.remaining:0);
 const slotUses=sheet||g.config.archetype==='SUPPORT'?Math.min(slotsAt(1),g.hero.resource):antiMagic?0:g.hero.resource;
 const spellBursts=Math.min(2+Math.floor(classLevel/2),slotUses);
 const hasTier=(minimum:number)=>sheet||g.config.archetype==='SUPPORT'?slotsAt(minimum)>0:classLevel>=minimum*2-1;
 const [weaponCount,weaponSides]=actual.weaponDice;
 const h:HeroCombatSheet={
  cls:classNames[id], level, maxHp:g.hero.maxHp, tempHp:g.tempHP,
  ac:actual.ac, atkBonus:actual.atkBonus, attacksPerAction:actual.attacksPerAction,
  weaponDice:dice(weaponCount,weaponSides,actual.damageBonus),
  burstDice:dice(0,6), burstUses:0, healDice:dice(2,8,spellStat), healUses:0,
  potions:g.inventory.potion??0, auraTempHpPerTurn:0,
  resistancePhys:g.buffs.resistance>0||g.role.rageRounds>0||Boolean(sheet?.active.rage),
  attunedItems:[],
 };

 switch(id){
  case 'barbarian': {
   const rage=sheet?.mechanics.rageDamage??(classLevel>=16?4:classLevel>=9?3:2);
   const raging=g.role.rageRounds>0||Boolean(sheet?.active.rage);
   h.burstDice=dice(weaponCount*2,weaponSides,actual.damageBonus+rage*(raging?1:2));
   h.burstUses=Math.min(2,Math.max(raging?1:0,resource('rage')),g.hero.resource+(raging?1:0));
   break;
  }
  case 'bard':
   h.burstDice=dice(classLevel>=5&&hasTier(3)?5:3,6,stat);h.burstUses=spellBursts;h.healUses=Math.min(2,slotUses);
   break;
  case 'cleric':
   h.burstDice=dice(classLevel>=5&&hasTier(3)?6:4,6);h.burstUses=spellBursts;h.healUses=Math.min(2,slotUses);
   break;
  case 'druid':
   h.burstDice=dice(classLevel>=5&&hasTier(3)?6:3,6,2);h.burstUses=spellBursts;h.healUses=Math.min(2,slotUses);
   break;
  case 'fighter':
   h.burstDice=dice(weaponCount*actual.attacksPerAction,weaponSides,actual.damageBonus*2);
   h.burstUses=Math.min(1,resource('action-surge'),g.hero.resource);
   h.healDice=dice(1,10,classLevel);h.healUses=Math.min(1+(classLevel>=4?1:0),sheet?resource('second-wind'):g.role.secondWind);
   break;
  case 'monk':
   h.burstDice=dice(3,sheet?.mechanics.martialArtsDie||(classLevel>=5?8:6),stat*2);
   h.burstUses=classLevel>=2?Math.min(2+Math.floor(classLevel/2),resource('focus'),g.hero.resource):0;
   h.healDice=dice(1,10,stat+classLevel);h.healUses=classLevel>=3&&!g.reactionUsed?1:0;
   break;
  case 'paladin': {
   h.burstDice=dice(classLevel>=5&&hasTier(2)?4:3,8,actual.damageBonus*actual.attacksPerAction);
   h.burstUses=classLevel>=2&&!antiMagic?Math.min(2+Math.floor(classLevel/2),slotUses+(sheet?resource('divine-smite-free'):0),g.hero.resource):0;
   const pool=sheet?resource('lay-on-hands'):g.hero.resource>0?classLevel*5:0;
   h.healDice=dice(0,4,pool);h.healUses=pool>0?1:0;
   break;
  }
  case 'ranger': {
   const mark=resource('hunters-mark-free');
   if(!antiMagic&&(mark>0||slotUses>0||g.buffs.mark>0||(g.enemy?.mark??0)>0))h.bonusDice={count:1,sides:6};
   h.burstDice=dice(2,8,actual.damageBonus+4);h.burstUses=antiMagic?0:Math.min(2,mark+slotUses,g.hero.resource);
   h.healUses=classLevel>=2?Math.min(1,slotUses):0;
   break;
  }
  case 'rogue': {
   const sneak=sheet?.mechanics.sneakAttackDice??Math.ceil(classLevel/2);
   h.bonusDice={count:sneak,sides:6};
   h.burstDice=dice(1+sneak,6,actual.damageBonus+4);
   h.burstUses=Math.min(2,g.hero.resource);
   break;
  }
  case 'sorcerer':
  case 'wizard':
   h.burstDice=dice(classLevel>=5&&hasTier(3)?8:classLevel>=3&&hasTier(2)?4:3,6,id==='sorcerer'?2:1);
   h.burstUses=spellBursts;
   break;
  case 'warlock':
   h.burstDice=dice(classLevel>=5&&hasTier(3)?4:2,10,stat*2);h.burstUses=Math.min(2,slotUses);
   break;
 }

 if(!antiMagic&&pilot){
  for(const item of pilot.gear.items){
   if(item.destroyed||item.consumed||(item.requiresAttunement&&!pilot.gear.attunedIds.includes(item.id)))continue;
   const charges=item.charges??0;
   h.attunedItems.push({charges,...(item.spell?{wandDice:dice(item.spell.damageDice,item.spell.dieSides)}:{})});
   const aura=item.aura;
   if(aura?.tempHp?.frequency==='turn'&&level>=5&&['rare','veryRare','legendary'].includes(item.rarity)){
    const amount=aura.tempHp.amount==='proficiency'?(sheet?.proficiencyBonus??2+Math.floor((level-1)/4)):aura.tempHp.amount;
    h.auraTempHpPerTurn=Math.max(h.auraTempHpPerTurn,amount);
   }
   if(aura?.resistances?.includes('physical')||['bludgeoning','piercing','slashing'].every(type=>aura?.resistances?.some(r=>r.toLowerCase()===type)))h.resistancePhys=true;
  }
 }
 return h;
}
