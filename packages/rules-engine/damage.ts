/** v8 RL-02 domain transitions. Callers persist the complete returned target atomically. */
import { getConcentrationDC2024, resolveFinalDamage2024, deathSave, resolveAttack, rollDie, type Condition, type DeathState, type RNG } from './index.ts';

export const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'] as const;
export type DamageType = typeof DAMAGE_TYPES[number];
export interface DamageComponent { type: DamageType; amount: number }
export interface DamageDefense {
 immunities?: readonly DamageType[]; resistances?: readonly DamageType[]; vulnerabilities?: readonly DamageType[];
 /** One resolved reduction per damage type, before saves, resistance and vulnerability. */
 flatReductions?: Partial<Record<DamageType, number>>;
 flatModifiers?: Partial<Record<DamageType, number>>;
}
export interface DamageTarget {
 hp: number; maxHp: number; tempHP: number; level: number; partySize: number;
 death?: DeathState; stable?: boolean; dead?: boolean; concentrating?: boolean;
}
export interface ResolvedDamageTarget extends DamageTarget {
 death: DeathState; stable: boolean; dead: boolean; concentrating: boolean;
}
const MAX = Number.MAX_SAFE_INTEGER;
function integer(value: number, name: string, min = 0, max = MAX): number {
 if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`${name} must be an integer in ${min}..${max}`);
 return value;
}
function damageType(type: DamageType): void { if (!DAMAGE_TYPES.includes(type)) throw new RangeError(`Unknown damage type: ${type}`); }
function targetState(target: DamageTarget): ResolvedDamageTarget {
 integer(target.maxHp, 'maxHp', 1); integer(target.hp, 'hp', 0, target.maxHp); integer(target.tempHP, 'tempHP');
 integer(target.level, 'level', 1, 20); integer(target.partySize, 'partySize', 1, 4);
 const death = { ...target.death ?? { success: 0, failure: 0 } };
 integer(death.success, 'death successes', 0, 3); integer(death.failure, 'death failures', 0, 3);
 const dead = target.dead === true || death.failure === 3;
 const stable = !dead && target.hp === 0 && (target.stable === true || death.success === 3);
 if (target.hp > 0 && (dead || target.stable || death.success || death.failure)) throw new RangeError('Living HP requires cleared death state');
 return { ...target, death, dead, stable, concentrating: target.hp > 0 && !dead && !!target.concentrating };
}
export function grantTemporaryHP(current: number, offered: number, choice: 'keep' | 'replace' | 'larger' = 'larger'): number {
 integer(current, 'temporary HP'); integer(offered, 'offered temporary HP');
 if (!['keep', 'replace', 'larger'].includes(choice)) throw new RangeError('Unknown temporary HP choice');
 return choice === 'keep' ? current : choice === 'replace' ? offered : Math.max(current, offered);
}

export interface DamageInput {
 /** Opt in to RAW instant death at every level and party size; absent retains legacy protection. */
 strictDnd2024?: boolean;
 target: DamageTarget; components: readonly DamageComponent[]; defenses?: DamageDefense; critical?: boolean;
 saveForHalfSucceeded?: boolean; evasion?: boolean;
 /** v8 doc15: raw damage below this object threshold is ignored. */
 damageThreshold?: number;
 /** Final CON save total including all applicable bonuses and exhaustion. */
 concentrationSaveTotal?: number;
}
export function applyDamage(input: DamageInput) {
 const target = targetState(input.target), beforeHP = target.hp;
 const defenses = input.defenses ?? {};
 for (const list of [defenses.immunities, defenses.resistances, defenses.vulnerabilities]) for (const type of list ?? []) damageType(type);
 for (const [type, reduction] of Object.entries(defenses.flatReductions ?? {})) { damageType(type as DamageType); integer(reduction, 'flat reduction'); }
 for (const [type, modifier] of Object.entries(defenses.flatModifiers ?? {})) { damageType(type as DamageType); integer(modifier, 'flat modifier', -MAX); }
 const grouped = new Map<DamageType, number>();
 let rawDamage = 0;
 for (const component of input.components) {
  damageType(component.type); integer(component.amount, 'damage amount');
  rawDamage = integer(rawDamage + component.amount, 'total raw damage');
  grouped.set(component.type, integer((grouped.get(component.type) ?? 0) + component.amount, 'typed raw damage'));
 }
 const belowThreshold = rawDamage < integer(input.damageThreshold ?? 0, 'damage threshold');
 const byType = [...grouped].map(([type, amount]) => {
  const immune = defenses.immunities?.includes(type) ?? false;
  const damage = belowThreshold || target.dead ? 0 : resolveFinalDamage2024({ rawDamage: amount, immune,
   flatReduction: defenses.flatReductions?.[type], flatModifier: defenses.flatModifiers?.[type],
   saveForHalfSucceeded: input.saveForHalfSucceeded, evasion: input.evasion,
   vulnerable: defenses.vulnerabilities?.includes(type), resistant: defenses.resistances?.includes(type) });
  return { type, rawDamage: amount, damage, immune };
 });
 const damage = byType.reduce((sum, part) => integer(sum + part.damage, 'total damage'), 0);
 const absorbed = Math.min(target.tempHP, damage);
 target.tempHP -= absorbed;
 const hpDamage = damage - absorbed;
 const overflow = Math.max(0, hpDamage - beforeHP);
 target.hp = Math.max(0, beforeHP - hpDamage);
 // Protection covers falling to zero; damage to an already dying target uses full final damage.
 const instantDeath = damage > 0 && (beforeHP === 0 ? damage >= target.maxHp : target.hp === 0 && overflow >= target.maxHp && (input.strictDnd2024 === true || target.partySize > 1 && target.level > 2));
 if (instantDeath) { target.dead = true; target.stable = false; target.death.failure = 3; }
 else if (damage > 0 && beforeHP === 0 && !target.dead) {
  if (target.stable) target.death = { success: 0, failure: 0 };
  target.stable = false;
  target.death.failure = Math.min(3, target.death.failure + (input.critical ? 2 : 1));
  target.dead = target.death.failure === 3;
 } else if (beforeHP > 0 && target.hp === 0) { target.death = { success: 0, failure: 0 }; target.stable = false; }
 if (input.concentrationSaveTotal !== undefined) integer(input.concentrationSaveTotal, 'CON save total', -MAX);
 const wasConcentrating = target.concentrating;
 const concentrationRequired = wasConcentrating && damage > 0 && target.hp > 0 && !target.dead;
 const dc = concentrationRequired ? getConcentrationDC2024(damage) : null;
 const maintained = !wasConcentrating ? null : target.hp === 0 || target.dead ? false : !concentrationRequired ? true : input.concentrationSaveTotal === undefined ? null : input.concentrationSaveTotal >= dc!;
 if (target.hp === 0 || target.dead || maintained === false) target.concentrating = false;
 return { target, bloodied: target.hp > 0 && target.hp <= Math.floor(target.maxHp / 2), rawDamage, byType, belowThreshold, damage, absorbed, hpDamage, overflow, instantDeath,
  unconscious: target.hp === 0 && !target.dead, deathSavesRequired: target.hp === 0 && !target.stable && !target.dead,
  concentration: { required: concentrationRequired, dc, maintained, ended: wasConcentrating && !target.concentrating } };
}
export const resolveDamagePipeline = applyDamage;

export interface AttackDamageDice { type: DamageType; count: number; sides: 4 | 6 | 8 | 10 | 12 | 20 | 100; bonus?: number }
export function resolveAttackDamage(input: Omit<DamageInput, 'components' | 'critical'> & {
 face: number; attackBonus: number; ac: number; targetConditions?: readonly Condition[]; distanceFeet?: number; totalCover?: boolean;
 dice: readonly AttackDamageDice[];
}, rng: RNG) {
 integer(input.attackBonus, 'attack bonus', -MAX); integer(input.ac, 'AC');
 if (input.distanceFeet !== undefined) integer(input.distanceFeet, 'distance', 0);
 const attack = resolveAttack(input.face, input.attackBonus, input.ac, input);
 // Validate the complete attack before consuming any dice, including on a miss.
 for (const die of input.dice) { damageType(die.type); integer(die.count, 'dice count', 0, 1000); integer(die.bonus ?? 0, 'damage bonus', -MAX); if (![4, 6, 8, 10, 12, 20, 100].includes(die.sides)) throw new RangeError('Unsupported damage die'); }
 const rolls = attack.hit ? input.dice.map(die => {
  const faces = Array.from({ length: die.count * (attack.critical ? 2 : 1) }, () => rollDie(rng, die.sides));
  const amount = Math.max(0, integer(faces.reduce((sum, face) => sum + face, 0) + (die.bonus ?? 0), 'rolled damage', -MAX));
  return { type: die.type, faces, bonus: die.bonus ?? 0, amount };
 }) : [];
 return { attack, rolls, ...applyDamage({ ...input, components: rolls, critical: attack.critical }) };
}

export function resolveDeathSavingThrow(input: { target: DamageTarget; face?: number; exhaustion?: number }) {
 const target = targetState(input.target);
 const required = target.hp === 0 && !target.dead && !target.stable;
 if (!required) return { target, required, revived: false };
 if (input.face === undefined) throw new Error('Dying target requires a death-save d20 face');
 const result = deathSave(input.face, target.death, input.exhaustion ?? 0);
 target.death = { success: result.success, failure: result.failure }; target.stable = result.stable; target.dead = result.dead;
 if (result.revived) { target.hp = 1; target.death = { success: 0, failure: 0 }; }
 return { target, required, revived: result.revived };
}
