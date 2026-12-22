import { resolveFinalDamage2024 as canonicalDamage, getConcentrationDC2024 as canonicalDC } from '../../engine/damage_pipeline_2024.ts';
/** Deterministic D&D 2024 / SRD 5.2 core. RNG is injected; no time, IO or global state.
 * Authority: docs00 + docs02; 2024 clarifications checked against
 * https://www.dndbeyond.com/sources/dnd/br-2024/rules-glossary
 */
export type RNG = (min: number, max: number) => number;
export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = typeof ABILITIES[number];
export const SKILLS = {
 athletics: 'str', acrobatics: 'dex', sleightOfHand: 'dex', stealth: 'dex',
 arcana: 'int', history: 'int', investigation: 'int', nature: 'int', religion: 'int',
 animalHandling: 'wis', insight: 'wis', medicine: 'wis', perception: 'wis', survival: 'wis',
 deception: 'cha', intimidation: 'cha', performance: 'cha', persuasion: 'cha',
} as const satisfies Record<string, Ability>;
export type Skill = keyof typeof SKILLS;
export const CONDITIONS = ['Blinded', 'Charmed', 'Deafened', 'Exhaustion', 'Frightened', 'Grappled', 'Incapacitated', 'Invisible', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Stunned', 'Unconscious'] as const;
export type Condition = typeof CONDITIONS[number];
export const ACTIONS = ['Attack', 'Magic', 'Search', 'Study', 'Influence', 'Utilize', 'Dash', 'Disengage', 'Dodge', 'Hide', 'Help', 'Ready'] as const;
export const DIFFICULTY = { veryEasy: 5, easy: 10, medium: 15, hard: 20, veryHard: 25, nearlyImpossible: 30 } as const;
const integer = (value: number, min: number, max: number, name: string): number => {
 if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`${name} must be an integer in ${min}..${max}`);
 return value;
};
export const modifier = (score: number): number => Math.floor((integer(score, 1, 30, 'ability score') - 10) / 2);
export const proficiency = (level: number): number => 2 + Math.floor((integer(level, 1, 20, 'level') - 1) / 4);
export const exhaustionPenalty = (level = 0): number => 2 * integer(level, 0, 6, 'exhaustion');
export const testBonus = (score: number, level: number, trained = true, exhaustion = 0): number => modifier(score) + (trained ? proficiency(level) : 0) - exhaustionPenalty(exhaustion);
export const savingThrowBonus = (score: number, level: number, trained = false, exhaustion = 0): number => testBonus(score, level, trained, exhaustion);
export const skillBonus = (stats: Record<Ability, number>, skill: Skill, level: number, training: 'none' | 'proficient' | 'expertise' = 'none', exhaustion = 0): number => {
 if (!Object.hasOwn(SKILLS, skill)) throw new RangeError('Unknown D&D skill');
 return modifier(stats[SKILLS[skill]]) + (training === 'none' ? 0 : proficiency(level) * (training === 'expertise' ? 2 : 1)) - exhaustionPenalty(exhaustion);
};
export type AdvantageMode = -1 | 0 | 1;
export const advantageMode = (advantage = false, disadvantage = false): AdvantageMode => advantage === disadvantage ? 0 : advantage ? 1 : -1;
export function rollDie(rng: RNG, sides: number): number {
 integer(sides, 2, 100, 'die sides'); return integer(rng(1, sides), 1, sides, 'RNG result');
}
export function rollDice(rng: RNG, count: number, sides: number): number {
 integer(count, 0, 1000, 'dice count'); integer(sides, 2, 100, 'die sides');
 let total = 0; for (let i = 0; i < count; i++) total += rollDie(rng, sides); return total;
}
export function rollD20(rng: RNG, advantage = false, disadvantage = false): number {
 const first = rollDie(rng, 20), mode = advantageMode(advantage, disadvantage);
 return mode === 0 ? first : mode === 1 ? Math.max(first, rollDie(rng, 20)) : Math.min(first, rollDie(rng, 20));
}
export const passivePerception = (bonus: number, advantage = false, disadvantage = false): number => 10 + bonus + 5 * advantageMode(advantage, disadvantage);
export const spellSaveDC = (score: number, level: number): number => 8 + modifier(score) + proficiency(level);
export const concentrationDC = (damage: number): number => Math.min(30, Math.max(10, Math.floor(integer(damage, 0, Number.MAX_SAFE_INTEGER, 'damage') / 2)));
export const resolveCheck = (face: number, bonus: number, dc: number) => {
 integer(face, 1, 20, 'd20 face'); return { face, total: face + bonus, success: face + bonus >= dc };
};
export const resolveSave = resolveCheck;
export function resolveAttack(face: number, bonus: number, ac: number, options: { targetConditions?: readonly Condition[]; distanceFeet?: number; totalCover?: boolean } = {}) {
 integer(face, 1, 20, 'd20 face');
 const hit = !options.totalCover && face !== 1 && (face === 20 || face + bonus >= ac);
 const helpless = options.targetConditions?.some(c => c === 'Paralyzed' || c === 'Unconscious') ?? false;
 return { hit, critical: hit && (face === 20 || (helpless && options.distanceFeet !== undefined && options.distanceFeet <= 5)), total: face + bonus };
}
export interface DamagePipelineInput {
 rawDamage: number; damageThreshold?: number; immune?: boolean;
 flatReduction?: number; flatModifier?: number; saveForHalfSucceeded?: boolean; evasion?: boolean;
 resistant?: boolean; vulnerable?: boolean;
}
/** doc15 v9.1: raw threshold -> immunity -> flat/save -> resistance floor -> vulnerability. */
export function resolveFinalDamage2024(input: DamagePipelineInput): number {
 const raw = integer(input.rawDamage, 0, Number.MAX_SAFE_INTEGER, 'raw damage');
 const threshold = integer(input.damageThreshold ?? 0, 0, Number.MAX_SAFE_INTEGER, 'damage threshold');
 const reduction = integer(input.flatReduction ?? 0, 0, Number.MAX_SAFE_INTEGER, 'flat reduction');
 const modifier = integer(input.flatModifier ?? 0, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'flat modifier');
 if (raw < threshold || input.immune) return 0;
 // The signed local modifier applies only after the raw object threshold.
 const adjusted = integer(raw + modifier, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'adjusted damage');
 const final = canonicalDamage({...input,rawDamage:adjusted,damageThreshold:0,flatReduction:reduction});
 return integer(final,0,Number.MAX_SAFE_INTEGER,'final damage');
}
export function getConcentrationDC2024(finalDamage: number): number | null {
 return canonicalDC(integer(finalDamage, 0, Number.MAX_SAFE_INTEGER, 'final damage'));
}
export function damageAfterModifiers(amount: number, options: { resistance?: boolean; vulnerability?: boolean; immune?: boolean } = {}): number {
 return resolveFinalDamage2024({rawDamage: amount, immune: options.immune, resistant: options.resistance, vulnerable: options.vulnerability});
}
export function rollDamage(rng: RNG, count: number, sides: number, bonus = 0, critical = false): number {
 integer(bonus, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'damage bonus');
 return Math.max(0, rollDice(rng, count * (critical ? 2 : 1), sides) + bonus);
}
export * from './damage.ts';
export type DeathState = { success: number; failure: number };
export function deathSave(face: number, previous: DeathState, exhaustion = 0) {
 integer(face, 1, 20, 'd20 face'); integer(previous.success, 0, 3, 'death successes'); integer(previous.failure, 0, 3, 'death failures');
 const penalty = exhaustionPenalty(exhaustion);
 if (previous.failure >= 3) return { ...previous, stable: false, dead: true, revived: false };
 if (previous.success >= 3) return { ...previous, stable: true, dead: false, revived: false };
 if (face === 20) return { success: 0, failure: 0, stable: false, dead: false, revived: true };
 const success = previous.success + (face !== 1 && face - penalty >= 10 ? 1 : 0);
 const failure = Math.min(3, previous.failure + (face === 1 ? 2 : face - penalty < 10 ? 1 : 0));
 // Keep the third success as an explicit stable marker for serializable callers.
 // Reset both counters when healing or beginning a new dying episode.
 return { success, failure, stable: success >= 3, dead: failure >= 3, revived: false };
}
export const coverBonus = (cover: 'none' | 'half' | 'three-quarters' | 'total'): number => cover === 'half' ? 2 : cover === 'three-quarters' ? 5 : 0;

/** Conditions are contextual: do not apply Frightened/Charmed/Grappled globally. */
export type ConditionContext = {
 distanceFeet?: number; fearSourceVisible?: boolean; targetIsGrappler?: boolean;
 targetIsCharmer?: boolean; reliesOnSight?: boolean; reliesOnHearing?: boolean;
 canSeeInvisibleAttacker?: boolean; canSeeInvisibleTarget?: boolean;
};
export function effectiveConditions(conditions: readonly Condition[]): Condition[] {
 for (const c of conditions) if (!CONDITIONS.includes(c)) throw new RangeError(`Unknown condition: ${c}`);
 const set = new Set(conditions);
 if (['Paralyzed', 'Petrified', 'Stunned', 'Unconscious'].some(c => set.has(c as Condition))) set.add('Incapacitated');
 if (set.has('Unconscious')) set.add('Prone');
 if (set.has('Petrified')) set.delete('Poisoned');
 return [...set];
}
export function conditionEffects(conditions: readonly Condition[], exhaustion = 0, context: ConditionContext = {}) {
 const set = new Set(effectiveConditions(conditions)); exhaustionPenalty(exhaustion);
 return {
  conditions: [...set], incapacitated: set.has('Incapacitated'),
  canAct: !set.has('Incapacitated') && exhaustion < 6,
  canReact: !set.has('Incapacitated') && exhaustion < 6,
  canConcentrate: !set.has('Incapacitated') && exhaustion < 6,
  speedZero: ['Grappled', 'Restrained', 'Paralyzed', 'Petrified', 'Unconscious'].some(c => set.has(c as Condition)),
  speedPenaltyFeet: exhaustion * 5, dead: exhaustion >= 6,
  autoFailStrengthDexteritySaves: ['Paralyzed', 'Petrified', 'Stunned', 'Unconscious'].some(c => set.has(c as Condition)),
  dexteritySaveDisadvantage: set.has('Restrained'),
  abilityCheckDisadvantage: set.has('Poisoned') || (set.has('Frightened') && context.fearSourceVisible === true),
  sightCheckAutoFail: set.has('Blinded') && context.reliesOnSight === true,
  hearingCheckAutoFail: set.has('Deafened') && context.reliesOnHearing === true,
  cannotApproachFear: set.has('Frightened'),
  cannotHarmTarget: set.has('Charmed') && context.targetIsCharmer === true,
  allDamageResistance: set.has('Petrified'), poisonedConditionImmune: set.has('Petrified'),
  initiativeDisadvantage: set.has('Incapacitated'), initiativeAdvantage: set.has('Invisible'),
 };
}
export function attackAdvantage(attackerConditions: readonly Condition[], targetConditions: readonly Condition[], context: ConditionContext = {}) {
 const a = new Set(effectiveConditions(attackerConditions)), t = new Set(effectiveConditions(targetConditions));
 const near = context.distanceFeet !== undefined && context.distanceFeet <= 5;
 const advantage = (a.has('Invisible') && context.canSeeInvisibleAttacker !== true) || ['Blinded', 'Restrained', 'Stunned', 'Paralyzed', 'Petrified', 'Unconscious'].some(c => t.has(c as Condition)) || (t.has('Prone') && near);
 const disadvantage = ['Blinded', 'Poisoned', 'Prone', 'Restrained'].some(c => a.has(c as Condition)) || (a.has('Frightened') && context.fearSourceVisible === true) || (a.has('Grappled') && context.targetIsGrappler === false) || (t.has('Invisible') && context.canSeeInvisibleTarget !== true) || (t.has('Prone') && !near);
 return { advantage, disadvantage, mode: advantageMode(advantage, disadvantage) };
}
export function movementSpeed(baseFeet: number, conditions: readonly Condition[] = [], exhaustion = 0): number {
 integer(baseFeet, 0, 10000, 'speed'); const effects = conditionEffects(conditions, exhaustion);
 return effects.speedZero || effects.dead ? 0 : Math.max(0, baseFeet - effects.speedPenaltyFeet);
}
export function resolveSavingThrow(face: number, bonus: number, dc: number, ability: Ability, conditions: readonly Condition[] = []) {
 const effects = conditionEffects(conditions);
 const automaticFailure = (ability === 'str' || ability === 'dex') && effects.autoFailStrengthDexteritySaves;
 return { ...resolveSave(face, bonus, dc), success: !automaticFailure && face + bonus >= dc, automaticFailure };
}
export function resolveAbilityCheck(face: number, bonus: number, dc: number, conditions: readonly Condition[] = [], context: ConditionContext = {}) {
 const e = conditionEffects(conditions, 0, context); const automaticFailure = e.sightCheckAutoFail || e.hearingCheckAutoFail;
 return { ...resolveCheck(face, bonus, dc), success: !automaticFailure && face + bonus >= dc, automaticFailure };
}
export function initiative(rng: RNG, dexterity: number, options: { surprised?: boolean; conditions?: readonly Condition[]; exhaustion?: number; advantage?: boolean; disadvantage?: boolean } = {}) {
 const effects = conditionEffects(options.conditions ?? [], options.exhaustion ?? 0);
 const face = rollD20(rng, options.advantage || effects.initiativeAdvantage, options.disadvantage || options.surprised || effects.initiativeDisadvantage);
 return { face, total: face + modifier(dexterity) - exhaustionPenalty(options.exhaustion ?? 0) };
}
export type RestState = { hp: number; maxHp: number; hitDice: number; level: number; exhaustion: number; lastLongRestEndedAt: number | null };
export function shortRestHealing(rng: RNG, state: RestState, diceSpent: number, hitDie: number, constitution: number) {
 integer(diceSpent, 0, state.hitDice, 'spent hit dice');
 let healing = 0; for (let i = 0; i < diceSpent; i++) healing += Math.max(0, rollDie(rng, hitDie) + modifier(constitution));
 return { ...state, hp: Math.min(state.maxHp, state.hp + healing), hitDice: state.hitDice - diceSpent };
}
export function longRest(state: RestState, startedAtMinutes: number) {
 if (state.hp <= 0) throw new Error('Long Rest requires at least 1 HP');
 if (state.lastLongRestEndedAt !== null && startedAtMinutes - state.lastLongRestEndedAt < 16 * 60) throw new Error('Must wait 16 hours after the previous Long Rest');
 return { ...state, hp: state.maxHp, hitDice: state.level, exhaustion: Math.max(0, state.exhaustion - 1), lastLongRestEndedAt: startedAtMinutes + 8 * 60 };
}
export const PILOT_XP_BUDGET = { low: [50, 100, 150, 250, 500], moderate: [75, 150, 225, 375, 750], high: [100, 200, 400, 500, 1100] } as const;
export function encounterBudget(levels: readonly number[], difficulty: keyof typeof PILOT_XP_BUDGET): number {
 if (!Object.hasOwn(PILOT_XP_BUDGET, difficulty) || !levels.length) throw new RangeError('Invalid encounter budget request');
 return levels.reduce((sum, level) => sum + PILOT_XP_BUDGET[difficulty][integer(level, 1, 5, 'pilot level') - 1], 0);
}

/** Mandatory v4 encounter budget and CR policy. These builders are used by runtime and simulations. */
export type Difficulty='low'|'moderate'|'high'|'boss';
export type CombatGear={rarity:'common'|'uncommon'|'rare'|'veryRare';permanent:boolean;combat:boolean};
export function freshnessMultiplier(encountersSinceLongRest:number,difficulty:Difficulty):number{
 integer(encountersSinceLongRest,0,Number.MAX_SAFE_INTEGER,'encounters since long rest');
 if(difficulty==='boss')return encountersSinceLongRest===0?1.6:1.35;
 if(difficulty==='high')return encountersSinceLongRest===0?1.35:encountersSinceLongRest===1?1.15:1;
 if(difficulty!=='low'&&difficulty!=='moderate')throw new RangeError('Unknown difficulty');return 1;
}
export function gearPowerMultiplier(items:readonly CombatGear[]):number{
 const power={common:0,uncommon:.08,rare:.18,veryRare:.30};let multiplier=1;
 for(const item of items){if(!Object.hasOwn(power,item.rarity))throw new RangeError('Unknown item rarity');if(item.permanent&&item.combat)multiplier+=power[item.rarity];}return Math.min(1.65,multiplier);
}
export function effectiveXPBudget(level:number,partySize:number,difficulty:Difficulty,encountersSinceLongRest:number,items:readonly CombatGear[]):number{
 integer(partySize,1,4,'party size');const base=PILOT_XP_BUDGET[difficulty==='boss'?'high':difficulty];if(!base)throw new RangeError('Unknown difficulty');return base[integer(level,1,5,'pilot level')-1]*partySize*freshnessMultiplier(encountersSinceLongRest,difficulty)*gearPowerMultiplier(items);
}
export function monsterStats(cr:number,type:'standard'|'elite'|'boss'){
 if(!Number.isFinite(cr)||cr<0||cr>30)throw new RangeError('CR outside 0..30');
 if(type==='standard')return {ac:13+Math.floor(cr/2),hp:Math.ceil(18*cr+18),attackBonus:4+Math.floor(cr/2),saveDC:12+Math.floor(cr/2),dpr:7*cr+6};
 if(type==='elite')return {ac:14+Math.floor(cr/2),hp:Math.ceil(22*cr+24),attackBonus:5+Math.floor(cr/2),saveDC:13+Math.floor(cr/2),dpr:8.5*cr+7};
 if(type==='boss')return {ac:14+Math.floor(cr/2),hp:Math.ceil(26*cr+36),attackBonus:5+Math.floor(cr/2),saveDC:13+Math.floor(cr/2),dpr:9*cr+8};
 throw new RangeError('Unknown monster type');
}

/** v6 authoritative Level-Anchored Threat Budget (docs13 section5; no v4 XP/CR multiplier). */
export type ThreatHero={uncommonCount:number;rareCount:number;wandItems:number;auraItems:number};
export function levelAnchoredThreat(level:number,difficulty:Difficulty,encountersSinceLongRest:number,party:readonly ThreatHero[]){
 integer(level,1,20,'level');integer(encountersSinceLongRest,0,Number.MAX_SAFE_INTEGER,'encounters since long rest');if(!party.length||party.length>4)throw new RangeError('Party requires1..4 heroes');
 if(!['low','moderate','high','boss'].includes(difficulty))throw new RangeError('Unknown difficulty');
 const avgGear=party.reduce((sum,h)=>{for(const n of Object.values(h))integer(n,0,100,'gear count');return sum+h.uncommonCount*.05+h.rareCount*.11+h.wandItems*.06+h.auraItems*.08;},0)/party.length;
 const gearMult=Math.min(1.48,1+avgGear),tier2Dpr=level===5?9:level>=6?2.5:0;
 const heroRefDpr=(6.5+2.1*level+tier2Dpr)*gearMult,partyRefDpr=heroRefDpr*party.length;
 const heroRefHp=(10.5+6.35*level)*(1+(gearMult-1)*.25),partyDprScale=1+.58*(party.length-1);
 const freshMult=difficulty==='high'?(encountersSinceLongRest===0?1.12:encountersSinceLongRest===1?1.04:.94):difficulty==='boss'?(encountersSinceLongRest===0?1.12:.98):1;
 const freshDpr=1+(freshMult-1)*.5,baseAC=12+Math.floor(level/3),baseAtk=3+Math.floor(level/2)+(level>=5?1:0);
 const hp=Math.floor(partyRefDpr*({low:1.75,moderate:2.35,high:3.05,boss:3.35})[difficulty]*(difficulty==='high'||difficulty==='boss'?freshMult:1));
 const dpr=heroRefHp*({low:.30,moderate:.36,high:.50,boss:.45})[difficulty]*partyDprScale*(difficulty==='high'||difficulty==='boss'?freshDpr:1);
 const hasMinion=level>=2&&(difficulty==='high'||difficulty==='boss');
 const hpShare=difficulty==='boss'?.8:.75,mainShare=difficulty==='boss'?(hasMinion?.62:.78):hasMinion?.72:1;
 return {level,difficulty,gearMult,heroRefDpr,heroRefHp,partyRefDpr,partyDprScale,freshMult,freshDpr,totalHP:hp,totalDPR:dpr,mainHP:hasMinion?Math.floor(hp*hpShare):hp,mainDPR:dpr*mainShare,legendaryDPR:difficulty==='boss'?dpr*(hasMinion?.18:.22):0,minionHP:hasMinion?Math.max(difficulty==='boss'?8:6,Math.floor(hp*(difficulty==='boss'?.2:.25))):0,minionDPR:hasMinion?dpr*(difficulty==='boss'?.2:.28):0,ac:baseAC+(difficulty==='low'?0:1),attackBonus:baseAtk+(difficulty==='low'?0:1),minionAC:baseAC-1,minionAttackBonus:baseAtk,saveDC:8+baseAtk};
}
export const soloWard=(level:number,hitDie:number,partySize=1)=>{integer(level,1,20,'level');if(![6,8,10,12].includes(hitDie))throw new RangeError('Invalid hit die');return partySize===1?{tempHP:hitDie<=8?5+3*level:2+level,acBonus:hitDie<=8?1:0}:{tempHP:0,acBonus:0};};

export const WEAPON_MASTERIES=['cleave','graze','nick','push','sap','slow','topple','vex'] as const;
export type WeaponMastery=typeof WEAPON_MASTERIES[number];
export function resolveWeaponMastery(input:{mastery:WeaponMastery,hit:boolean,damage:number,abilityModifier:number,proficiency:number,targetConSave?:number,secondTargetAdjacent?:boolean,extraAttackUsed?:boolean}){
 if(!WEAPON_MASTERIES.includes(input.mastery))throw new RangeError('Unknown weapon mastery');
 const dc=8+input.abilityModifier+input.proficiency;const hit=input.hit&&input.damage>0;
 return {grazeDamage:!input.hit&&input.mastery==='graze'?Math.max(0,input.abilityModifier):0,vex:hit&&input.mastery==='vex',pushFeet:input.hit&&input.mastery==='push'?10:0,sap:input.hit&&input.mastery==='sap',slowFeet:input.hit&&input.mastery==='slow'?10:0,toppleDC:input.hit&&input.mastery==='topple'?dc:null,prone:input.hit&&input.mastery==='topple'&&input.targetConSave!==undefined&&input.targetConSave<dc,extraAttack:!input.extraAttackUsed&&(input.mastery==='nick'||(input.mastery==='cleave'&&input.hit&&input.secondTargetAdjacent))?input.mastery as 'nick'|'cleave':null};
}
