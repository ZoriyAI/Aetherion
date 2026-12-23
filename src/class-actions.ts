import {attackContext} from './campaign-environment.ts';
import {moonbeamChoices,queueMoonbeam,resolveMoonbeam,continueMoonbeamMove,activeMoonbeam,type MoonbeamArea,type MoonbeamBurst,type MoonbeamMove,type MoonbeamResume} from './solo-moonbeam.ts';
import {entangleChoices,queueEntangle,resolveEntangle,activeEntangle,entangleRestrained,type EntangleArea,type EntanglePending} from './solo-entangle.ts';
/** PHB2024 class action adapter. Roles never confer a feature or a spell.
 * Rules: official Basic Rules /character-classes and /spell-descriptions.
 * Spell choices below are an explicit legal pilot loadout, not the class spell list.
 * Unselected subclass features, invocations, forms and spells are never granted.
 */
import {firstFireballPlane,fireballChoices,rollFireball,resolveFireball,type FireballBurst} from './solo-fireball.ts';
import type { Game, RNG } from './game.ts';
import type { Action } from './contract.ts';
import {appendPurposeDie,recordEffectRoll} from './roll-purpose.ts';
import type { PilotState } from './progression.ts';
import { activateClassFeature, beginCharacterTurn, classDefinition, spendCharacterSlot, spendClassResource } from './classes.ts';
import type { ClassCharacter, ClassId, Ability } from './classes.ts';
import {characterEquipment,CHARACTER_WEAPONS,CHARACTER_ARMOR,type WeaponId} from './character-equipment.ts';
import {PARTY_SPELLS,freeSpellHands,spellComponentsInHand,type PartySpell} from './party-spells.ts';
import {activeAllies} from './society.ts';
import {actor,targetCreatureIdentity,type CreatureIdentity} from './encounter-actors.ts';
import { conditionEffects, modifier, resolveAttack, resolveSavingThrow, rollD20, rollDie, rollDice } from '../packages/rules-engine/index.ts';
import type { DamageType,Condition } from '../packages/rules-engine/index.ts';
type SpellAttackSequence={
 index:number;total:number;combatId:number;round:number;
 dice:{count:number;sides:number;modifier:number};radiantDice:number;innateAdvantage:boolean;
 awaitingTarget?:boolean;
 /** Ice Knife's explosion happens after its attack, whether it hits or misses. */
 iceTargets?:{target:'main'|'minion';bonus:number;automaticFailure:boolean}[];
};
export type ClassCombatState={
 moonbeam?:MoonbeamArea;moonbeamPending?:MoonbeamBurst;moonbeamMove?:MoonbeamMove;moonbeamResume?:MoonbeamResume;
 entangle?:EntangleArea;entanglePending?:EntanglePending;
 loadout:Partial<Record<ClassId,string[]>>;
 combatId:number;round:number;normalActions:number;surgeActions:number;
 /** One ordinary free object interaction on the actor's own turn. */
 objectInteractionUsed?:boolean;
 /** Retained owned weapon while equipment.weapon truthfully describes an empty hand. */
 stowedWeapon?:{weapon:WeaponId;hands:1|2};
 stowedOffhand?:'dagger'|'sickle'|'shortsword';
 rageExpiresRound?:number;rageMaxRound?:number;actionSurgeRound?:number;innateExpiresRound?:number;recklessRound?:number;
 produceFlameExpiresMinute?:number;
 /** Preview only. Never persist client-selected victims or a reserved die. */
 fireballAim?:{classId:ClassId;combatId:number;round:number;sideFt:number;heightFt:number;suggestedActionId?:string};
 /** Explicit typed encounter evidence; never infer Construct from a diegetic name. */
 shatterConstructTargets?:('main'|'minion')[];
 huntersMark?:{target:'main'|'minion';targetCombatId?:number;expiresMinute:number;dropped?:boolean};
 ensnaringStrike?:{target:'main'|'minion';combatId:number;expiresMinute:number;dc:number;dice:number};
 hex?:{target:'main'|'minion';targetCombatId:number;ability:Ability;expiresMinute:number;droppedAt?:{combatId:number;round:number}};
 guidingBolt?:{target:'main'|'minion';combatId:number;expiresRound:number};
 steadyAim?:{combatId:number;round:number;unused:boolean};
 sneakAttackUsed?:{combatId:number;turnId:string};
 smiteWindow?:{target:'main'|'minion';critical:boolean;round:number;combatId:number;hitVersion:number;creature:CreatureIdentity};
 pending?:{classId:ClassId;spellId:string;slotLevel:number;target:'main'|'minion';kind:'attack'|'save'|'auto';attackSequence?:SpellAttackSequence;saveAbility?:Ability;half?:boolean;damageType?:DamageType;fireballBurst?:FireballBurst;areaSaves?:{target:'main'|'minion';face:number;bonus:number}[];extraRolls?:{face:number;damage:number;criticalDamage:number}[];trueStrikeRadiant?:{damage:number;criticalDamage:number};shatterBurst?:{pointFeet:number;damage:number;dc:number;targets:{target:'main'|'minion';face:number;bonus:number}[];self?:{face:number;bonus:number;conditions:Condition[]}};iceBurst?:{damage:number;dc:number;targets:{target:'main'|'minion';face:number;bonus:number;automaticFailure:boolean}[];self?:{face:number;bonus:number;conditions:Condition[]}}};
};
export type ClassGame=Game&{pilot?:PilotState;classCombat?:ClassCombatState};
export type ClassPending=NonNullable<Game['pending']>;
export type ClassActionHost={
 /** Resume remaining committed attacks after an immediate Smite decision. */
 continueAttack?:(g:Game,rng:RNG)=>boolean;
 damageEnemy:(g:Game,amount:number,type?:DamageType)=>number;
 heal:(g:Game,amount:number)=>void;
 endTurn:(g:Game,rng:RNG,guard?:boolean)=>void;
 battleWon:(g:Game)=>boolean;
 victory:(g:Game)=>void;
 narrate:(g:Game,ru:string,en:string)=>void;
 /** The actual selected monster's saving throw; no archetype-derived or invented fallback. */
 targetSaveBonus:(g:Game,ability:Ability)=>number;
 /** Preserve typed self-damage, concentration and death through the actual game reducer. */
 damageSelf?:(g:Game,amount:number,rng:RNG,type:'cold'|'thunder'|'fire'|'radiant',deferConcentration?:(dc:number)=>void)=>void;
 resumeAreaMovement?:(g:Game,zone:number,endTurn:boolean,guard:boolean,rng:RNG)=>void;
};
type Spell={id:string;name:[string,string];level:number;cost:'action'|'bonus'|'reaction';kind:'attack'|'save'|'auto'|'heal'|'utility';ability?:Ability;die:number;dice:number;type?:DamageType;half?:boolean;upcastDice?:number;rangeFt:number};
const SPELLS:Record<string,Spell>={
 // This is a prepared reaction. Only the trigger window in solo-shield.ts may cast it.
 'shield':{id:'shield',name:['Щит','Shield'],level:1,cost:'reaction',kind:'utility',die:0,dice:0,rangeFt:0},
 'minor-illusion':{id:'minor-illusion',name:['Малая иллюзия','Minor Illusion'],level:0,cost:'action',kind:'utility',die:0,dice:0,rangeFt:30},
 'vicious-mockery':{id:'vicious-mockery',name:['Злая насмешка','Vicious Mockery'],level:0,cost:'action',kind:'save',ability:'wis',die:6,dice:1,type:'psychic',rangeFt:60},
 'sacred-flame':{id:'sacred-flame',name:['Священное пламя','Sacred Flame'],level:0,cost:'action',kind:'save',ability:'dex',die:8,dice:1,type:'radiant',rangeFt:60},
 'produce-flame':{id:'produce-flame',name:['Производство пламени','Produce Flame'],level:0,cost:'action',kind:'attack',die:8,dice:1,type:'fire',rangeFt:60},
 'fire-bolt':{id:'fire-bolt',name:['Огненный снаряд','Fire Bolt'],level:0,cost:'action',kind:'attack',die:10,dice:1,type:'fire',rangeFt:120},
 'ray-of-frost':{id:'ray-of-frost',name:['Луч холода','Ray of Frost'],level:0,cost:'action',kind:'attack',die:8,dice:1,type:'cold',rangeFt:60},
 'eldritch-blast':{id:'eldritch-blast',name:['Потусторонний разряд','Eldritch Blast'],level:0,cost:'action',kind:'attack',die:10,dice:1,type:'force',rangeFt:120},
 'hex':{id:'hex',name:['Сглаз','Hex'],level:1,cost:'bonus',kind:'utility',die:6,dice:1,type:'necrotic',rangeFt:90},
 'ice-knife':{id:'ice-knife',name:['Ледяной нож','Ice Knife'],level:1,cost:'action',kind:'attack',die:10,dice:1,type:'piercing',rangeFt:60},
 'true-strike':{id:'true-strike',name:['Верный удар','True Strike'],level:0,cost:'action',kind:'attack',die:4,dice:1,type:'piercing',rangeFt:5},
 'shatter':{id:'shatter',name:['Дребезги','Shatter'],level:2,cost:'action',kind:'save',ability:'con',die:8,dice:3,type:'thunder',half:true,upcastDice:1,rangeFt:60},
 'guiding-bolt':{id:'guiding-bolt',name:['Направляющий снаряд','Guiding Bolt'],level:1,cost:'action',kind:'attack',die:6,dice:4,type:'radiant',upcastDice:1,rangeFt:120},
 'healing-word':{id:'healing-word',name:['Лечащее слово','Healing Word'],level:1,cost:'bonus',kind:'heal',die:4,dice:2,upcastDice:2,rangeFt:60},
 'cure-wounds':{id:'cure-wounds',name:['Лечение ран','Cure Wounds'],level:1,cost:'action',kind:'heal',die:8,dice:2,upcastDice:2,rangeFt:5},
 'magic-missile':{id:'magic-missile',name:['Волшебная стрела','Magic Missile'],level:1,cost:'action',kind:'auto',die:4,dice:3,type:'force',upcastDice:1,rangeFt:120},
 'fireball':{id:'fireball',name:['Огненный шар','Fireball'],level:3,cost:'action',kind:'save',ability:'dex',die:6,dice:8,type:'fire',half:true,upcastDice:1,rangeFt:150},
};
/** Only additional spells already resolved by this solo adapter. Shared spells
 * reuse PARTY_SPELLS. PHB2024 /spell-descriptions supplies these components. */
const SOLO_SPELL_COMPONENTS:Record<string,PartySpell['components']>={
 'minor-illusion':['S','M'],'produce-flame':['V','S'],hex:['V','S','M'],
 'moonbeam':['V','S','M'],'entangle':['V','S'],'ice-knife':['S','M'],'true-strike':['S','M'],'hunters-mark':['V'],'ensnaring-strike':['V'],
};
export function classSpellComponentsAvailable(game:Game,classId:ClassId,spellId:string):boolean{
 if(!isClassCombat(game))return false;
 const components=PARTY_SPELLS[spellId]?.components??SOLO_SPELL_COMPONENTS[spellId];if(!components)return false;
 const s=sheet(game),e=characterEquipment(s);
 if(!conditionEffects([...game.hero.conditions,...s.conditions] as Condition[],Math.max(game.hero.exhaustion,s.exhaustion)).canAct)return false;
 if(e.armor&&!s.armorProficiencies.includes(CHARACTER_ARMOR[e.armor].training)||e.shield&&!s.armorProficiencies.includes('shield'))return false;
 if(components.includes('V')&&game.flags.includes('silence'))return false;
 // The supported proficient dagger is itself True Strike's priced Material;
 // the same hand can perform S. A focus never substitutes for this weapon.
 if(spellId==='true-strike')return e.weapon==='dagger'&&freeSpellHands(game)>=0;
 return spellComponentsInHand(game,{id:spellId,components},['fighter','rogue'].includes(classId)?'wizard':classId);
}
/** Declared choices are visible and serializable, rather than inferred from a role. */
export const PILOT_CLASS_SPELL_CHOICES:Partial<Record<ClassId,string[]>>={
 bard:['vicious-mockery','healing-word','true-strike','shatter'],cleric:['sacred-flame','guiding-bolt','healing-word','cure-wounds'],druid:['produce-flame','healing-word','cure-wounds','ice-knife','entangle','moonbeam'],paladin:['cure-wounds'],ranger:['cure-wounds','ensnaring-strike'],sorcerer:['fire-bolt','ray-of-frost','magic-missile','shield','fireball'],warlock:['eldritch-blast','hex'],wizard:['fire-bolt','ray-of-frost','minor-illusion','magic-missile','shield','fireball'],
};
const sheet=(g:ClassGame):ClassCharacter=>{if(!g.pilot)throw new RangeError('Class combat requires the persisted character sheet');return g.pilot.sheet;};
const level=(g:ClassGame,id:ClassId)=>sheet(g).classes.find(c=>c.classId===id)?.level??0;
const ru=(g:Game)=>g.config.locale==='ru-RU';
const name=(g:Game,pair:[string,string])=>pair[ru(g)?0:1];
const target=(g:Game)=>g.combatTarget==='minion'&&g.enemy?.minion?g.enemy.minion:g.enemy!;
/** Only the first admitted attack roll consumes the selected actor's distraction. */
function consumeDistraction(g:Game):boolean{const actor=(target(g) as ReturnType<typeof target>&{actor?:{distracted?:boolean}}).actor;if(!actor?.distracted)return false;actor.distracted=false;return true;}
function firstAttackFaces(g:Game,rng:RNG,advantage=false){const nextRoll=consumeClassAttackAdvantage(g),distraction=consumeDistraction(g);const enabled=nextRoll||distraction||advantage||classEnsnaringRestrained(g,g.combatTarget);const rawFaces=[rollDie(rng,20),...(enabled?[rollDie(rng,20)]:[])];return {face:Math.max(...rawFaces),rawFaces,advantage:enabled?1:0};}
const cantripScale=(n:number)=>n>=17?4:n>=11?3:n>=5?2:1;
const magicBlocked=(g:ClassGame)=>sheet(g).active.rage||g.flags.includes('antimagic')||g.flags.includes('emp_antimagic');
/** Divine Smite has only V: no free hand/focus is required, but Silence stops
 * even the slotless class use. L1 must explicitly prepare it; L2 always does. */
function smitePreparedAndVerbal(g:ClassGame):boolean{
 const paladin=level(g,'paladin');return !magicBlocked(g)&&!g.flags.includes('silence')&&(paladin>=2||paladin===1&&Boolean(g.classCombat?.loadout.paladin?.includes('divine-smite')));
}
const remaining=(g:ClassGame,id:string)=>sheet(g).resources[id]?.remaining??0;
export function isClassCombat(g:Game):g is ClassGame{return Boolean(g.config.worldRoster&&g.config.classId&&(g as ClassGame).pilot);}
export function ensureClassCombat(g:ClassGame):ClassCombatState{
 const s=sheet(g),combatId=g.pilot!.combatSerial,round=g.enemy?.round??0;
 const state=g.classCombat??={loadout:{},combatId,round,normalActions:1,surgeActions:0};
 for(const c of s.classes)state.loadout[c.classId]??=[...(PILOT_CLASS_SPELL_CHOICES[c.classId]??[])];
 if(state.combatId!==combatId||state.round!==round){state.combatId=combatId;state.round=round;state.normalActions=1;state.surgeActions=0;state.objectInteractionUsed=false;state.fireballAim=undefined;state.smiteWindow=undefined;g.pilot!.sheet=beginCharacterTurn(s);}
 if(state.rageExpiresRound!==undefined&&round>=state.rageExpiresRound){g.pilot!.sheet.active.rage=false;state.rageExpiresRound=undefined;}
 if(state.innateExpiresRound!==undefined&&round>=state.innateExpiresRound){g.pilot!.sheet.active.innateSorcery=false;state.innateExpiresRound=undefined;}
 if(state.steadyAim&&(state.steadyAim.combatId!==combatId||state.steadyAim.round!==round))state.steadyAim=undefined;
 if(state.guidingBolt&&(state.guidingBolt.combatId!==combatId||round>state.guidingBolt.expiresRound))state.guidingBolt=undefined;
 if(state.hex&&state.hex.expiresMinute<=g.minutes)state.hex=undefined;
 if(state.huntersMark&&state.huntersMark.expiresMinute<=g.minutes)state.huntersMark=undefined;
 if(state.ensnaringStrike&&(state.ensnaringStrike.expiresMinute<=g.minutes||state.ensnaringStrike.combatId!==combatId))state.ensnaringStrike=undefined;
 return state;
}
/** Copy only the mutable class state for read-only action queries, never the world or chronicle. */
function classReadModel(game:ClassGame):ClassGame{return {...game,pilot:{...game.pilot!,sheet:structuredClone(game.pilot!.sheet)},classCombat:game.classCombat?structuredClone(game.classCombat):undefined};}
export function classMainActionAvailable(g:Game,magic=false):boolean{if(!isClassCombat(g))return true;const state=ensureClassCombat(classReadModel(g));return state.normalActions>0||!magic&&state.surgeActions>0;}
function slotPayment(g:ClassGame,classId:ClassId,minLevel:number):{level:number;pool:'standard'|'pact'}|undefined{
 if(sheet(g).slotUsedThisTurn)return;
 if(classId==='warlock'&&sheet(g).slots.pact.remaining&&sheet(g).slots.pact.level>=minLevel)return {level:sheet(g).slots.pact.level,pool:'pact'};
 const index=sheet(g).slots.standard.findIndex((n,i)=>i>=minLevel-1&&n>0);if(index>=0)return {level:index+1,pool:'standard'};
 // Multiclass Spellcasting can also expend Pact Magic slots.
 if(sheet(g).slots.pact.remaining&&sheet(g).slots.pact.level>=minLevel)return {level:sheet(g).slots.pact.level,pool:'pact'};
}
function spendAction(g:ClassGame,magic=false){const s=ensureClassCombat(g);if(!magic&&s.surgeActions>0)s.surgeActions--;else if(s.normalActions>0)s.normalActions--;else throw new RangeError('No matching class action remains');}
function endIfDone(g:ClassGame,rng:RNG,host:ClassActionHost){
 if(host.battleWon(g)){host.victory(g);return;}
 // An expended Action does not end a 2024 turn: movement and a granted Bonus
 // Action can still follow. The player explicitly ends a strict turn.
 if(g.config.strictDnd2024)return;
 const s=ensureClassCombat(g);if(s.normalActions===0&&s.surgeActions===0&&!s.smiteWindow)host.endTurn(g,rng);
}
/** Call after a normal weapon/core action; a spent Action Surge permits only non-Magic. */
export function finishClassMainAction(g:Game,rng:RNG,host:ClassActionHost,magic=false):boolean{
 if(!isClassCombat(g))return false;spendAction(g,magic);endIfDone(g,rng,host);return true;
}
export function classCombatActions(game:Game):Action[]{
 if(!isClassCombat(game)||!game.enemy||game.pending||game.shieldWindow||game.deflectWindow||game.phase==='death'||game.hero.hp<=0)return [];
 const g=classReadModel(game),state=ensureClassCombat(g),s=sheet(g);
 if(state.fireballAim)return fireballChoices(g);
 if(state.pending?.attackSequence?.awaitingTarget){
  const spell=SPELLS[state.pending.spellId],sequence=state.pending.attackSequence;
  if(sequence.combatId!==state.combatId||sequence.round!==g.enemy!.round)return [];
  const choices:Action[]=[];
  for(const id of ['main','minion'] as const){
   const creature=id==='main'?g.enemy!:g.enemy!.minion;
   if(!creature||creature.hp<=0||[5,20,50][g.enemy!.zone]>spell.rangeFt)continue;
   choices.push({id:`class:spell-ray:${id}`,label:name(g,[`Следующий луч: ${creature.name.ru}`,`Next beam: ${creature.name.en}`]),kind:'skill'});
  }
  choices.push({id:'class:spell-ray:decline',label:name(g,['Завершить оставшиеся лучи','End remaining beams']),kind:'primary'});
  return choices;
 }
 if(!conditionEffects(s.conditions,s.exhaustion).canAct)return [];
 const a:Action[]=[...entangleChoices(g),...moonbeamChoices(g)];
 const add=(id:string,pair:[string,string],cost:string,detail:string,spellId?:string)=>a.push({...(spellId?{spellId}:{}),id:`class:${id}`,label:name(g,pair),detail:`${cost} · ${detail}`,kind:'skill'});
 if(g.config.strictDnd2024||state.normalActions===0&&state.surgeActions===0)add('end-turn',['Завершить ход','End turn'],'','');
 if(state.smiteWindow&&state.smiteWindow.round===g.enemy!.round){
  if(!a.some(v=>v.id==='class:end-turn'))add('end-turn',['Продолжить после попадания','Continue after hit'],'','');
  if(validClassSmiteWindow(g)&&!g.bonusUsed&&smitePreparedAndVerbal(g)&&(remaining(g,'divine-smite-free')||slotPayment(g,'paladin',1)))add('paladin:divine-smite',['Божественная кара','Divine Smite'],'Bonus','Immediately after a hit; 2d8 Radiant; +1d8 vs Fiend/Undead');
  if(validClassSmiteWindow(g)&&ensnaringAvailable(g)){add('ranger:ensnaring-strike',['Опутывающий удар','Ensnaring Strike'],'Bonus','Immediately after a weapon hit; STR save; Concentration','ensnaring-strike');if(!s.slotUsedThisTurn)s.slots.standard.forEach((count,index)=>{if(count&&index>0)add(`ranger:ensnaring-strike:${index+1}`,[`Опутывающий удар · ячейка ${index+1}`,`Ensnaring Strike · slot ${index+1}`],'Bonus',`${index+1}d6 Piercing each target turn`,'ensnaring-strike');});}
  return a;
 }
 // A material focus is a held possession, not a mandatory hand occupancy.
 // PHB2024 Interacting with Things: one free interaction; further ones use Utilize.
 const equipment=characterEquipment(s),focus=equipment.material;
 const sharedStaff=focus?.form==='quarterstaff'&&equipment.weapon==='quarterstaff';
 if(focus&&!sharedStaff&&(!state.objectInteractionUsed||classMainActionAvailable(g))){
  const cost=state.objectInteractionUsed?name(g,['Действие: использование','Utilize Action']):name(g,['Взаимодействие с предметом','Object interaction']);
  if(focus.access==='held')add('equipment:stow-focus',['Убрать фокус · освободить руку','Stow focus · free a hand'],cost,name(g,['Фокус остаётся у вас; действие, бонус и реакция сохраняются при первом взаимодействии.','Keep the focus; the first interaction preserves Action, Bonus Action and Reaction.']));
  else if((equipment.weapon?equipment.hands:0)+Number(equipment.shield)+Number(Boolean(equipment.offhand))+Number(Boolean(equipment.heldItem))<2)add('equipment:draw-focus',['Достать фокус','Draw focus'],cost,name(g,['Занять свободную руку своим фокусом.','Hold your focus in a free hand.']));
 }
 if(!state.objectInteractionUsed||classMainActionAvailable(g)){
  const cost=state.objectInteractionUsed?name(g,['Действие: использование','Utilize Action']):name(g,['Взаимодействие с предметом','Object interaction']);
  const detail=name(g,['Оружие сохраняется; первое взаимодействие не тратит действие, бонус или реакцию.','Keep the weapon; the first interaction spends no Action, Bonus Action or Reaction.']);
  if(equipment.heldItem)add('equipment:stow-held-item',['Убрать предмет · освободить руку','Stow held item · free a hand'],cost,name(g,['Предмет остаётся в рюкзаке.','Keep the item in your pack.']));
  if(equipment.weapon)add('equipment:stow-weapon',['Убрать оружие · освободить руку','Stow weapon · free a hand'],cost,detail);
  const stored=state.stowedWeapon;
  if(!equipment.weapon&&stored&&equipment.heldItem?.hand!=='right'){
   const shared=stored.weapon==='quarterstaff'&&focus?.form==='quarterstaff'&&focus.access==='held';
   const occupied=Number(equipment.shield)+Number(Boolean(equipment.offhand))+Number(focus?.access==='held'&&!shared)+Number(Boolean(equipment.heldItem));
   if(occupied+stored.hands<=2)add('equipment:draw-weapon',['Достать своё оружие','Draw your weapon'],cost,detail);
  }
  if(equipment.offhand)add('equipment:stow-offhand',['Убрать второе оружие','Stow offhand weapon'],cost,detail);
  else if(state.stowedOffhand&&equipment.weapon&&CHARACTER_WEAPONS[equipment.weapon].light&&equipment.hands===1&&!equipment.shield&&freeSpellHands(g)>0)add('equipment:draw-offhand',['Достать второе оружие','Draw offhand weapon'],cost,detail);
 }
 if(!g.bonusUsed){
  if(level(g,'barbarian')&&!s.active.rage&&remaining(g,'rage'))add('barbarian:rage',['Ярость','Rage'],'Bonus','Resistance B/P/S; STR weapon damage');
  if(level(g,'fighter')&&remaining(g,'second-wind')&&g.hero.hp<g.hero.maxHp)add('fighter:second-wind',['Второе дыхание','Second Wind'],'Bonus',`1d10 + ${level(g,'fighter')} HP`);
  if(level(g,'paladin')&&remaining(g,'lay-on-hands')&&g.hero.hp<g.hero.maxHp)add('paladin:lay-on-hands',['Наложение рук','Lay on Hands'],'Bonus',`${Math.min(remaining(g,'lay-on-hands'),g.hero.maxHp-g.hero.hp)} HP`);
  if(level(g,'ranger')&&(remaining(g,'hunters-mark-free')||slotPayment(g,'ranger',1))&&!magicBlocked(g)&&visibleClassTarget(g)&&classSpellComponentsAvailable(g,'ranger','hunters-mark'))add('ranger:hunters-mark',['Метка охотника','Hunter’s Mark'],'Bonus','Concentration; +1d6 Force on each attack-roll hit','hunters-mark');
  if(level(g,'ranger')&&!magicBlocked(g)&&visibleClassTarget(g)&&classSpellComponentsAvailable(g,'ranger','hunters-mark')&&!s.slotUsedThisTurn)s.slots.standard.forEach((count,index)=>{if(count)add(`ranger:hunters-mark:${index+1}`,[`Метка охотника · ячейка ${index+1}`,`Hunter’s Mark · slot ${index+1}`],'Bonus','Cast using this slot; preserve Favored Enemy uses','hunters-mark');});
  if(activeHuntersMark(g)?.dropped&&visibleClassTarget(g)&&!magicBlocked(g))add('ranger:hunters-mark-transfer',['Перенести метку охотника','Transfer Hunter’s Mark'],'Bonus','No new spell slot or free use');
  if(level(g,'druid')&&!magicBlocked(g)&&classSpellComponentsAvailable(g,'druid','produce-flame')&&(!state.produceFlameExpiresMinute||state.produceFlameExpiresMinute<=g.minutes))add('druid:produce-flame',['Создать пламя','Conjure Flame'],'Bonus','Produce Flame; duration 10 minutes');
  if(level(g,'sorcerer')&&remaining(g,'innate-sorcery')&&!s.active.innateSorcery)add('sorcerer:innate-sorcery',['Врождённое чародейство','Innate Sorcery'],'Bonus','1 minute; sorcerer spell attacks advantage; +1 DC');
  if(level(g,'monk')&&g.enemy!.zone===0){if(canUseMartialArts(g))add('monk:unarmed',['Безоружный удар','Unarmed Strike'],'Bonus',`1d${s.mechanics.martialArtsDie} + STR/DEX`);if(level(g,'monk')>=2&&remaining(g,'focus'))add('monk:flurry-of-blows',['Шквал ударов','Flurry of Blows'],'Bonus',canUseMartialArts(g)?'1 Focus; two Martial Arts Unarmed Strikes':'1 Focus; two ordinary STR Unarmed Strikes (no Martial Arts die)');}
  if(level(g,'monk')>=2){add('monk:step-of-the-wind',['Поступь ветра','Step of the Wind'],'Bonus','Dash');if(remaining(g,'focus'))add('monk:patient-defense',['Терпеливая оборона','Patient Defense'],'Bonus','1 Focus; Disengage and Dodge');}
 if(level(g,'rogue')>=3&&!g.movementUsed&&!classMovementLocked(g))add('rogue:steady-aim',['Точный прицел','Steady Aim'],'Bonus','Advantage on your next attack this turn; Speed 0 until turn end');
 if(level(g,'warlock')&&!magicBlocked(g)&&classKnowsSpell(g,'warlock','hex')&&visibleClassTarget(g)){
  if(slotPayment(g,'warlock',1)&&classSpellComponentsAvailable(g,'warlock','hex'))for(const ability of ['str','dex','con','int','wis','cha'] as Ability[])add(`warlock:hex:${ability}`,['Сглаз: проверки '+ability.toUpperCase(),'Hex: '+ability.toUpperCase()+' checks'],'Bonus','Slot ≥ 1; Concentration; +1d6 Necrotic per attack hit');
  const curse=activeHex(g),drop=curse?.droppedAt;
  if(curse&&drop&&(drop.combatId!==state.combatId||g.enemy!.round>drop.round))add('warlock:hex-transfer',['Перенести Сглаз','Transfer Hex'],'Bonus','A later turn after the cursed target dropped to 0 HP; no new slot');
 }
 if(level(g,'rogue')>=2&&!classMovementLocked(g))for(const [id,pair] of [['dash',['Хитрое действие: рывок','Cunning Action: Dash']],['disengage',['Хитрое действие: отход','Cunning Action: Disengage']],['hide',['Хитрое действие: засада','Cunning Action: Hide']]] as const)if(id!=='hide'||g.node==='spire'&&g.enemy!.zone!==0)add(`rogue:${id}`,[...pair],'Bonus','Cunning Action');
  if(validClassSmiteWindow(g)&&smitePreparedAndVerbal(g)&&(remaining(g,'divine-smite-free')||slotPayment(g,'paladin',1)))add('paladin:divine-smite',['Божественная кара','Divine Smite'],'Bonus','Immediately after a melee weapon or Unarmed Strike hit; 2d8 Radiant; +1d8 vs Fiend/Undead');
 }
 if(level(g,'fighter')>=2&&remaining(g,'action-surge')&&state.actionSurgeRound!==g.enemy!.round)add('fighter:action-surge',['Всплеск действий','Action Surge'],'Free','One extra action; cannot take Magic');
 if(level(g,'barbarian')>=2&&classMainActionAvailable(g)&&state.recklessRound!==g.enemy!.round)add('barbarian:reckless-attack',['Безрассудная атака','Reckless Attack'],'Free','STR attack advantage; attacks against you advantage until next turn');
 if(activeHex(g)||activeHuntersMark(g)||state.ensnaringStrike||activeEntangle(g)||activeMoonbeam(g))add('concentration:drop',['Прекратить концентрацию','Drop Concentration'],'Free','End your active concentration without spending an action');
 if(level(g,'cleric')>=2&&remaining(g,'cleric-channel-divinity')&&classMainActionAvailable(g,true)&&g.enemy!.zone<=1&&visibleClassTarget(g)&&!g.flags.includes('antimagic')&&!g.flags.includes('emp_antimagic')){
  add('cleric:divine-spark:radiant',['Божественная искра: сияние','Divine Spark: radiant'],'Magic','Channel Divinity; CON save for half; d8 + WIS');
  add('cleric:divine-spark:necrotic',['Божественная искра: некротическая','Divine Spark: necrotic'],'Magic','Channel Divinity; CON save for half; d8 + WIS');
 }
 if(!magicBlocked(g))for(const c of s.classes)for(const id of state.loadout[c.classId]??[]){const spell=SPELLS[id];if(!spell||spell.kind==='utility')continue;
  // Hurling an existing Produce Flame is a later Magic action, not a recast.
  if(id!=='produce-flame'&&!classSpellComponentsAvailable(g,c.classId,id))continue;
  // Ice Knife and Shatter still use their original adjacency-based target contracts.
  if(id==='ice-knife'&&(g.combatTarget!=='main'||!visibleClassTarget(g)))continue;
  if(id==='shatter'&&(g.combatTarget!=='main'||![0,1,2].includes(g.enemy!.zone)||g.enemy!.minion&&g.enemy!.minion.adjacentToMain!==true||activeAllies(g).activeCombatAllyIds.length))continue;
  // This adapter currently supports the actual proficient starting dagger, not an invented ranged weapon.
  if(id==='true-strike'&&(characterEquipment(s).weapon!=='dagger'||g.enemy!.zone!==0))continue;
  if(id==='fireball'){
   if(firstFireballPlane(g,c.classId))a.push({id:'class:spell:'+c.classId+':fireball',label:name(g,spell.name),kind:'skill',
    detail:name(g,['Выберите центр сферы и ячейку. Урон огнём затронет всех в радиусе 20 фт.','Choose a center and slot. Fire affects everyone within 20 ft.'])});
   continue;
  }
  if(id==='produce-flame'&&(!state.produceFlameExpiresMinute||state.produceFlameExpiresMinute<=g.minutes))continue;
  const casting=s.spellcasting.find(v=>v.classId===c.classId);if(!casting||spell.level>casting.maxSpellLevel&&spell.level>0)continue;
  if(spell.cost==='action'?!classMainActionAvailable(g,true):g.bonusUsed)continue;
  if(spell.kind==='heal'&&g.hero.hp>=g.hero.maxHp)continue;
  if(spell.level&&!slotPayment(g,c.classId,spell.level))continue;
  if(id==='true-strike'){
   add(`spell:${c.classId}:${id}`,spell.name,'Magic',`Dagger · 5 ft · ${casting.ability.toUpperCase()} attack and damage; Piercing + Radiant upgrade`);
   add(`spell:${c.classId}:${id}:radiant`,[spell.name[0]+' · сияние',spell.name[1]+' · Radiant'],'Magic',`Dagger · 5 ft · ${casting.ability.toUpperCase()} attack and damage; Radiant`);continue;
  }
  add(`spell:${c.classId}:${id}`,spell.name,spell.cost==='bonus'?'Bonus':'Magic',id==='shatter'?`Point: ${name(g,[g.enemy!.name.ru,g.enemy!.name.en])} · ${[5,20,50][g.enemy!.zone]} ft; 10 ft sphere; CON half; 3d8 Thunder${g.enemy!.minion?'; adjacent minion included':''}${g.enemy!.zone===0?'; YOU are in the sphere':''}`:id==='ice-knife'?`Slot ≥ 1; 1d10 Piercing; hit or miss, 5 ft burst 2d6 Cold, DEX save negates${g.enemy!.minion?.adjacentToMain?'; adjacent minion included':''}${g.enemy!.zone===0?'; YOU are in the burst':''}`:spell.level?`Slot ≥ ${spell.level}; ${casting.ability.toUpperCase()}`:`Cantrip; ${casting.ability.toUpperCase()}`);
 }
 return a;
}
/** Return false for another subsystem's action; reject a forged class action before mutation. */
export function queueClassCombatAction(game:Game,id:string,rng:RNG,host:ClassActionHost):boolean{
 if(!id.startsWith('class:'))return false;
 const admitted=classCombatActions(game).find(a=>a.id===id);
 if(!isClassCombat(game)||!admitted)throw new RangeError(`Class action unavailable: ${id}`);
 if((id.endsWith(':ice-knife')||id.endsWith(':shatter'))&&game.enemy!.zone===0&&!host.damageSelf)throw new RangeError('Spell self-risk requires the typed self-damage reducer');
 const g=game,state=ensureClassCombat(g),s=sheet(g);const [,owner,feature,spellId,damageChoice]=id.split(':');
 if(owner==='moonbeam'){queueMoonbeam(g,id,rng,host);return true;}
 if(owner==='entangle'){queueEntangle(g,id,rng);return true;}
 if(owner==='spell-ray'){
  const effect=state.pending,sequence=effect?.attackSequence;
  if(!effect||!sequence?.awaitingTarget||sequence.combatId!==state.combatId||sequence.round!==g.enemy!.round)throw new RangeError('No current spell ray target decision');
  if(feature==='decline'){state.pending=undefined;endIfDone(g,rng,host);return true;}
  g.combatTarget=feature as 'main'|'minion';effect.target=g.combatTarget;
  sequence.awaitingTarget=false;queueSpellRay(g,effect,rng);return true;
 }
 if(owner==='spell'&&spellId==='fireball'){
  state.fireballAim={classId:feature as ClassId,combatId:state.combatId,round:state.round,...firstFireballPlane(g,feature as ClassId)!};
  g.gm=name(g,['Где вспыхнет огонь? За спинами врагов, в гуще отряда или в другом месте?',
   'Where does the fire erupt? Behind the enemies, in their midst, or somewhere else?']);
  return true;
 }
 if(owner==='aim'){
  if(feature==='cancel'){state.fireballAim=undefined;g.gm=name(g,['Отменено. Действие и ячейка остались у вас. Что делаете?','Cancelled. You still have your action and slot. What do you do?']);return true;}
  if(feature==='offset'){
   state.fireballAim!.sideFt=Number(spellId);
   state.fireballAim!.heightFt=Number(damageChoice);
   state.fireballAim!.suggestedActionId=undefined;
   return true;
  }
  const aim=admitted.aim!,classId=state.fireballAim!.classId;
  const burst=rollFireball(g,aim,rng,host),first=burst.saves.find(save=>!save.automaticFailure);
  g.pilot!.sheet=spendCharacterSlot(s,aim.slotLevel,aim.pool);
  spendAction(g,true);
  state.fireballAim=undefined;
  g.lastRoll=undefined;
  if(!first){
   // An unattended object (or only automatic failures) has no d20 to reveal.
   finishFireball(g,burst,rng,host);
   return true;
  }
  state.pending={classId,spellId:'fireball',slotLevel:aim.slotLevel,target:g.combatTarget,kind:'save',saveAbility:'dex',half:true,damageType:'fire',fireballBurst:burst};
  const victim=first.target==='minion'?g.enemy!.minion!:g.enemy!;
  const targetName=first.target==='self'?g.config.heroName:first.target==='ally'?aim.ally!.name:name(g,[victim.name.ru,victim.name.en]);
  g.gm=name(g,['Вспышка! '+targetName+' делает спасбросок Ловкости.','A flash of fire! '+targetName+' makes a Dexterity saving throw.']);
  g.pending={kind:'class:fireball',label:targetName+' · '+name(g,['Ловкость','Dexterity']),dc:burst.dc,bonus:first.bonus,face:first.face,rawFaces:[first.face],damage:burst.dice.reduce((sum,d)=>sum+d,0),criticalDamage:0,advantage:0};
  g.lastRoll=undefined;
  return true;
 }
 const declinedSmite=owner==='end-turn'&&Boolean(state.smiteWindow);
 state.smiteWindow=(owner==='paladin'&&feature==='divine-smite'||owner==='ranger'&&feature==='ensnaring-strike')?state.smiteWindow:undefined;
 if(owner==='end-turn'){if(declinedSmite&&host.continueAttack?.(g,rng))return true;host.endTurn(g,rng);return true;}
 if(owner==='equipment'){
  const equipment=characterEquipment(s),material=equipment.material;
  const paidAction=Boolean(state.objectInteractionUsed);
  if(feature==='stow-held-item'){equipment.heldItem=null;}
  else if(feature==='stow-weapon'){
   if(equipment.offhand){
    // The remaining weapon is the only wielded weapon, not a phantom second hand.
    const primary=equipment.weapon;
    if(primary!=='dagger'&&primary!=='sickle'&&primary!=='shortsword')throw new RangeError('Invalid Light pair');
    state.stowedOffhand=primary;equipment.weapon=equipment.offhand;equipment.offhand=null;
   }else{
    state.stowedWeapon={weapon:equipment.weapon!,hands:equipment.hands};equipment.weapon=null;equipment.hands=1;
    if(material?.form==='quarterstaff'&&state.stowedWeapon.weapon==='quarterstaff')material.access='carried';
   }
  }else if(feature==='draw-weapon'){
   const retained=state.stowedWeapon!;equipment.weapon=retained.weapon;equipment.hands=retained.hands;state.stowedWeapon=undefined;
   if(material?.form==='quarterstaff'&&equipment.weapon==='quarterstaff')material.access='held';
  }else if(feature==='stow-offhand'){state.stowedOffhand=equipment.offhand!;equipment.offhand=null;}
  else if(feature==='draw-offhand'){equipment.offhand=state.stowedOffhand!;state.stowedOffhand=undefined;}
  else {if(!material)throw new RangeError('The selected focus is not owned');material.access=feature==='stow-focus'?'carried':'held';}
  g.pilot!.sheet.equipment=equipment;state.objectInteractionUsed=true;
  const stowing=feature.startsWith('stow-');host.narrate(g,stowing?'Предмет убран, рука освобождена. Он остаётся у вас.':'Вы берёте свой предмет в свободную руку.',stowing?'Item stowed, freeing a hand. You still own it.':'You draw your own item into a free hand.');
  if(paidAction){spendAction(g);endIfDone(g,rng,host);}
  return true;
 }
 if(owner==='concentration'&&feature==='drop'){loseClassConcentration(g);return true;}
 if(owner==='rogue'&&feature==='steady-aim'){state.steadyAim={combatId:state.combatId,round:g.enemy!.round,unused:true};g.bonusUsed=true;return true;}
 if(owner==='warlock'&&feature==='hex'){
  const payment=slotPayment(g,'warlock',1)!;g.pilot!.sheet=spendCharacterSlot(s,payment.level,payment.pool);
  loseClassConcentration(g);g.role.concentration=null;g.role.concentrationRounds=0;g.buffs.summon=0;
  const duration=payment.level>=5?1440:payment.level>=3?480:payment.level===2?240:60;
  state.hex={target:g.combatTarget,targetCombatId:state.combatId,ability:spellId as Ability,expiresMinute:g.minutes+duration};g.bonusUsed=true;return true;
 }
 if(owner==='warlock'&&feature==='hex-transfer'){const curse=state.hex!;curse.target=g.combatTarget;curse.targetCombatId=state.combatId;curse.droppedAt=undefined;g.bonusUsed=true;return true;}
 if(owner==='fighter'&&feature==='action-surge'){g.pilot!.sheet=spendClassResource(s,'action-surge');state.surgeActions++;state.actionSurgeRound=g.enemy!.round;return true;}
 if(owner==='barbarian'&&feature==='reckless-attack'){state.recklessRound=g.enemy!.round;return true;}
 if(owner==='barbarian'&&feature==='rage'){loseClassConcentration(g);g.role.concentration=null;g.role.concentrationRounds=0;g.buffs.summon=0;g.pilot!.sheet=activateClassFeature(s,'rage');state.rageExpiresRound=g.enemy!.round+2;state.rageMaxRound=g.enemy!.round+100;g.role.rageRounds=2;g.bonusUsed=true;return true;}
 if(owner==='druid'&&feature==='produce-flame'){state.produceFlameExpiresMinute=g.minutes+10;g.bonusUsed=true;return true;}
 if(owner==='sorcerer'&&feature==='innate-sorcery'){g.pilot!.sheet=activateClassFeature(s,'innate-sorcery');state.innateExpiresRound=g.enemy!.round+10;g.bonusUsed=true;return true;}
 if(owner==='fighter'&&feature==='second-wind'){g.pilot!.sheet=spendClassResource(s,'second-wind');host.heal(g,recordEffectRoll(g,'healing',name(g,['Второе дыхание','Second Wind']),rng,r=>rollDie(r,10)+level(g,'fighter')));g.bonusUsed=true;return true;}
 if(owner==='paladin'&&feature==='lay-on-hands'){const amount=Math.min(remaining(g,'lay-on-hands'),g.hero.maxHp-g.hero.hp);g.pilot!.sheet=spendClassResource(s,'lay-on-hands',amount);host.heal(g,amount);g.bonusUsed=true;return true;}
 if(owner==='ranger'&&feature==='hunters-mark-transfer'){const mark=activeHuntersMark(g)!;mark.target=g.combatTarget;mark.targetCombatId=g.pilot!.combatSerial;mark.dropped=false;g.bonusUsed=true;return true;}
 if(owner==='ranger'&&feature==='hunters-mark'){let slot=1;if(!spellId&&remaining(g,'hunters-mark-free'))g.pilot!.sheet=spendClassResource(s,'hunters-mark-free');else {const pay=spellId?{level:Number(spellId),pool:'standard' as const}:slotPayment(g,'ranger',1)!;slot=pay.level;g.pilot!.sheet=spendCharacterSlot(s,pay.level,pay.pool);}loseClassConcentration(g);state.huntersMark={target:g.combatTarget,targetCombatId:g.pilot!.combatSerial,expiresMinute:g.minutes+(slot>=5?1440:slot>=3?480:60)};g.bonusUsed=true;g.role.concentration=null;g.buffs.summon=0;return true;}
 if(owner==='ranger'&&feature==='ensnaring-strike'){
  const pay=spellId?{level:Number(spellId),pool:'standard' as const}:slotPayment(g,'ranger',1)!,bonus=host.targetSaveBonus(g,'str');
  if(!Number.isSafeInteger(bonus))throw new RangeError('Ensnaring Strike requires the actual target STR save');
  g.pilot!.sheet=spendCharacterSlot(s,pay.level,pay.pool);loseClassConcentration(g);g.role.concentration=null;g.buffs.summon=0;g.bonusUsed=true;state.smiteWindow=undefined;
  state.ensnaringStrike={target:g.combatTarget,combatId:g.pilot!.combatSerial,expiresMinute:g.minutes+1,dc:s.spellcasting.find(c=>c.classId==='ranger')!.saveDC,dice:pay.level};
  const large=['Large','Huge','Gargantuan'].includes(actor(g).size),rawFaces=[rollDie(rng,20),...(large?[rollDie(rng,20)]:[])];
  g.pending={roller:'other',kind:'class:ensnaring-strike',label:name(g,['Опутывающий удар · Сила','Ensnaring Strike · Strength']),dc:state.ensnaringStrike.dc,bonus,face:Math.max(...rawFaces),rawFaces,damage:0,criticalDamage:0,advantage:large?1:0};return true;
 }
 if(owner==='paladin'&&feature==='divine-smite'){const hit=state.smiteWindow!;let dice=2+(['Fiend','Undead'].includes(hit.creature.creatureType)?1:0);if(remaining(g,'divine-smite-free'))g.pilot!.sheet=spendClassResource(s,'divine-smite-free');else {const pay=slotPayment(g,'paladin',1)!;g.pilot!.sheet=spendCharacterSlot(s,pay.level,pay.pool);dice+=pay.level-1;}host.damageEnemy(g,rollDice(rng,dice*(hit.critical?2:1),8),'radiant');g.bonusUsed=true;state.smiteWindow=undefined;if(!host.continueAttack?.(g,rng))endIfDone(g,rng,host);return true;}
 if(owner==='monk'&&(feature==='step-of-the-wind'||feature==='patient-defense')||owner==='rogue'&&['dash','disengage'].includes(feature)){if(feature==='patient-defense')g.pilot!.sheet=spendClassResource(s,'focus');g.bonusUsed=true;g.movementUsed=false;if(feature==='disengage'||feature==='patient-defense')g.flags.push('class-disengage:'+g.enemy!.round);if(feature==='patient-defense')g.flags.push('class-dodge:'+g.enemy!.round);return true;}
 if(owner==='rogue'&&feature==='hide'){g.bonusUsed=true;const face=rollDie(rng,20),bonus=modifier(s.abilities.dex)+(g.hero.skillProficiencies?.includes('stealth')?s.proficiencyBonus*(g.hero.expertiseSkills?.includes('stealth')?2:1):0)-2*g.hero.exhaustion;g.pending={kind:'class:rogue-hide',label:name(g,['Хитрое действие: засада','Cunning Action: Hide']),dc:15,bonus,face,rawFaces:[face],damage:0,criticalDamage:0,advantage:0,bonusAction:true};return true;}
 if(owner==='monk'&&(feature==='unarmed'||feature==='flurry-of-blows')){
  if(feature==='flurry-of-blows')g.pilot!.sheet=spendClassResource(s,'focus');g.bonusUsed=true;
  const martial=canUseMartialArts(g),tavern=s.feats.includes('tavern-brawler'),die=martial?s.mechanics.martialArtsDie:tavern?4:0;
  const ability=martial&&s.abilities.dex>=s.abilities.str?'dex':'str',flat=modifier(s.abilities[ability]);
  const damageDie=()=>{if(!die)return 0;const face=rollDie(rng,die);return tavern&&face===1?rollDie(rng,die):face;};
  const attack=firstAttackFaces(g,rng);
  g.pending={kind:'class:monk-unarmed',label:name(g,['Безоружный удар','Unarmed Strike']),dc:target(g).ac,bonus:s.proficiencyBonus+flat-2*g.hero.exhaustion,face:attack.face,rawFaces:attack.rawFaces,damage:Math.max(0,(die?damageDie():1)+flat),criticalDamage:damageDie(),advantage:attack.advantage,bonusAction:true,...(feature==='flurry-of-blows'?{secondAttack:{face:rollDie(rng,20),damage:Math.max(0,(die?damageDie():1)+flat),criticalDamage:damageDie()}}:{})};return true;
 }
 if(owner==='cleric'&&feature==='divine-spark'){
  const bonus=host.targetSaveBonus(g,'con');if(!Number.isSafeInteger(bonus))throw new RangeError('An actual monster CON save is required');
  const clericLevel=level(g,'cleric'),count=clericLevel>=18?4:clericLevel>=13?3:clericLevel>=7?2:1,face=rollDie(rng,20),damage=Math.max(0,rollDice(rng,count,8)+modifier(s.abilities.wis));
  g.pilot!.sheet=spendClassResource(s,'cleric-channel-divinity');spendAction(g,true);
  state.pending={classId:'cleric',spellId:'divine-spark',slotLevel:0,target:g.combatTarget,kind:'save',saveAbility:'con',half:true,damageType:spellId as 'radiant'|'necrotic'};
  g.pending={kind:'class:divine-spark',label:name(g,['Божественная искра','Divine Spark']),dc:s.spellcasting.find(c=>c.classId==='cleric')!.saveDC,bonus,face,rawFaces:[face],damage,criticalDamage:0,advantage:0};return true;
 }
 if(owner!=='spell')throw new RangeError('Unknown admitted class action');
 const classId=feature as ClassId,spell=SPELLS[spellId],casting=s.spellcasting.find(c=>c.classId===classId)!;
 if(spell.kind==='utility')throw new RangeError('Utility spell requires its specific world intent');
 const saveBonus=spell.kind==='save'?host.targetSaveBonus(g,spell.ability!):undefined;
 const iceTargets=spellId==='ice-knife'?(['main',...(g.enemy!.minion?.adjacentToMain?['minion']:[])] as ('main'|'minion')[]).map(id=>{const original=g.combatTarget;g.combatTarget=id;try{const bonus=host.targetSaveBonus(g,'dex');if(!Number.isSafeInteger(bonus))throw new RangeError('Ice Knife requires actual target DEX saves');return {target:id,bonus,automaticFailure:(id==='main'?g.enemy!.stunned:g.enemy!.minion!.stunned)>0};}finally{g.combatTarget=original;}}):undefined;
 const shatterTargets=spellId==='shatter'?(['main',...(g.enemy!.minion?['minion']:[])] as ('main'|'minion')[]).map(id=>{const original=g.combatTarget;g.combatTarget=id;try{const bonus=host.targetSaveBonus(g,'con');if(!Number.isSafeInteger(bonus))throw new RangeError('Shatter requires actual target CON saves');return {target:id,bonus,construct:state.shatterConstructTargets?.includes(id)??false};}finally{g.combatTarget=original;}}):undefined;
 if(saveBonus!==undefined&&!Number.isSafeInteger(saveBonus))throw new RangeError('An actual integer monster saving-throw bonus is required');
 const payment=spell.level?slotPayment(g,classId,spell.level):undefined;const slotLevel=payment?.level??0;
 if(payment)g.pilot!.sheet=spendCharacterSlot(s,payment.level,payment.pool);
 if(spell.cost==='bonus')g.bonusUsed=true;else spendAction(g,true);
 const scale=spell.level?spell.dice+(slotLevel-spell.level)*(spell.upcastDice??0):spell.dice*cantripScale(s.totalLevel);
 if(spellId==='true-strike'){
  const weapon=CHARACTER_WEAPONS.dagger,attack=firstAttackFaces(g,rng),extra=cantripScale(s.totalLevel)-1;
  if(g.config.strictDnd2024){
   state.pending={classId,spellId,slotLevel:0,target:g.combatTarget,kind:'attack',damageType:damageChoice==='radiant'?'radiant':weapon.type,attackSequence:{index:0,total:1,combatId:state.combatId,round:state.round,dice:{count:weapon.count,sides:weapon.sides,modifier:modifier(s.abilities[casting.ability])},radiantDice:extra,innateAdvantage:false}};
   g.pending={kind:'class:true-strike',label:name(g,spell.name),dc:target(g).ac,bonus:casting.attackBonus-2*g.hero.exhaustion,face:attack.face,rawFaces:attack.rawFaces,damage:0,criticalDamage:0,advantage:attack.advantage,spellRayIndex:0};return true;
  }
  state.pending={classId,spellId,slotLevel:0,target:g.combatTarget,kind:'attack',damageType:damageChoice==='radiant'?'radiant':weapon.type,...(extra?{trueStrikeRadiant:{damage:rollDice(rng,extra,6),criticalDamage:rollDice(rng,extra,6)}}:{})};
  g.pending={kind:'class:true-strike',label:name(g,spell.name),dc:target(g).ac,bonus:casting.attackBonus-2*g.hero.exhaustion,face:attack.face,rawFaces:attack.rawFaces,damage:Math.max(0,rollDice(rng,weapon.count,weapon.sides)+modifier(s.abilities[casting.ability])),criticalDamage:rollDice(rng,weapon.count,weapon.sides),advantage:attack.advantage};return true;
 }
 if(shatterTargets){
  const spellDC=casting.saveDC+(classId==='sorcerer'&&s.active.innateSorcery?1:0),damage=rollDice(rng,scale,8),conditions=[...new Set([...g.hero.conditions,...s.conditions])] as Condition[];
  const targets=shatterTargets.map(t=>({target:t.target,bonus:t.bonus,face:rollD20(rng,false,t.construct)}));
  const selfBonus=modifier(s.abilities.con)+(s.savingThrows.includes('con')?s.proficiencyBonus:0)-2*g.hero.exhaustion+Object.values(g.modifiers??{}).reduce((total,m)=>total+(m.saveBonus??0),0);
  state.pending={classId,spellId,slotLevel,target:g.combatTarget,kind:'save',saveAbility:'con',half:true,damageType:'thunder',shatterBurst:{pointFeet:[5,20,50][g.enemy!.zone],damage,dc:spellDC,targets,...(g.enemy!.zone===0?{self:{face:rollDie(rng,20),bonus:selfBonus,conditions}}:{})}};
  g.pending={kind:'class:shatter',label:name(g,spell.name),dc:spellDC,bonus:targets[0].bonus,face:targets[0].face,rawFaces:[targets[0].face],damage,criticalDamage:0,advantage:0};return true;
 }
 if(spell.kind==='heal'){host.heal(g,recordEffectRoll(g,'healing',name(g,spell.name),rng,r=>Math.max(0,rollDice(r,scale,spell.die)+modifier(s.abilities[casting.ability]))));if(spell.cost==='action')endIfDone(g,rng,host);return true;}
 if(spell.kind==='auto'){// All missiles strike simultaneously; one damage roll is shared by the darts.
  const damage=recordEffectRoll(g,'damage',name(g,spell.name),rng,r=>(rollDie(r,4)+1)*scale);host.damageEnemy(g,damage,spell.type);endIfDone(g,rng,host);return true;}
 const advantage=spell.kind==='attack'&&classId==='sorcerer'&&s.active.innateSorcery;
 const rolled=spell.kind==='attack'?firstAttackFaces(g,rng,advantage):{face:rollD20(rng,false,spell.ability==='dex'&&soloRestrained(g,g.combatTarget)),rawFaces:[] as number[],advantage:0};
 const face=rolled.face,rawFaces=rolled.rawFaces.length?rolled.rawFaces:[rolled.face];
 const beams=spellId==='eldritch-blast'?cantripScale(s.totalLevel):1;
 const dice=spellId==='eldritch-blast'?1:scale;
 const spellDC=casting.saveDC+(classId==='sorcerer'&&s.active.innateSorcery?1:0);
 state.pending={classId,spellId,slotLevel,target:g.combatTarget,kind:spell.kind,saveAbility:spell.ability,half:spell.half,damageType:spell.type};
 if(g.config.strictDnd2024&&spell.kind==='attack'){
  state.pending.attackSequence={index:0,total:beams,combatId:state.combatId,round:state.round,dice:{count:dice,sides:spell.die,modifier:0},radiantDice:0,innateAdvantage:Boolean(advantage),...(iceTargets?{iceTargets}:{})};
  g.pending={kind:`class:${spellId}`,label:spellRayLabel(g,state.pending),dc:target(g).ac,bonus:casting.attackBonus-2*g.hero.exhaustion,face,rawFaces,damage:0,criticalDamage:0,advantage:rolled.advantage,spellRayIndex:0};return true;
 }
 g.pending={kind:`class:${spellId}`,label:name(g,spell.name),dc:spell.kind==='save'?spellDC:target(g).ac,bonus:spell.kind==='save'?saveBonus!:casting.attackBonus-2*g.hero.exhaustion,face,rawFaces,damage:rollDice(rng,dice,spell.die),criticalDamage:spell.kind==='attack'?rollDice(rng,dice,spell.die):0,advantage:rolled.advantage};
 if(beams>=2)g.pending.secondAttack={face:rollDie(rng,20),damage:rollDice(rng,1,10),criticalDamage:rollDice(rng,1,10)};
 if(beams>2)state.pending.extraRolls=Array.from({length:beams-2},()=>({face:rollDie(rng,20),damage:rollDice(rng,1,10),criticalDamage:rollDice(rng,1,10)}));
 if(iceTargets){
  const conditions=[...new Set([...g.hero.conditions,...s.conditions])] as Condition[],effects=conditionEffects(conditions,g.hero.exhaustion);
  const saveBonus=modifier(s.abilities.dex)+(s.savingThrows.includes('dex')?s.proficiencyBonus:0)-2*g.hero.exhaustion+Object.values(g.modifiers??{}).reduce((total,m)=>total+(m.saveBonus??0),0);
  state.pending.iceBurst={damage:rollDice(rng,slotLevel+1,6),dc:spellDC,targets:iceTargets.map(t=>({...t,face:rollD20(rng,false,soloRestrained(g,t.target))})),...(g.enemy!.zone===0?{self:{face:rollD20(rng,classTurnDefense(g).dodging&&!effects.speedZero,effects.dexteritySaveDisadvantage),bonus:saveBonus,conditions}}:{})};
 }
 return true;
}
function finishFireball(g:ClassGame,burst:FireballBurst,rng:RNG,host:ClassActionHost){
 resolveFireball(g,burst,rng,host);
 if(g.hero.hp<=0||g.phase==='death'||g.phase==='epilogue')return;
 const result=g.gm;
 endIfDone(g,rng,host);
 if(!g.gm.includes(result))g.gm=result+' '+g.gm;
}
type PendingSpell=NonNullable<ClassCombatState['pending']>;
function spellRayLabel(g:ClassGame,effect:PendingSpell):string{
 const sequence=effect.attackSequence!,label=name(g,SPELLS[effect.spellId].name);
 return sequence.total>1?`${label} · ${sequence.index+1}/${sequence.total}`:label;
}
/** A later ray gets its own committed d20 only after the preceding ray resolves. */
function queueSpellRay(g:ClassGame,effect:PendingSpell,rng:RNG):void{
 const sequence=effect.attackSequence!,casting=sheet(g).spellcasting.find(c=>c.classId===effect.classId)!;
 const attack=firstAttackFaces(g,rng,sequence.innateAdvantage);
 g.pending={kind:`class:${effect.spellId}`,label:spellRayLabel(g,effect),dc:target(g).ac,bonus:casting.attackBonus-2*g.hero.exhaustion,face:attack.face,rawFaces:attack.rawFaces,advantage:attack.advantage,damage:0,criticalDamage:0,spellRayIndex:sequence.index};
}
/** Record actual damage faces, never synthesize a single die from their sum. */
function spellDamageRng(g:ClassGame,rng:RNG):RNG{
 return (min,max)=>{const value=rng(min,max);if(g.lastRoll)appendPurposeDie(g.lastRoll,max,value,'damage');return value;};
}
function rollIceKnifeBurst(g:ClassGame,effect:PendingSpell,rng:RNG,damageRng:RNG):void{
 const targets=effect.attackSequence?.iceTargets;if(!targets)return;
 const s=sheet(g),conditions=[...new Set([...g.hero.conditions,...s.conditions])] as Condition[],effects=conditionEffects(conditions,g.hero.exhaustion);
 const bonus=modifier(s.abilities.dex)+(s.savingThrows.includes('dex')?s.proficiencyBonus:0)-2*g.hero.exhaustion+Object.values(g.modifiers??{}).reduce((sum,m)=>sum+(m.saveBonus??0),0);
 const casting=s.spellcasting.find(c=>c.classId===effect.classId)!;
 effect.iceBurst={damage:rollDice(damageRng,effect.slotLevel+1,6),dc:casting.saveDC,targets:targets.map(t=>({...t,face:rollD20(rng,false,soloRestrained(g,t.target))})),...(g.enemy!.zone===0?{self:{face:rollD20(rng,classTurnDefense(g).dodging&&!effects.speedZero,effects.dexteritySaveDisadvantage),bonus,conditions}}:{})};
}
function resolveSpellRay(g:ClassGame,p:ClassPending,effect:PendingSpell,rng:RNG,host:ClassActionHost):boolean{
 const sequence=effect.attackSequence!,state=ensureClassCombat(g);
 if(sequence.awaitingTarget||sequence.index!==p.spellRayIndex||sequence.combatId!==state.combatId||sequence.round!==g.enemy!.round)throw new RangeError('Stale or already resolved spell ray');
 const result=resolveAttack(p.face,p.bonus,p.dc),damageRng=spellDamageRng(g,rng);
 if(result.hit){
  p.damage=rollDice(damageRng,sequence.dice.count,sequence.dice.sides)+sequence.dice.modifier;
  p.criticalDamage=result.critical?rollDice(damageRng,sequence.dice.count,sequence.dice.sides):0;
  const radiant=sequence.radiantDice?rollDice(damageRng,sequence.radiantDice*(result.critical?2:1),6):0;
  // Capture all components before a lethal base component records the Hex drop.
  const mark=classHuntersMarkHitDamage(g,damageRng,result.critical);
  const curse=classHexHitDamage(g,damageRng,result.critical);
  host.damageEnemy(g,Math.max(0,p.damage+p.criticalDamage),effect.damageType);
  if(radiant)host.damageEnemy(g,radiant,'radiant');
  if(curse)host.damageEnemy(g,curse,'necrotic');if(mark)host.damageEnemy(g,mark,'force');
  if(effect.spellId==='guiding-bolt')state.guidingBolt={target:g.combatTarget,combatId:state.combatId,expiresRound:g.enemy!.round+1};
  if(effect.spellId==='ray-of-frost')target(g).slowed=10;
 }
 rollIceKnifeBurst(g,effect,rng,damageRng);
 if(effect.iceBurst){
  const burst=effect.iceBurst,original=g.combatTarget;
  for(const saved of burst.targets){g.combatTarget=saved.target;if(saved.automaticFailure||saved.face+saved.bonus<burst.dc)host.damageEnemy(g,burst.damage,'cold');}
  g.combatTarget=original;
  if(burst.self&&!resolveSavingThrow(burst.self.face,burst.self.bonus,burst.dc,'dex',burst.self.conditions).success)host.damageSelf!(g,burst.damage,rng,'cold');
 }
 sequence.index++;
 if(g.hero.hp<=0||g.phase==='death'||g.phase==='epilogue'){state.pending=undefined;return true;}
 const originalTarget=effect.target,won=host.battleWon(g);
 // Some hosts select a surviving minion while checking victory. That is not
 // the player's decision for the spell's remaining beams.
 g.combatTarget=originalTarget;
 if(sequence.index<sequence.total&&!won){
  if(target(g).hp>0)queueSpellRay(g,effect,rng);
  else {sequence.awaitingTarget=true;host.narrate(g,'Цель повержена. Куда направите следующий луч или завершите заклинание?','The target is down. Where do you direct the next beam, or do you end the spell?');}
  return true;
 }
 state.pending=undefined;endIfDone(g,rng,host);return true;
}
export function resolveClassCombatPending(game:Game,p:ClassPending,rng:RNG,host:ClassActionHost):boolean{
 if(!p.kind.startsWith('class:'))return false;if(!isClassCombat(game))throw new RangeError('Missing class character');const g=game,state=ensureClassCombat(g);
 if(p.kind==='class:ensnaring-strike'){if(p.face+p.bonus>=p.dc)state.ensnaringStrike=undefined;if(!host.continueAttack?.(g,rng))endIfDone(g,rng,host);return true;}
 if(p.kind==='class:moonbeam-concentration'){const resume=g.classCombat!.moonbeamResume;if(p.face+p.bonus<p.dc)loseClassConcentration(g);resumeMoonbeamWorkflow(g,resume,rng,host);return true;}
 if(p.kind==='class:moonbeam'){const b=g.classCombat!.moonbeamPending;if(!b)throw new RangeError('Missing persisted Moonbeam burst');g.classCombat!.moonbeamPending=undefined;if(b.saves[0]?.target==='self'){b.saves[0].face=p.face;b.saves[0].success=p.face+b.saves[0].bonus>=p.dc;}resolveMoonbeam(g,b,rng,host);if(g.pending)return true;resumeMoonbeamWorkflow(g,g.classCombat!.moonbeamResume,rng,host);return true;}
 if(p.kind==='class:entangle'){resolveEntangle(g);return true;}
 if(p.kind==='class:rogue-hide'){if(p.face+p.bonus>=p.dc){g.hideSearchDC=p.face+p.bonus;if(!g.hero.conditions.includes('Invisible'))g.hero.conditions.push('Invisible');}return true;}
 if(p.kind==='class:monk-unarmed'){for(const attack of [p,...(p.secondAttack?[p.secondAttack]:[])]){const result=resolveAttack(attack.face,p.bonus,p.dc);if(result.hit){const mark=classHuntersMarkHitDamage(g,rng,result.critical);const curse=classHexHitDamage(g,rng,result.critical);host.damageEnemy(g,Math.max(0,attack.damage+(result.critical?attack.criticalDamage:0)),'bludgeoning');if(curse)host.damageEnemy(g,curse,'necrotic');if(mark)host.damageEnemy(g,mark,'force');}}if(host.battleWon(g))host.victory(g);return true;}
 const effect=state.pending;if(!effect||p.kind!==`class:${effect.spellId}`)throw new RangeError('Class pending identity mismatch');
 if(effect.target!==g.combatTarget)throw new RangeError('The committed class spell target changed');
 if(effect.attackSequence)return resolveSpellRay(g,p,effect,rng,host);
 state.pending=undefined;
 if(effect.fireballBurst){
  finishFireball(g,effect.fireballBurst,rng,host);
  return true;
 }
 if(effect.shatterBurst){
  const burst=effect.shatterBurst,original=g.combatTarget;
  for(const save of burst.targets){g.combatTarget=save.target;host.damageEnemy(g,save.face+save.bonus>=burst.dc?Math.floor(burst.damage/2):burst.damage,'thunder');}
  g.combatTarget=original;
  if(burst.self){const saved=resolveSavingThrow(burst.self.face,burst.self.bonus,burst.dc,'con',burst.self.conditions).success;host.damageSelf!(g,saved?Math.floor(burst.damage/2):burst.damage,rng,'thunder');}
  if(g.hero.hp<=0||g.phase==='death'||g.phase==='epilogue')return true;
 }
 else if(effect.areaSaves){const original=g.combatTarget;for(const savedTarget of effect.areaSaves){g.combatTarget=savedTarget.target;const saved=savedTarget.target===effect.target?p.face+p.bonus>=p.dc:savedTarget.face+savedTarget.bonus>=p.dc;host.damageEnemy(g,saved?Math.floor(p.damage/2):p.damage,effect.damageType);}g.combatTarget=original;}
 else if(effect.kind==='save'){const saved=p.face+p.bonus>=p.dc;if(!saved||effect.half)host.damageEnemy(g,saved?Math.floor(p.damage/2):p.damage,effect.damageType);if(!saved&&effect.spellId==='vicious-mockery')target(g).sapped=true;}
 else for(const attack of [p,...(p.secondAttack?[p.secondAttack]:[]),...(effect.extraRolls??[])]){const result=resolveAttack(attack.face,p.bonus,p.dc);if(result.hit){const mark=classHuntersMarkHitDamage(g,rng,result.critical);const curse=classHexHitDamage(g,rng,result.critical);host.damageEnemy(g,attack.damage+(result.critical?attack.criticalDamage:0),effect.damageType);if(effect.trueStrikeRadiant)host.damageEnemy(g,effect.trueStrikeRadiant.damage+(result.critical?effect.trueStrikeRadiant.criticalDamage:0),'radiant');if(curse)host.damageEnemy(g,curse,'necrotic');if(mark)host.damageEnemy(g,mark,'force');if(effect.spellId==='guiding-bolt')state.guidingBolt={target:g.combatTarget,combatId:state.combatId,expiresRound:g.enemy!.round+1};if(effect.spellId==='ray-of-frost')target(g).slowed=10;}}
 if(effect.iceBurst){
  const burst=effect.iceBurst,original=g.combatTarget;
  for(const saved of burst.targets){g.combatTarget=saved.target;if(saved.automaticFailure||saved.face+saved.bonus<burst.dc)host.damageEnemy(g,burst.damage,'cold');}
  g.combatTarget=original;
  if(burst.self&&!resolveSavingThrow(burst.self.face,burst.self.bonus,burst.dc,'dex',burst.self.conditions).success)host.damageSelf!(g,burst.damage,rng,'cold');
  if(g.hero.hp<=0||g.phase==='death'||g.phase==='epilogue')return true;
 }
 endIfDone(g,rng,host);return true;
}
/** Weapon-only effects are evaluated after a confirmed hit; no auto damage on a miss. */
export function classWeaponHitBonus(game:Game,rng:RNG,critical:boolean,ability?:Ability):number{
 if(!isClassCombat(game))return 0;const g=game,state=ensureClassCombat(g),s=sheet(g);let amount=0;
 if(s.active.rage&&(ability??classDefinition(s.classId).key)==='str')amount+=s.mechanics.rageDamage;

 return amount;
}
/** Call immediately after a melee weapon/unarmed hit, before finishing the Attack action. */
export function validClassSmiteWindow(game:Game):boolean{
 const hit=game.classCombat?.smiteWindow;if(!hit||!game.enemy||!isClassCombat(game))return false;
 const current=hit.target==='minion'?game.enemy.minion:game.enemy;
 return game.phase==='combat'&&game.hero.hp>0&&Boolean(current&&current.hp>0)&&hit.target===game.combatTarget&&hit.round===game.enemy.round&&hit.combatId===game.pilot!.combatSerial&&(game.version===hit.hitVersion||game.version===hit.hitVersion+1)&&JSON.stringify(targetCreatureIdentity(game,hit.target))===JSON.stringify(hit.creature);
}
export function openClassSmiteWindow(game:Game,critical:boolean){if(isClassCombat(game)&&game.phase==='combat'&&game.hero.hp>0&&target(game)?.hp>0&&smitePreparedAndVerbal(game)&&!game.bonusUsed&&(remaining(game,'divine-smite-free')||slotPayment(game,'paladin',1)))ensureClassCombat(game).smiteWindow={target:game.combatTarget,critical,round:game.enemy!.round,combatId:game.pilot!.combatSerial,hitVersion:game.version,creature:targetCreatureIdentity(game)};}

/** Rage extends on an attack roll against an enemy, including a miss, never on passive auto-damage. */
export function classWeaponAttackBegan(game:Game){if(isClassCombat(game)){const s=ensureClassCombat(game);if(sheet(game).active.rage){s.rageExpiresRound=Math.min(s.rageMaxRound??game.enemy!.round+100,game.enemy!.round+2);game.role.rageRounds=2;}}}

/** Gaps of the solo adapter only. The party ledger separately handles allies,
 * including Bardic Inspiration, and positioned areas in party-combat.ts. */
export const CLASS_ACTION_SUPPORT_GAPS={
 bard:['ally-targeting:bardic-inspiration','spell:sleep','spell:dissonant-whispers'],
 cleric:['channel-divinity:ally-divine-spark','channel-divinity:turn-undead','spell:spirit-guardians'],
 druid:['wild-shape:beast-statblocks'],
 fighter:['feature:tactical-mind'],monk:['focus:heightened-focus-L10'],
 paladin:['subclass:sacred-weapon'],
 ranger:[],rogue:['feature:cunning-strike'],
 sorcerer:['metamagic:selections-and-intents'],warlock:['invocation:explicit-selection'],
 wizard:['spell:hold-person','feature:arcane-recovery'],
 spatial:['spell:fireball-unpositioned-allies','spell:fireball-scenery-only-aim','spell:fireball-unseen-origin-relocation'],
} as const;

/** Spell knowledge is a source check, not a role tag or a permission to resolve an arbitrary effect. */
export function classKnowsSpell(game:Game,classId:ClassId,spellId:string):boolean{
 if(!isClassCombat(game))return false;const s=sheet(game),casting=s.spellcasting.find(c=>c.classId===classId),definition=SPELLS[spellId];
 if(!casting||!definition||definition.level>casting.maxSpellLevel&&definition.level>0)return false;
 const selected=game.classCombat?.loadout[classId]??PILOT_CLASS_SPELL_CHOICES[classId]??[];
 return selected.includes(spellId);
}
export function classAttackAdvantages(game:Game,ability:Ability):{reckless:boolean;attacksAgainst:boolean}{
 if(!isClassCombat(game)||!game.enemy)return {reckless:false,attacksAgainst:false};
 const enabled=game.classCombat?.recklessRound===game.enemy.round;
 return {reckless:enabled&&ability==='str',attacksAgainst:enabled};
}
export function classTurnDefense(game:Game):{dodging:boolean;disengaging:boolean}{
 return isClassCombat(game)&&game.enemy?{dodging:game.flags.includes(`class-dodge:${game.enemy.round}`),disengaging:game.flags.includes(`class-disengage:${game.enemy.round}`)}:{dodging:false,disengaging:false};
}
export function loseClassConcentration(game:Game){if(isClassCombat(game)&&game.classCombat){game.classCombat.huntersMark=undefined;game.classCombat.hex=undefined;game.classCombat.ensnaringStrike=undefined;game.classCombat.moonbeam=undefined;game.classCombat.moonbeamMove=undefined;game.classCombat.moonbeamResume=undefined;game.classCombat.moonbeamPending=undefined;game.classCombat.entangle=undefined;game.classCombat.entanglePending=undefined;}}
export function classHasConcentration(game:Game):boolean{return Boolean(activeMoonbeam(game)||activeEntangle(game)||activeHex(game)||activeHuntersMark(game)||classEnsnaringRestrained(game,'main')||classEnsnaringRestrained(game,'minion'));}

/** PHB2024: simple melee or Light martial melee weapon; no worn armor or wielded shield. */
export function canUseMartialArts(game:Game):boolean{
 if(!isClassCombat(game)||level(game,'monk')<1)return false;
 const equipment=characterEquipment(sheet(game));
 return equipment.armor===null&&!equipment.shield&&(equipment.weapon===null||['quarterstaff','spear','dagger','mace','sickle','shortsword'].includes(equipment.weapon));
}

/** Current solo scene distances are 5/20/50 ft; visible opponents are represented by enemy/minion. */
function visibleClassTarget(g:Game):boolean{return Boolean(g.enemy&&target(g).hp>0&&attackContext(g).sees&&!g.hero.conditions.includes('Blinded')&&(!isClassCombat(g)||!sheet(g).conditions.includes('Blinded')));}
function activeHex(g:Game):ClassCombatState['hex']{
 if(!isClassCombat(g)||!g.classCombat?.hex||g.classCombat.hex.expiresMinute<=g.minutes||g.hero.hp<=0||!conditionEffects([...new Set([...sheet(g).conditions,...g.hero.conditions])] as Condition[],g.hero.exhaustion).canConcentrate)return;
 return g.classCombat.hex;
}
/** Must be consulted by every actual movement admission, even after Aim's roll was consumed. */
export function classMovementLocked(game:Game):boolean{
 const aim=game.classCombat?.steadyAim;
 return Boolean(isClassCombat(game)&&game.enemy&&aim&&aim.combatId===game.pilot!.combatSerial&&aim.round===game.enemy.round);
}
/** Call once for each attack roll, before combining all Advantage/Disadvantage sources. */
export function consumeClassAttackAdvantage(game:Game):boolean{
 if(!isClassCombat(game)||!game.enemy)return false;
 const state=ensureClassCombat(game),mark=activeHuntersMark(game);let advantage=soloRestrained(game,game.combatTarget)||Boolean(mark&&mark.targetCombatId===game.pilot!.combatSerial&&mark.target===game.combatTarget&&!mark.dropped&&level(game,'ranger')>=17);
 if(state.steadyAim?.unused){state.steadyAim.unused=false;advantage=true;}
 const bolt=state.guidingBolt;
 if(bolt&&bolt.target===game.combatTarget){state.guidingBolt=undefined;advantage=true;}
 return advantage;
}
/** A hit's separate Necrotic component; callers must never attach it to saves or auto-damage. */
export function classHexHitDamage(game:Game,rng:RNG,critical:boolean):number{
 const curse=activeHex(game);
 if(!curse||!isClassCombat(game)||!game.enemy||curse.targetCombatId!==game.pilot!.combatSerial||curse.target!==game.combatTarget)return 0;
 return rollDice(rng,critical?2:1,6);
}
/** Record at the original target's 0-HP transition, before victory/target switching. */
export function classTargetDropped(game:Game,targetId:'main'|'minion'):void{
 const mark=activeHuntersMark(game);if(mark&&isClassCombat(game)&&mark.targetCombatId===game.pilot!.combatSerial&&mark.target===targetId)mark.dropped=true;
 const curse=activeHex(game);
 if(!curse||!isClassCombat(game)||!game.enemy||curse.targetCombatId!==game.pilot!.combatSerial||curse.target!==targetId)return;
 const creature=targetId==='minion'?game.enemy.minion:game.enemy;
 if(creature&&creature.hp<=0)curse.droppedAt??={combatId:game.pilot!.combatSerial,round:game.enemy.round};
}
/** Hex modifies only ability checks, never attack rolls or saving throws. */
export function classHexAbilityCheckDisadvantage(game:Game,targetId:'main'|'minion',ability:Ability):boolean{
 const curse=activeHex(game);
 return Boolean(curse&&isClassCombat(game)&&curse.targetCombatId===game.pilot!.combatSerial&&curse.target===targetId&&curse.ability===ability);
}
export function classSneakAttackDamage(game:Game,rng:RNG,options:{critical:boolean;finesseOrRanged:boolean;advantage:boolean;disadvantage:boolean;allyWithin5Ft:boolean;allyIncapacitated?:boolean;turnId?:string}):number{
 if(!isClassCombat(game)||!game.enemy||!level(game,'rogue')||!options.finesseOrRanged)return 0;
 // Advantage and Disadvantage cancel. An adjacent active ally is an alternative to Advantage.
 const mode=options.advantage===options.disadvantage?0:options.advantage?1:-1;
 if(mode<0||mode!==1&&(!options.allyWithin5Ft||options.allyIncapacitated))return 0;
 const state=ensureClassCombat(game),turnId=options.turnId??`hero:${state.round}`;
 if(state.sneakAttackUsed?.combatId===state.combatId&&state.sneakAttackUsed.turnId===turnId)return 0;
 state.sneakAttackUsed={combatId:state.combatId,turnId};
 return rollDice(rng,sheet(game).mechanics.sneakAttackDice*(options.critical?2:1),6);
}
/** A Reaction reduces one attack's B/P/S damage; no Focus is spent unless redirecting it. */
export function canDeflectAttack(game:Game,type:DamageType):boolean {
 return isClassCombat(game) && !game.reactionUsed && level(game,'monk')>=3
  && conditionEffects(sheet(game).conditions,sheet(game).exhaustion).canAct
  && (level(game,'monk')>=13 || ['bludgeoning','piercing','slashing'].includes(type));
}
export function classDeflectAttack(game:Game,amount:number,type:DamageType,rng:RNG):{damage:number;reduced:number}{
 if(!Number.isSafeInteger(amount)||amount<0)throw new RangeError('Attack damage must be nonnegative');
 if(!isClassCombat(game)||!canDeflectAttack(game,type))return {damage:amount,reduced:0};
 const reduced=Math.min(amount,rollDie(rng,10)+modifier(sheet(game).abilities.dex)+level(game,'monk'));
 game.reactionUsed=true;return {damage:amount-reduced,reduced};
}

/** PHB2024 Hunter's Mark: exact creature identity survives target switches and encounters. */
function activeHuntersMark(g:Game):ClassCombatState['huntersMark']{
 if(!isClassCombat(g)||!g.classCombat?.huntersMark||g.classCombat.huntersMark.expiresMinute<=g.minutes||g.hero.hp<=0||!conditionEffects([...new Set([...sheet(g).conditions,...g.hero.conditions])] as Condition[],g.hero.exhaustion).canConcentrate)return;
 return g.classCombat.huntersMark;
}
export function classHuntersMarkHitDamage(g:Game,rng:RNG,critical:boolean):number{
 const mark=activeHuntersMark(g);if(!mark||!isClassCombat(g)||mark.targetCombatId!==g.pilot!.combatSerial||mark.target!==g.combatTarget||mark.dropped)return 0;
 return rollDice(rng,critical?2:1,level(g,'ranger')>=20?10:6);
}
function ensnaringAvailable(g:ClassGame):boolean{return Boolean(level(g,'ranger')&&g.classCombat?.loadout.ranger?.includes('ensnaring-strike')&&!g.bonusUsed&&!magicBlocked(g)&&slotPayment(g,'ranger',1)&&classSpellComponentsAvailable(g,'ranger','ensnaring-strike'));}
export function openClassEnsnaringWindow(g:Game,critical:boolean):void{
 if(isClassCombat(g)&&g.phase==='combat'&&g.hero.hp>0&&target(g)?.hp>0&&characterEquipment(sheet(g)).weapon&&ensnaringAvailable(g))ensureClassCombat(g).smiteWindow={target:g.combatTarget,critical,round:g.enemy!.round,combatId:g.pilot!.combatSerial,hitVersion:g.version,creature:targetCreatureIdentity(g)};
}
export function classEnsnaringRestrained(g:Game,targetId:'main'|'minion'):boolean{
 const effect=g.classCombat?.ensnaringStrike;
 return Boolean(isClassCombat(g)&&effect&&effect.target===targetId&&effect.combatId===g.pilot!.combatSerial&&effect.expiresMinute>g.minutes&&g.hero.hp>0&&conditionEffects([...sheet(g).conditions,...g.hero.conditions] as Condition[],g.hero.exhaustion).canConcentrate);
}
/** The authored solo adversary chooses to spend its Action attempting escape.
 * Damage precedes that check; escaping uses Athletics, not a STR saving throw. */
export function classEnsnaringEnemyStart(g:Game,targetId:'main'|'minion',rng:RNG,host:ClassActionHost):boolean{
 if(!classEnsnaringRestrained(g,targetId))return false;
 const effect=g.classCombat!.ensnaringStrike!,original=g.combatTarget;g.combatTarget=targetId;
 const damage=recordEffectRoll(g,'damage',name(g,['Опутывающий удар','Ensnaring Strike']),rng,r=>rollDice(r,effect.dice,6));host.damageEnemy(g,damage,'piercing');
 const creature=target(g);if(creature.hp<=0){g.classCombat!.ensnaringStrike=undefined;g.combatTarget=original;return true;}
 if(!creature.stunned){const face=rollDie(rng,20),bonus=modifier(actor(g).abilities.str)+(actor(g).athleticsProficient?actor(g).pb:0);host.narrate(g,`Враг тратит действие, чтобы вырваться: Атлетика ${face} + ${bonus} против ${effect.dc}.`,`The enemy spends its Action escaping: Athletics ${face} + ${bonus} vs ${effect.dc}.`);if(face+bonus>=effect.dc)g.classCombat!.ensnaringStrike=undefined;}
 g.combatTarget=original;return !creature.stunned;
}

export function classHuntersMarkDamageProtected(g:Game):boolean{return Boolean(activeHuntersMark(g)&&isClassCombat(g)&&level(g,'ranger')>=13);}


function resumeMoonbeamWorkflow(g:ClassGame,resume:MoonbeamResume|undefined,rng:RNG,host:ClassActionHost){
 if(g.hero.hp<=0||g.phase==='death'||g.phase==='epilogue')return;
 if(host.battleWon(g)){host.victory(g);return;}
 g.classCombat!.moonbeamResume=undefined;
 if(resume?.kind==='hero-end'){host.endTurn(g,rng,resume.guard);return;}
 if(resume?.kind==='hero-move'){if(!host.resumeAreaMovement)throw new RangeError('Missing area movement continuation reducer');host.resumeAreaMovement(g,resume.zone,resume.endTurn,resume.guard,rng);return;}
 continueMoonbeamMove(g,rng,host);
}

export function soloRestrained(g: Game, targetId: 'main' | 'minion' | 'ally'): boolean {
 return entangleRestrained(g, targetId) || (targetId !== 'ally' && classEnsnaringRestrained(g, targetId));
}
