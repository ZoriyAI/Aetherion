package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.MonkCost
import ai.aetherion.rules.MonkStrikes
import ai.aetherion.rules.Trigger

/** One typed choice per combination. A native attack already on the sheet retains its old journal key. */
internal data class MonkChoice(
    val cost: MonkCost,
    val ability: CheckAbility,
    val die: Boolean,
    val weapon: Boolean = false,
    val twoHands: Boolean = false,
)

internal val monkChoices: Map<BattleOrder, MonkChoice> = buildMap {
    val costs = mapOf("ART" to MonkCost.ACTION, "BONUS" to MonkCost.BONUS, "FLURRY" to MonkCost.FLURRY, "FOLLOW" to MonkCost.FOLLOW)
    for (ability in listOf(CheckAbility.STR, CheckAbility.DEX)) {
        for ((prefix, cost) in costs) {
            put(BattleOrder.valueOf("${prefix}_${ability}_DIE"), MonkChoice(cost, ability, true))
            if (cost != MonkCost.ACTION || ability != CheckAbility.STR) {
                put(BattleOrder.valueOf("${prefix}_${ability}_FIXED"), MonkChoice(cost, ability, false))
            }
        }
        for (twoHands in listOf(false, true)) {
            val suffix = if (twoHands) "_2H" else ""
            put(BattleOrder.valueOf("ART_WEAPON_$ability$suffix"), MonkChoice(MonkCost.ACTION, ability, false, true, twoHands))
            put(BattleOrder.valueOf("ART_WEAPON_${ability}_DIE$suffix"), MonkChoice(MonkCost.ACTION, ability, true, true, twoHands))
        }
    }
}

internal val monkOrdersByKey = monkChoices.keys.associateBy { it.name }
internal val monkOrderKeys = monkOrdersByKey.keys
internal val martialReactionOrders = monkChoices.filterValues { it.cost == MonkCost.ACTION }.keys
    .map { BattleOrder.valueOf("ACCEPT_${it.name}") }.toSet()
internal val martialReactionKeys = martialReactionOrders.map { it.name }.toSet()

/** Only a second strike may use the unspent part of this Bonus Action. Reading the table is not a decision. */
internal fun CampaignBattleFrame.beforeStrikeDecision(key: String): CampaignBattleFrame {
    if (flurryOwner == null) return this
    val choice = monkOrdersByKey[key.substringBefore(':')]?.let(monkChoices::getValue)
    return if (choice?.cost == MonkCost.FOLLOW) this else copy(flurryOwner = null)
}

internal fun CampaignBattleFrame.canReachForStrike(actor: ActorId, target: ActorId): Boolean {
    val source = state.fighters.getValue(actor)
    val recipient = state.fighters.getValue(target)
    return recipient.actor.hp.value > 0 &&
        !recipient.death.dead &&
        state.metric.within(source.point, recipient.point, Feet(5)) &&
        state.lines[actor to target]?.directPath == true &&
        source.instancesOf(Condition.CHARMED).none { it.source == target }
}

internal fun CampaignBattleProfile.martialReactions(sheet: CharacterSheet): List<BattleOrder> =
    martialOptions(sheet).keys.map { BattleOrder.valueOf("ACCEPT_${it.name}") }

internal fun CampaignBattleProfile.martialOptions(sheet: CharacterSheet): Map<BattleOrder, MeleeOption> =
    if (martialArts(sheet)) MonkOptions(this, sheet).forCosts(setOf(MonkCost.ACTION)) else emptyMap()

/** Projects the current choices through the same sheet-bound adapter used by [monkStrike] for payment. */
internal fun CampaignBattleFrame.monkAttacks(sheet: CharacterSheet, profile: CampaignBattleProfile): Map<BattleOrder, MeleeOption> =
    MonkOptions(profile, sheet).available(this)

/**
 * Binds one validated sheet and its equipment to [MonkStrikes] by composition.
 * [available] and [pay] share this rule instance; costs, dice and Attack-action progression remain in core rules.
 * The adapter is rebuilt for each query or strike and never stores turn authority or changes the journal format.
 */
private class MonkOptions(private val profile: CampaignBattleProfile, private val sheet: CharacterSheet) {
    private val rules = MonkStrikes(sheet.level, profile.martialArts(sheet))

    /** Keeps the campaign's class and pending-decision gates ahead of the core strike-cost calculation. */
    fun available(frame: CampaignBattleFrame): Map<BattleOrder, MeleeOption> = with(frame) {
        if (sheet.basis != ClassBasis.MONK || truce || deathSaveDue || passage != null || pendingSneak != null) {
            emptyMap()
        } else {
            forCosts(rules.legal(state, sheet.hero, flurryOwner == sheet.hero))
        }
    }

    /** Delegates payment to the rule instance that supplied this strike's available choices. */
    fun pay(frame: CampaignBattleFrame, cost: MonkCost, combat: CombatEngine, trigger: Trigger) =
        rules.pay(frame.state, sheet.hero, frame.flurryOwner == sheet.hero, cost, combat, trigger)

    fun forCosts(costs: Set<MonkCost>): Map<BattleOrder, MeleeOption> = buildMap {
        for ((order, choice) in monkChoices) {
            if (choice.cost !in costs) continue
            val variant = select(choice) ?: continue
            put(order, variant)
        }
    }

    private fun select(choice: MonkChoice): MeleeOption? {
        if (!rules.martialArts && (choice.weapon || choice.die || choice.ability == CheckAbility.DEX)) return null
        val base = if (choice.weapon) {
            weapon(choice) ?: return null
        } else {
            profile.option(sheet, sheet.hero)
        }
        val selected = rules.strike(
            base,
            sheet.abilityModifier(choice.ability),
            sheet.proficiencyBonus,
            choice.die,
            choice.ability == CheckAbility.DEX,
            choice.weapon,
        )
        return selected.takeUnless { choice.weapon && choice.die && base.strike == selected.strike }
    }

    private fun weapon(choice: MonkChoice): MeleeOption? {
        val held = sheet.held ?: return null
        if (!choice.die && held.ability == choice.ability.name) return null
        if (choice.twoHands && !profile.versatile(sheet)) return null
        return profile.weapon(sheet, choice.twoHands)
    }
}

/** Validates the chosen option and pays through one [MonkOptions] binding before rolling and resolving the hit. */
internal fun CampaignBattleFrame.monkStrike(
    sheet: CharacterSheet,
    profile: CampaignBattleProfile,
    combat: CombatEngine,
    target: ActorId,
    key: BattleOrder,
): CampaignBattleFrame {
    val actor = sheet.hero
    require(order.current == actor && next == actor && canReachForStrike(actor, target))
    val options = MonkOptions(profile, sheet)
    val attack = options.available(this).getValue(key).copy(sight = state.lines.getValue(actor to target))
    val trigger = Trigger(actor, target, TurnId("battle-${order.round}-${order.index}"))
    val cost = monkChoices.getValue(key).cost
    val paid = options.pay(this, cost, combat, trigger)
    val rolled = combat.apply(CampaignBattleArmor.apply(paid, sheet), trigger, Effect.AttackRoll(attack.attackBonus, attack.sight))
    val updated = copy(state = rolled, flurryOwner = actor.takeIf { cost == MonkCost.FLURRY })
    return WeaponHit(trigger, attack).resolve(updated, combat, sheet, null)
}
