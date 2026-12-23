import {exhaustion2024,gainExhaustion2024} from '../packages/rules-engine/journey.ts';
import { doesFlyerFall2024, resolveMagicZone2024, resolveThinIce2024, getTrapSeverityByLevel2024,computeJumpDistances2024 } from '../engine/world_physics_environment_v14.ts';
import { getCoverBonus2024, getFallingDamageDiceCount2024, resolveSuffocationTick2024 } from '../engine/dnd2024_core_mechanics_v13.ts';
/** v6 world rules. Pure, serializable transitions: callers persist returned state once.
 * RNG follows rules-engine: (min, max) => an inclusive integer. Save/check inputs are
 * final totals (including proficiency, conditions and exhaustion), never natural dice.
 * Renown thresholds, camp bonuses and chase complications are setting-owned data.
 */
export type WorldRng = (min: number, max: number) => number;
export const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'] as const;
export type WorldDamageType = typeof DAMAGE_TYPES[number];
export type ZoneModifier = 'emp_antimagic' | 'vacuum' | 'toxic_fog' | 'wild_magic_surge';
export type ElementalRuleId = 'cold-wet' | 'lightning-conductor' | 'fire-fuel';
export interface IElementalRule { id: ElementalRuleId }
export interface IWorldPhysicsProfile {
 gravityG: number;
 magicTechMode: 'high_magic' | 'low_magic' | 'cyberware' | 'psionics' | 'anomaly_wasteland';
 resourceFuelName: string;
 damageTypeAliases: Record<WorldDamageType, string>;
 elementalInteractions: readonly IElementalRule[];
 zoneModifiers: readonly ZoneModifier[];
}
export interface DamageDice { count: number; faces: number; type: WorldDamageType }
function finite(value: number, minimum: number, name: string): number {
 if (!Number.isFinite(value) || value < minimum) throw new RangeError(`${name} must be finite and >= ${minimum}`);
 return value;
}
function integer(value: number, minimum: number, maximum: number, name: string): number {
 if (!Number.isInteger(value) || value < minimum || value > maximum) throw new RangeError(`${name} must be an integer in ${minimum}..${maximum}`);
 return value;
}
function checkTotal(value: number, name: string): number {
 if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
 return value;
}
function roll(rng: WorldRng, count: number, faces: number): number {
 let total = 0;
 for (let i = 0; i < count; i++) total += integer(rng(1, faces), 1, faces, 'die');
 return total;
}
export function createWorldPhysicsProfile(overrides: Partial<IWorldPhysicsProfile> = {}): IWorldPhysicsProfile {
 const profile: IWorldPhysicsProfile = {
  gravityG: 1, magicTechMode: 'high_magic', resourceFuelName: 'Spell Slots',
  damageTypeAliases: Object.fromEntries(DAMAGE_TYPES.map(type => [type, type])) as Record<WorldDamageType, string>,
  elementalInteractions: [{ id: 'cold-wet' }, { id: 'lightning-conductor' }, { id: 'fire-fuel' }],
  zoneModifiers: [], ...overrides,
 };
 validateProfile(profile);
 return { ...profile, damageTypeAliases: { ...profile.damageTypeAliases }, elementalInteractions: profile.elementalInteractions.map(rule => ({ ...rule })), zoneModifiers: [...profile.zoneModifiers] };
}
function validateProfile(profile: IWorldPhysicsProfile): void {
 finite(profile.gravityG, 0, 'gravityG');
 if (!profile.resourceFuelName.trim()) throw new RangeError('resourceFuelName must not be empty');
 for (const type of DAMAGE_TYPES) if (!profile.damageTypeAliases[type]?.trim()) throw new RangeError(`Missing damage alias: ${type}`);
 for (const rule of profile.elementalInteractions) if (!['cold-wet', 'lightning-conductor', 'fire-fuel'].includes(rule.id)) throw new RangeError('Unknown elemental rule');
}
export interface ElementalTarget {
 damageType: WorldDamageType; wet?: boolean; onWater?: boolean; metalArmor?: boolean;
 oil?: boolean; gas?: boolean; dryWood?: boolean; conSaveTotal?: number;
 /** Scene supplies its CON DC; v6 does not define a universal cold interaction DC. */
 coldSaveDC?: number;
 /** Select the v6 alternate attack advantage instead of the bonus die. */
 lightningMode?: 'bonus-damage' | 'advantage';
}
export interface ElementalResult {
 difficultTerrain: boolean; speedPenaltyFeet: number; speedPenaltyDuration: 'until-end-of-next-turn' | null;
 saveRequired: { ability: 'con'; dc: number | null } | null;
 extraDamageDice: DamageDice[]; attackAdvantage: boolean; ignites: boolean;
}
export function resolveElementalInteraction(profile: IWorldPhysicsProfile, target: ElementalTarget): ElementalResult {
 validateProfile(profile);
 const result: ElementalResult = { difficultTerrain: false, speedPenaltyFeet: 0, speedPenaltyDuration: null, saveRequired: null, extraDamageDice: [], attackAdvantage: false, ignites: false };
 const has = (id: ElementalRuleId) => profile.elementalInteractions.some(rule => rule.id === id);
 if (target.damageType === 'cold' && (target.wet || target.onWater) && has('cold-wet')) {
  result.difficultTerrain = true;
  const dc = target.coldSaveDC === undefined ? null : finite(target.coldSaveDC, 0, 'coldSaveDC');
  if (target.conSaveTotal !== undefined) checkTotal(target.conSaveTotal, 'conSaveTotal');
  if (dc === null || target.conSaveTotal === undefined) result.saveRequired = { ability: 'con', dc };
  else if (target.conSaveTotal < dc) { result.speedPenaltyFeet = 10; result.speedPenaltyDuration = 'until-end-of-next-turn'; }
 }
 if (target.damageType === 'lightning' && (target.wet || target.onWater || target.metalArmor) && has('lightning-conductor')) {
  if (target.lightningMode === 'advantage' && target.metalArmor && target.onWater) result.attackAdvantage = true;
  else result.extraDamageDice.push({ count: 1, faces: 4, type: 'lightning' });
 }
 if (target.damageType === 'fire' && (target.oil || target.gas || target.dryWood) && has('fire-fuel')) result.ignites = true;
 return result;
}
export function burningStartOfTurn(burning: boolean, rng: WorldRng): { damage: number; type: 'fire' } {
 return { damage: burning ? roll(rng, 1, 4) : 0, type: 'fire' };
}
/** Extinguishing consumes the character's Action; the reducer owns action economy. */
export function extinguishBurning(burning: boolean, actionAvailable: boolean): { burning: boolean; actionSpent: boolean } {
 if (burning && !actionAvailable) throw new Error('Extinguishing requires an Action');
 return { burning: false, actionSpent: burning };
}
export function canSpendWorldResource(profile: IWorldPhysicsProfile, resource: 'spell-slot' | 'magic-charge' | 'cyber-charge' | 'kinetic'): boolean {
 return resource === 'kinetic' || !profile.zoneModifiers.includes('emp_antimagic');
}
export function resolvePush(profile: IWorldPhysicsProfile, input: { baseFeet?: number; kind: 'push' | 'force' | 'thunder'; acrobaticsTotal?: number }) {
 validateProfile(profile);
 const base = finite(input.baseFeet ?? 10, 0, 'baseFeet');
 if (input.acrobaticsTotal !== undefined) checkTotal(input.acrobaticsTotal, 'acrobaticsTotal');
 const zeroG = profile.gravityG === 0;
 const anchored = zeroG && input.acrobaticsTotal !== undefined && input.acrobaticsTotal >= 12;
 return { distanceFeet: zeroG && !anchored ? base * 2 : base, drifting: zeroG && !anchored, anchorCheckDC: zeroG && !anchored ? 12 : null };
}
export interface JumpInput {
 strengthScore:number;kind:'long'|'high';runUpFeet:number;characterHeightFeet?:number;
}
/** PHB2024 High/Long Jump. Numeric compatibility means the actual Strength
 * score for a running Long Jump, not an arbitrary supplied base distance. */
export function jumpDistance(profile:IWorldPhysicsProfile,input:JumpInput|number):number {
 validateProfile(profile);
 const jump=typeof input==='number'?{strengthScore:input,kind:'long' as const,runUpFeet:10}:input;
 integer(jump.strengthScore,1,30,'Strength score');finite(jump.runUpFeet,0,'run-up');
 if(!['long','high'].includes(jump.kind))throw new RangeError('Unknown jump kind');
 const distances=computeJumpDistances2024(jump.strengthScore,Math.floor((jump.strengthScore-10)/2),jump.runUpFeet>=10);
 return (jump.kind==='long'?distances.longJumpFeet:distances.highJumpFeet)*(profile.gravityG>=1.5?0.5:1);
}
export function resolveJump(profile:IWorldPhysicsProfile,input:JumpInput&{distanceFeet:number;movementAvailableFeet:number}){
 const maximumFeet=jumpDistance(profile,input),distanceFeet=finite(input.distanceFeet,0,'jump distance');
 const movementCostFeet=input.runUpFeet+distanceFeet;finite(input.movementAvailableFeet,0,'available movement');
 if(distanceFeet>maximumFeet)throw new RangeError('Jump exceeds Strength limit');
 if(movementCostFeet>input.movementAvailableFeet)throw new RangeError('Insufficient movement for run-up and jump');
 if(input.characterHeightFeet!==undefined)finite(input.characterHeightFeet,0,'character height');
 return {maximumFeet,distanceFeet,movementCostFeet,reachFeet:input.kind==='high'&&input.characterHeightFeet!==undefined?distanceFeet+input.characterHeightFeet*1.5:null};
}
export function resolveFalling(profile: IWorldPhysicsProfile, heightFeet: number, rng: WorldRng) {
 validateProfile(profile);
 finite(heightFeet, 0, 'heightFeet');
 const dice = profile.gravityG === 0 ? 0 : getFallingDamageDiceCount2024(heightFeet);
 const damage = Math.floor(roll(rng, dice, 6) * (profile.gravityG >= 1.5 ? 1.5 : 1));
 return { dice, damage, type: 'bludgeoning' as const, prone: damage > 0 };
}
/** SRD5.2 p182: any liquid allows an optional Reaction check, not a save.
 * No generic deep-water reduction or falling speed is specified by that rule.
 * Input is an already chosen/resolved Reaction, never an automatic expenditure. */
export function resolveFallingInLiquid(profile:IWorldPhysicsProfile,input:{heightFeet:number;reaction?:{available:boolean;chosen:boolean;skill:'athletics'|'acrobatics';checkTotal:number}},rng:WorldRng){
 const reaction=input.reaction;
 if(reaction){
  if(!['athletics','acrobatics'].includes(reaction.skill))throw new RangeError('Liquid fall requires Athletics or Acrobatics');
  checkTotal(reaction.checkTotal,'liquid entry check');
  if(reaction.chosen&&!reaction.available)throw new RangeError('Liquid entry Reaction unavailable');
 }
 const falling=resolveFalling(profile,input.heightFeet,rng),reactionSpent=!!reaction?.chosen&&!!reaction.available;
 const damage=reactionSpent&&reaction!.checkTotal>=15?Math.floor(falling.damage/2):falling.damage;
 return {...falling,damage,prone:damage>0,reactionSpent};
}
export type Cover = 'none' | 'half' | 'three-quarters' | 'total';
export function coverEffects(cover: Cover) {
 const mapping={none:'None',half:'Half','three-quarters':'ThreeQuarters',total:'Total'} as const;
 if(!Object.hasOwn(mapping,cover))throw new RangeError('Unknown cover');
 const result=getCoverBonus2024(mapping[cover]);
 return { armorClassBonus: result.acBonus, dexteritySaveBonus: result.dexSaveBonus, directlyTargetable: result.directTargetAllowed };
}
export interface WorldTrap {
 id: string; severity: 'nuisance' | 'deadly'; detectDC: number; disarmDC: number;
 trigger: string; resets: boolean; armed: boolean; detected: boolean;
 disarmSkills: readonly ('thieves-tools' | 'arcana' | 'tech')[];
 /** v6 specifies 1d10 nuisance or 2d10..4d10 deadly; scene owns its tier choice. */
 damageDice: number; status?: string;
 /** Explicit character level selects docs/21 tier dice; absent retains the v6 scene contract. */
 level?: number;
}
function validateTrap(trap: WorldTrap): void {
 finite(trap.detectDC, 0, 'detectDC'); finite(trap.disarmDC, 0, 'disarmDC');
 if (trap.level !== undefined) {
  const tier = trapSeverityForLevel(trap.level);
  const expected = Number((trap.severity === 'nuisance' ? tier.nuisanceDice : tier.deadlyDice).split('d')[0]);
  integer(trap.damageDice, expected, expected, 'damageDice');
 } else integer(trap.damageDice, trap.severity === 'nuisance' ? 0 : 2, trap.severity === 'nuisance' ? 1 : 4, 'damageDice');
 if (trap.damageDice === 0 && !trap.status) throw new Error('A status-only nuisance trap requires a status');
}
export function detectTrap(trap: WorldTrap, passivePerception: number): WorldTrap {
 validateTrap(trap); checkTotal(passivePerception, 'passivePerception');
 return { ...trap, detected: trap.detected || passivePerception >= trap.detectDC };
}
export function disarmTrap(trap: WorldTrap, skill: WorldTrap['disarmSkills'][number], check: number) {
 validateTrap(trap); checkTotal(check, 'disarm check');
 if (!trap.armed || !trap.detected || !trap.disarmSkills.includes(skill)) return { trap: { ...trap }, success: false, attempted: false };
 const success = check >= trap.disarmDC;
 return { trap: { ...trap, armed: !success }, success, attempted: true };
}
export type TrapDefense=
 |{kind:'save';ability:'str'|'dex'|'con'|'int'|'wis'|'cha';dc:number;total:number;successDamage:'none'|'half';evasion?:boolean;incapacitated?:boolean}
 |{kind:'attack';face:number;bonus:number;armorClass:number};
/** Resolve the authored defense, not a universal save-for-half invented for all
 * traps. Evasion applies only to Dexterity-save-for-half effects (SRD5.2 p63). */
export function trapDefenseDamage(rawDamage:number,defense:TrapDefense){
 finite(rawDamage,0,'trap damage');
 if(defense.kind==='attack'){
  integer(defense.face,1,20,'trap attack d20');checkTotal(defense.bonus,'trap attack bonus');finite(defense.armorClass,0,'target Armor Class');
  const hit=defense.face===20||defense.face!==1&&defense.face+defense.bonus>=defense.armorClass;
  return {damage:hit?rawDamage:0,hit,saved:null,critical:defense.face===20};
 }
 checkTotal(defense.total,'trap save total');finite(defense.dc,0,'trap save DC');
 if(!['none','half'].includes(defense.successDamage))throw new RangeError('Trap needs its authored success effect');
 const saved=defense.total>=defense.dc,evasion=defense.evasion&&!defense.incapacitated&&defense.ability==='dex'&&defense.successDamage==='half';
 const damage=evasion?saved?0:Math.floor(rawDamage/2):saved?defense.successDamage==='half'?Math.floor(rawDamage/2):0:rawDamage;
 return {damage,hit:!saved,saved,critical:false};
}
/** Without defense this is the legacy raw-damage roller used only AFTER a
 * live caller has already resolved its save. A supplied defense is resolved
 * here before drawing damage; it never silently defaults to save-for-half. */
export function triggerTrap(trap: WorldTrap, trigger: string, rng: WorldRng,defense?:TrapDefense) {
 validateTrap(trap);
 const triggered = trap.armed && trap.trigger === trigger;
 if(defense&&triggered){
  const admission=trapDefenseDamage(0,defense),avoids=defense.kind==='attack'?!admission.hit:admission.saved&&(defense.successDamage==='none'||defense.ability==='dex'&&defense.evasion&&!defense.incapacitated);
  const rawDamage=avoids?0:roll(rng,trap.damageDice*(admission.critical?2:1),10);
  const result=trapDefenseDamage(rawDamage,defense);
  return {trap:{...trap,armed:trap.resets},triggered,damage:result.damage,status:result.hit?trap.status??null:null};
 }
 return { trap: { ...trap, armed: triggered ? trap.resets : trap.armed }, triggered, damage: triggered ? roll(rng, trap.damageDice, 10) : 0, status: triggered ? trap.status ?? null : null };
}
export type EnvironmentalHazard = 'extreme-cold' | 'extreme-heat' | 'toxic-fog' | 'suffocation';
export function exhaustionEffects(level: number, baseSpeedFeet = 30) {
 integer(level, 0, 6, 'exhaustion'); finite(baseSpeedFeet, 0, 'baseSpeedFeet');
 const {d20Modifier,speedPenaltyFeet,dead}=exhaustion2024(level,0);
 return { d20Penalty: Math.abs(d20Modifier), speedPenaltyFeet, speedFeet: dead ? 0 : Math.max(0,baseSpeedFeet-speedPenaltyFeet), dead };
}
/** Exposure cadence and save DC belong to the scene; apply one failed exposure once. */
export function resolveHazardExposure(hazard: EnvironmentalHazard, input: { exhaustion: number; saveTotal: number; saveDC: number; immune?: boolean; levels?: number }) {
 integer(input.exhaustion, 0, 6, 'exhaustion'); checkTotal(input.saveTotal, 'saveTotal'); finite(input.saveDC, 0, 'saveDC');
 const levels = integer(input.levels ?? 1, 1, 6, 'hazard levels');
 const failed = !input.immune && input.saveTotal < input.saveDC;
 const exhaustion = gainExhaustion2024(input.exhaustion, failed ? levels : 0, 0).level;
 return { hazard, failed, exhaustion, ...exhaustionEffects(exhaustion) };
}
/** Pure zone projection: EMP gates spending; other zones drive scene exposure/events. */
export function zoneEffects(profile: IWorldPhysicsProfile) {
 return { resourceSpendingBlocked: profile.zoneModifiers.includes('emp_antimagic'), hazards: [
  ...(profile.zoneModifiers.includes('vacuum') ? ['suffocation' as const] : []),
  ...(profile.zoneModifiers.includes('toxic_fog') ? ['toxic-fog' as const] : []),
 ], wildMagicSurge: profile.zoneModifiers.includes('wild_magic_surge') };
}
export interface ChaseState { distanceFeet: number; dashesUsed: number; exhaustion: number }
export interface ChaseComplication { min: number; max: number; id: string; movementPenaltyFeet: number }
export interface ChaseStepInput {
 runnerMovementFeet: number; pursuerMovementFeet: number; dash: boolean; constitutionModifier: number;
 /** Required after all free dashes. Already includes exhaustion penalties. */
 conSaveTotal?: number;
 /** Optional setting-owned complete or partial d20 table; misses mean no complication. */
 complications?: readonly ChaseComplication[];
 complicationFace?: number;
}
export function chaseStep(state: ChaseState, input: ChaseStepInput) {
 finite(state.distanceFeet, 0, 'distanceFeet'); if (state.distanceFeet > 120) throw new RangeError('distanceFeet exceeds 120');
 integer(state.dashesUsed, 0, Number.MAX_SAFE_INTEGER - 1, 'dashesUsed'); integer(state.exhaustion, 0, 6, 'exhaustion');
 const freeDashes = Math.max(0, 3 + integer(input.constitutionModifier, -5, 10, 'constitutionModifier'));
 const movement = finite(input.runnerMovementFeet, 0, 'runnerMovementFeet');
 const pursuit = finite(input.pursuerMovementFeet, 0, 'pursuerMovementFeet');
 if (state.distanceFeet === 0 || state.distanceFeet === 120 || state.exhaustion === 6) return { ...state, status: state.exhaustion === 6 ? 'dead' as const : state.distanceFeet === 0 ? 'caught' as const : 'escaped' as const, freeDashes, complicationId: null };
 let exhaustion = state.exhaustion;
 if (input.dash && state.dashesUsed >= freeDashes) {
  if (input.conSaveTotal === undefined) throw new Error('CON save DC 10 required for this Dash');
  if (checkTotal(input.conSaveTotal, 'conSaveTotal') < 10) exhaustion = gainExhaustion2024(exhaustion, 1, 0).level;
 }
 const face = input.complicationFace === undefined ? null : integer(input.complicationFace, 1, 20, 'complicationFace');
 const table = input.complications ?? [];
 for (const entry of table) { integer(entry.min, 1, 20, 'complication min'); integer(entry.max, entry.min, 20, 'complication max'); finite(entry.movementPenaltyFeet, 0, 'movementPenaltyFeet'); }
 for (let i = 0; i < table.length; i++) for (let j = i + 1; j < table.length; j++) if (table[i].min <= table[j].max && table[j].min <= table[i].max) throw new Error('Overlapping chase complications');
 const complication = face === null ? undefined : table.find(entry => face >= entry.min && face <= entry.max);
 const distanceFeet = exhaustion === 6 ? state.distanceFeet : Math.min(120, Math.max(0, state.distanceFeet + Math.max(0, movement * (input.dash ? 2 : 1) - (complication?.movementPenaltyFeet ?? 0)) - pursuit));
 return { distanceFeet, dashesUsed: state.dashesUsed + Number(input.dash), exhaustion, freeDashes, complicationId: complication?.id ?? null, status: exhaustion === 6 ? 'dead' as const : distanceFeet === 0 ? 'caught' as const : distanceFeet === 120 ? 'escaped' as const : 'ongoing' as const };
}
export type RenownBenefit = 'safe-shelter' | 'merchant-discount' | 'sidekick' | 'unique-quest';
export interface RenownUnlock { at: number; benefit: RenownBenefit; value?: number }
export function changeRenown(current: number, change: number): number {
 integer(current, 0, 10, 'renown'); integer(change, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'renown change');
 return Math.max(0, Math.min(10, current + change));
}
export function renownBenefits(renown: number, policy: readonly RenownUnlock[]): RenownUnlock[] {
 integer(renown, 0, 10, 'renown');
 for (const unlock of policy) { integer(unlock.at, 0, 10, 'renown threshold'); if (unlock.value !== undefined) finite(unlock.value, 0, 'benefit value'); }
 return policy.filter(unlock => renown >= unlock.at).map(unlock => ({ ...unlock }));
}
export interface CampUpgrade { id: string; facility: 'forge' | 'alchemy-table' | 'info-terminal'; active: boolean; bonuses: Readonly<Record<string, number>> }
/** Call only after a completed legal Long Rest. Rest ID prevents duplicate application. */
export function campLongRestBenefits(upgrades: readonly CampUpgrade[], input: { restId: string; lastAppliedRestId: string | null }) {
 if (!input.restId.trim()) throw new Error('restId must not be empty');
 const bonuses: Record<string, number> = {};
 if (input.restId === input.lastAppliedRestId) return { bonuses, appliedRestId: input.restId, applied: false };
 const seen = new Set<string>();
 for (const upgrade of upgrades) {
  if (seen.has(upgrade.id)) throw new Error('Duplicate camp upgrade');
  seen.add(upgrade.id);
  for (const [name, amount] of Object.entries(upgrade.bonuses)) {
   finite(amount, 0, 'camp bonus');
   if (upgrade.active) bonuses[name] = (Object.hasOwn(bonuses, name) ? bonuses[name] : 0) + amount;
  }
 }
 return { bonuses, appliedRestId: input.restId, applied: true };
}

/** SRD5.2 p189. Holding breath is distinct from choking/already-expired breath. */
export function breathCapacityRounds(constitutionModifier:number):number {
 integer(constitutionModifier,-5,10,'Constitution modifier');
 return Math.max(5,(1+constitutionModifier)*10);
}
export {breathCapacityRounds as breathHoldRounds2024};

/** Adapter for archived trap reports. At a live table supply the natural face
 * for attacks. An old recorded total alone cannot reveal a natural 1 or 20. */
export function resolveTrapDefense2024(input:{
 mode:'save'|'attack';saveAbility?:Extract<TrapDefense,{kind:'save'}>['ability'];
 dcOrAc:number;rollTotal:number;rawDamage:number;face?:number;
 halfOnSaveSuccess?:boolean;evasion?:boolean;incapacitated?:boolean;
}){
 const {mode,saveAbility,dcOrAc,rollTotal,rawDamage,face}=input;
 checkTotal(rollTotal,'trap roll total');finite(dcOrAc,0,'trap DC or AC');finite(rawDamage,0,'raw damage');
 if(mode==='attack'){
  if(face===undefined){
   const hit=rollTotal>=dcOrAc;
   return {hit,saved:null,damage:hit?rawDamage:0,critical:null};
  }
  return trapDefenseDamage(rawDamage,{kind:'attack',face,bonus:rollTotal-face,armorClass:dcOrAc});
 }
 if(mode!=='save'||!saveAbility||!['str','dex','con','int','wis','cha'].includes(saveAbility))throw new RangeError('Trap save ability required');
 return trapDefenseDamage(rawDamage,{kind:'save',ability:saveAbility,total:rollTotal,dc:dcOrAc,
  successDamage:input.halfOnSaveSuccess===false?'none':'half',evasion:input.evasion,incapacitated:input.incapacitated});
}
/** One end-of-turn tick. The one-argument call explicitly means breath has
 * already run out; passing the remaining timer preserves the holding phase. */
export function suffocationEndOfTurn(exhaustion:number,breathRoundsRemaining?:number) {
 integer(exhaustion,0,6,'exhaustion');
 if(breathRoundsRemaining!==undefined){
  integer(breathRoundsRemaining,0,110,'breath rounds remaining');
  if(breathRoundsRemaining>0)return {exhaustion,...exhaustionEffects(exhaustion),breathRoundsRemaining:breathRoundsRemaining-1,suffocating:breathRoundsRemaining===1};
 }
 const result=resolveSuffocationTick2024(exhaustion);
 return {exhaustion:result.newExhaustion,...exhaustionEffects(result.newExhaustion),...(breathRoundsRemaining!==undefined?{breathRoundsRemaining:0,suffocating:true}:{})};
}

/** v14 zone resolution; dead magic takes precedence over wild magic. RNG is owned by the caller. */
export function magicZoneEffects(profile: IWorldPhysicsProfile, input: { expendedSpellSlot: boolean; d20Roll?: number }) {
 validateProfile(profile);
 const zone = profile.zoneModifiers.includes('emp_antimagic') ? 'DeadMagic' : profile.zoneModifiers.includes('wild_magic_surge') ? 'WildMagic' : 'Normal';
 if (input.d20Roll !== undefined) integer(input.d20Roll, 1, 20, 'd20Roll');
 if (zone === 'WildMagic' && input.expendedSpellSlot && input.d20Roll === undefined) throw new Error('Wild magic slot expenditure requires d20Roll');
 return resolveMagicZone2024(zone, input.expendedSpellSlot, input.d20Roll ?? 1);
}
export function flightEffects(input: { flying: boolean; prone: boolean; speedFeet: number; hover?: boolean; incapacitated?: boolean; magicalFlight?: boolean }) {
 finite(input.speedFeet, 0, 'speedFeet');
 return { falls: input.flying && doesFlyerFall2024(input.prone || !!input.incapacitated, input.speedFeet === 0, !!input.hover) };
}
/** The scene retains the rolled ice tolerance; checking weight never rerolls it. */
export function thinIceEffects(input: { totalWeightLb: number; toleranceLb: number }) {
 finite(input.totalWeightLb, 0, 'totalWeightLb'); finite(input.toleranceLb, 0, 'toleranceLb');
 return { breaks: resolveThinIce2024(input.totalWeightLb, input.toleranceLb) };
}
export function trapSeverityForLevel(level: number) {
 integer(level, 1, 20, 'level');
 return getTrapSeverityByLevel2024(level);
}
