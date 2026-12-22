/** Pure v10 doc18 transitions. Callers supply rolls/content and persist results atomically. */
export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'very_rare' | 'legendary';
export type MerchantAttitude = 'friendly' | 'indifferent' | 'hostile';
export type CheckMode = 'normal' | 'advantage' | 'disadvantage';
export interface WorldCheck { faces: readonly number[]; modifier: number; mode: CheckMode }
const MAX = Number.MAX_SAFE_INTEGER;
function finite(value: number, name: string, min = -MAX, max = MAX): number {
 if (!Number.isFinite(value) || value < min || value > max) throw new RangeError(`${name}: out of range`);
 return value;
}
function integer(value: number, name: string, min = 0, max = MAX): number {
 finite(value, name, min, max);
 if (!Number.isSafeInteger(value)) throw new RangeError(`${name}: integer required`);
 return value;
}
function attitude(value: MerchantAttitude): void {
 if (!['friendly', 'indifferent', 'hostile'].includes(value)) throw new RangeError('Unknown merchant attitude');
}
export function resolveWorldCheck(check: WorldCheck) {
 if (!['normal', 'advantage', 'disadvantage'].includes(check.mode)) throw new RangeError('Unknown check mode');
 if (check.faces.length !== (check.mode === 'normal' ? 1 : 2)) throw new RangeError('Wrong number of d20 faces');
 check.faces.forEach(face => integer(face, 'd20 face', 1, 20)); integer(check.modifier, 'check modifier', -MAX);
 const face = check.mode === 'disadvantage' ? Math.min(...check.faces) : Math.max(...check.faces);
 return { face, total: integer(face + check.modifier, 'check total', -MAX) };
}
export function magicItemPriceGp(rarity: ItemRarity, consumable: boolean): number {
 const prices: Record<ItemRarity, number> = { common: 100, uncommon: 400, rare: 4000, very_rare: 40000, legendary: 200000 };
 if (!Object.hasOwn(prices, rarity)) throw new RangeError('Unknown item rarity');
 if (typeof consumable !== 'boolean') throw new TypeError('consumable must be boolean');
 return prices[rarity] / (consumable ? 2 : 1);
}
/** Conflicting friendly/hostile predicates need an explicit content policy; doc18 gives no precedence. */
export function merchantAttitude(input: { moralKarma: number; renown: number; factionConflict: boolean; conflictPrecedence: 'friendly' | 'hostile' }): MerchantAttitude {
 integer(input.moralKarma, 'moral karma', -100, 100); integer(input.renown, 'renown', 0, 10);
 if (!['friendly', 'hostile'].includes(input.conflictPrecedence)) throw new RangeError('Unknown attitude precedence');
 if (typeof input.factionConflict !== 'boolean') throw new TypeError('factionConflict must be boolean');
 const friendly = input.moralKarma >= 30 || input.renown >= 3;
 const hostile = input.moralKarma <= -30 || input.factionConflict;
 return friendly && hostile ? input.conflictPrecedence : hostile ? 'hostile' : friendly ? 'friendly' : 'indifferent';
}
export function merchantCheckMode(value: MerchantAttitude): CheckMode {
 attitude(value); return value === 'friendly' ? 'advantage' : value === 'hostile' ? 'disadvantage' : 'normal';
}
export interface PriceInput {
 baseGp: number; direction: 'buy' | 'sell'; attitude: MerchantAttitude; blackMarket: boolean; barterSucceeded: boolean;
 /** Doc18 does not prescribe how simultaneous discounts stack or fractional coins round. */
 composition: 'additive' | 'multiplicative';
}
/** Returns unrounded GP. A coin-denomination rounding policy belongs to the content binding. */
export function merchantQuoteGp(input: PriceInput): number {
 finite(input.baseGp, 'base price', 0); attitude(input.attitude);
 if (!['buy', 'sell'].includes(input.direction)) throw new RangeError('Unknown trade direction');
 if (!['additive', 'multiplicative'].includes(input.composition)) throw new RangeError('Unknown price composition');
 if (typeof input.blackMarket !== 'boolean' || typeof input.barterSucceeded !== 'boolean') throw new TypeError('Price flags must be boolean');
 const percentages = input.direction === 'sell' ? [input.barterSucceeded ? 10 : 0]
  : [input.attitude === 'friendly' ? -10 : input.attitude === 'hostile' ? 25 : 0, input.blackMarket ? -15 : 0, input.barterSucceeded ? -10 : 0];
 const numerator = input.composition === 'additive' ? 100 + percentages.reduce((a,b) => a+b, 0)
  : percentages.reduce((value, percentage) => value * (100 + percentage), 1);
 const denominator = input.composition === 'additive' ? 100 : 100 ** percentages.length;
 return finite(input.baseGp * (input.direction === 'sell' ? 50 : 100) * numerator / (100 * denominator), 'quoted price', 0);
}
export interface BarterInput {
 attitude: MerchantAttitude; intelligence: number; nowMinutes: number; blockedUntilMinutes: number | null;
 skill: 'persuasion' | 'intimidation'; check: WorldCheck;
}
export function resolveBarter(input: BarterInput) {
 attitude(input.attitude); integer(input.intelligence, 'merchant intelligence', 1, 30);
 finite(input.nowMinutes, 'time', 0);
 if (input.blockedUntilMinutes !== null) finite(input.blockedUntilMinutes, 'barter blocked until', 0);
 if (!['persuasion', 'intimidation'].includes(input.skill)) throw new RangeError('Barter requires Persuasion or Intimidation');
 const dc = Math.max(15, input.intelligence);
 if (input.blockedUntilMinutes !== null && input.nowMinutes < input.blockedUntilMinutes)
  return { status: 'blocked' as const, dc, total: null, blockedUntilMinutes: input.blockedUntilMinutes };
 if (input.check.mode !== merchantCheckMode(input.attitude)) throw new RangeError('Check mode does not match merchant attitude');
 const { total } = resolveWorldCheck(input.check), success = total >= dc;
 return { status: success ? 'success' as const : 'failure' as const, dc, total,
  blockedUntilMinutes: success ? null : finite(input.nowMinutes + 24 * 60, 'barter cooldown', 0) };
}
export function trade(input: { direction: 'buy' | 'sell'; quantity: number; unitPriceGp: number; goldGp: number; stockQuantity: number; ownedQuantity: number }) {
 if (!['buy', 'sell'].includes(input.direction)) throw new RangeError('Unknown trade direction');
 integer(input.quantity, 'quantity', 1); integer(input.stockQuantity, 'stock'); integer(input.ownedQuantity, 'owned');
 finite(input.unitPriceGp, 'unit price', 0); finite(input.goldGp, 'gold', 0);
 const totalGp = finite(input.quantity * input.unitPriceGp, 'trade total', 0), buying = input.direction === 'buy';
 if (input.quantity > (buying ? input.stockQuantity : input.ownedQuantity)) throw new RangeError('Insufficient item quantity');
 if (buying && totalGp > input.goldGp) throw new RangeError('Insufficient gold');
 return { totalGp, goldGp: finite(input.goldGp + (buying ? -totalGp : totalGp), 'remaining gold', 0),
  stockQuantity: integer(input.stockQuantity + (buying ? -input.quantity : input.quantity), 'remaining stock'),
  ownedQuantity: integer(input.ownedQuantity + (buying ? input.quantity : -input.quantity), 'remaining owned') };
}
export function alignmentFromKarma(moralKarma: number, orderKarma: number) {
 integer(moralKarma, 'moral karma', -100, 100); integer(orderKarma, 'order karma', -100, 100);
 return { moral: moralKarma >= 30 ? 'good' as const : moralKarma <= -30 ? 'evil' as const : 'neutral' as const,
  order: orderKarma >= 30 ? 'lawful' as const : orderKarma <= -30 ? 'chaotic' as const : 'neutral' as const };
}
export function applyMoralChange(input: { moralKarma: number; orderKarma: number; renown: Readonly<Record<string, number>> }, change: { moralDelta: number; orderDelta: number; renownDeltas: Readonly<Record<string, number>> }) {
 alignmentFromKarma(input.moralKarma, input.orderKarma); integer(change.moralDelta, 'moral delta', -MAX); integer(change.orderDelta, 'order delta', -MAX);
 const renown: Record<string, number> = Object.fromEntries(Object.entries(input.renown).map(([id, value]) => [id, integer(value, 'renown', 0, 10)]));
 for (const [id, delta] of Object.entries(change.renownDeltas)) {
  if (!Object.hasOwn(renown, id)) throw new RangeError('Renown change references unknown faction');
  integer(delta, 'renown delta', -MAX); renown[id] = Math.max(0, Math.min(10, integer(renown[id] + delta, 'renown sum', -MAX)));
 }
 const moralKarma = Math.max(-100, Math.min(100, integer(input.moralKarma + change.moralDelta, 'moral sum', -MAX)));
 const orderKarma = Math.max(-100, Math.min(100, integer(input.orderKarma + change.orderDelta, 'order sum', -MAX)));
 return { moralKarma, orderKarma, renown, alignment: alignmentFromKarma(moralKarma, orderKarma) };
}
export type ReinforcementTrigger = 'onPlayerBloodied' | 'onBossPhase2' | 'onAmbush';
export interface AllyReinforcement {
 id: string; name: string; trigger: ReinforcementTrigger; hp: number; ac: number; atkBonus: number;
 damageDice: { count: number; sides: 4 | 6 | 8 | 10 | 12 | 20 | 100; flat: number };
 specialTrait: 'pack_tactics' | 'intercept_hit' | 'heal_once' | 'strip_cover'; usesRemaining: number;
 /** Allows the wolf's documented OR trigger without manufacturing duplicate allies. */
 additionalTriggers?: readonly ReinforcementTrigger[];
}
function validateAlly(ally: AllyReinforcement): void {
 if (!ally.id || !ally.name) throw new RangeError('Ally identity required');
 const triggers: ReinforcementTrigger[] = ['onPlayerBloodied', 'onBossPhase2', 'onAmbush'];
 if (![ally.trigger, ...ally.additionalTriggers ?? []].every(t => triggers.includes(t))) throw new RangeError('Unknown reinforcement trigger');
 integer(ally.hp, 'ally HP', 1); integer(ally.ac, 'ally AC'); integer(ally.atkBonus, 'ally attack bonus', -MAX);
 integer(ally.damageDice.count, 'ally damage count', 1); integer(ally.damageDice.flat, 'ally damage flat', -MAX);
 if (![4,6,8,10,12,20,100].includes(ally.damageDice.sides)) throw new RangeError('Unknown ally damage die');
 if (!['pack_tactics', 'intercept_hit', 'heal_once', 'strip_cover'].includes(ally.specialTrait)) throw new RangeError('Unknown ally trait');
 integer(ally.usesRemaining, 'ally uses');
}
function copyAlly(ally: AllyReinforcement): AllyReinforcement {
 return { ...ally, damageDice: { ...ally.damageDice }, ...(ally.additionalTriggers ? { additionalTriggers: [...ally.additionalTriggers] } : {}) };
}
export type WolfChoice = { kind: 'help'; method: 'check'; skill: 'animal_handling' | 'medicine' | 'sleight_of_hand'; check: WorldCheck; dc: number }
 | { kind: 'help'; method: 'potion'; availablePotions: number }
 | { kind: 'kill'; lootGp: number }
 | { kind: 'ignore' };
export function resolveTrappedWolf(input: { status: 'unresolved' | 'rescued' | 'killed' | 'ignored'; moralKarma: number; choice: WolfChoice; ally?: AllyReinforcement }) {
 if (input.status !== 'unresolved') throw new RangeError('Wolf encounter already resolved');
 integer(input.moralKarma, 'moral karma', -100, 100);
 const choice = input.choice;
 if (!['help', 'kill', 'ignore'].includes(choice.kind)) throw new RangeError('Unknown wolf choice');
 let success = true, potionsSpent = 0, moralDelta = 0, goldRewardGp = 0, status = input.status as 'unresolved' | 'rescued' | 'killed' | 'ignored';
 let ally: AllyReinforcement | null = null;
 if (choice.kind === 'help') {
  if (!input.ally) throw new RangeError('Rescue requires explicit ally statblock');
  validateAlly(input.ally);
  if (input.ally.usesRemaining !== 1 || input.ally.specialTrait !== 'pack_tactics' || input.ally.damageDice.count !== 2 || input.ally.damageDice.sides !== 4 || input.ally.damageDice.flat !== 2)
   throw new RangeError('Wolf requires one use, Pack Tactics, and 2d4+2 damage');
  if (choice.method === 'potion') { integer(choice.availablePotions, 'available potions', 1); potionsSpent = 1; }
  else if (choice.method === 'check') {
   if (!['animal_handling', 'medicine', 'sleight_of_hand'].includes(choice.skill)) throw new RangeError('Unknown rescue skill');
   integer(choice.dc, 'rescue DC', 1); if (choice.skill === 'animal_handling' && choice.dc !== 12) throw new RangeError('Animal Handling rescue DC is 12');
   success = resolveWorldCheck(choice.check).total >= choice.dc;
  } else throw new RangeError('Unknown rescue method');
  if (success) { status = 'rescued'; moralDelta = 15; ally = { ...copyAlly(input.ally), trigger: 'onPlayerBloodied', additionalTriggers: ['onBossPhase2'] }; }
 } else if (choice.kind === 'kill') { status = 'killed'; moralDelta = -20; goldRewardGp = finite(choice.lootGp, 'wolf loot GP', 15, 30); }
 else status = 'ignored';
 return { status, success, moralDelta, moralKarma: Math.max(-100, Math.min(100, input.moralKarma + moralDelta)), goldRewardGp, potionsSpent, ally };
}
export function triggerReinforcements(pending: readonly AllyReinforcement[], event: { type: ReinforcementTrigger; playerHp?: number; playerMaxHp?: number }) {
 if (!['onPlayerBloodied', 'onBossPhase2', 'onAmbush'].includes(event.type)) throw new RangeError('Unknown reinforcement event');
 if (new Set(pending.map(ally => ally.id)).size !== pending.length) throw new RangeError('Duplicate pending ally identity');
 let eligible = true;
 if (event.type === 'onPlayerBloodied') {
  integer(event.playerMaxHp!, 'player max HP', 1); integer(event.playerHp!, 'player HP', 0, event.playerMaxHp);
  eligible = event.playerHp! <= event.playerMaxHp! / 2;
 }
 pending.forEach(validateAlly);
 const arrived: AllyReinforcement[] = [];
 const allies = pending.map(original => {
  const ally = copyAlly(original);
  if (eligible && ally.usesRemaining > 0 && [ally.trigger, ...ally.additionalTriggers ?? []].includes(event.type)) {
   ally.usesRemaining--; arrived.push(copyAlly(ally));
  }
  return ally;
 });
 return { pendingAllies: allies, arrived };
}
/** No readiness score formula is specified in doc18; consume an explicitly calculated score. */
export function readinessGuidance(readinessScore: number) {
 finite(readinessScore, 'readiness score', 0, 1);
 return { warnBeforeBoss: readinessScore < 0.70, guaranteePreparationInAdjacentNode: readinessScore < 0.55 };
}
export interface PreparationRange { minimum: number; maximum: number | null }
export interface BossPreparationTarget {
 tier: 1 | 2 | 3 | 4; goldGp: PreparationRange; consumables: PreparationRange;
 magicItems: Partial<Record<ItemRarity, PreparationRange>>; rarityCeiling: ItemRarity;
}
/** Null maximum means the document specifies only a lower bound, rather than an invented cap. */
export function bossPreparationTarget(level: number): BossPreparationTarget {
 integer(level, 'hero level', 1, 20);
 if (level <= 4) return { tier: 1, goldGp: { minimum: 250, maximum: 1000 }, consumables: { minimum: 3, maximum: 5 },
  magicItems: { common: { minimum: 1, maximum: 2 }, uncommon: { minimum: 1, maximum: 2 } }, rarityCeiling: 'uncommon' };
 if (level <= 10) return { tier: 2, goldGp: { minimum: 2200, maximum: 6000 }, consumables: { minimum: 6, maximum: 10 },
  magicItems: { uncommon: { minimum: 2, maximum: 3 }, rare: { minimum: 1, maximum: 2 } }, rarityCeiling: 'rare' };
 if (level <= 16) return { tier: 3, goldGp: { minimum: 18000, maximum: null }, consumables: { minimum: 10, maximum: null },
  magicItems: { rare: { minimum: 2, maximum: 3 }, very_rare: { minimum: 1, maximum: 1 } }, rarityCeiling: 'very_rare' };
 return { tier: 4, goldGp: { minimum: 165000, maximum: null }, consumables: { minimum: 15, maximum: null },
  magicItems: { very_rare: { minimum: 2, maximum: null }, legendary: { minimum: 1, maximum: 1 } }, rarityCeiling: 'legendary' };
}
