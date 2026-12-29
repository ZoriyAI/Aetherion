package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.WeaponStrike

/** Payment for one explicitly selected strike, not automatic resolution of the remaining attacks. */
enum class MonkCost { ACTION, BONUS, FLURRY, FOLLOW }

/** SRD 5.2.1 pp50–51. Supply Monk level and the server-verified Martial Arts equipment eligibility. */
class MonkStrikes(val level: CharacterLevel, val martialArts: Boolean) {
    val maximumFocus = if (level.value >= 2) level.value else 0
    private val focus = Resource(Pool.FOCUS)
    private val bonus = Resource(Pool.BONUS_ACTION)
    private val martialDie = DieSides(
        when (level.value) {
            in 1..4 -> 6
            in 5..10 -> 8
            in 11..16 -> 10
            else -> 12
        },
    )

    /** follow is private, verified remaining-strike authority for this actor and this same turn. */
    fun legal(state: CombatState, actor: ActorId, follow: Boolean): Set<MonkCost> {
        if (!state.hasMonkStrikeTurn(actor)) return emptySet()
        val unit = state.fighters.getValue(actor)
        return buildSet {
            if (state.canTakeNonMagicAction(actor)) add(MonkCost.ACTION)
            addAll(bonusCosts(unit))
            if (maximumFocus > 0 && follow) add(MonkCost.FOLLOW)
        }
    }

    private fun bonusCosts(unit: Combatant): Set<MonkCost> {
        if ((unit.resources[bonus]?.left ?: 0) == 0) return emptySet()
        return buildSet {
            if (martialArts) add(MonkCost.BONUS)
            if (maximumFocus > 0 && focusUses(unit).left > 0) add(MonkCost.FLURRY)
        }
    }

    fun pay(state: CombatState, actor: ActorId, follow: Boolean, cost: MonkCost, combat: CombatEngine, trigger: Trigger): CombatState {
        require(trigger.source == actor && cost in legal(state, actor, follow))
        if (cost == MonkCost.ACTION) return combat.spendNonMagicAction(state, trigger)
        if (cost == MonkCost.FOLLOW) return state
        val unit = state.fighters.getValue(actor)
        val funded = if (cost == MonkCost.FLURRY) {
            unit.copy(resources = unit.resources + (focus to focusUses(unit))).adjust(focus, 1, true)
        } else {
            unit
        }
        return combat.apply(state.replace(funded), trigger.copy(target = actor), Effect.SpendResource(bonus))
    }

    /** The trusted caller selects the weapon/grip and supplies its chosen ability modifier and proficiency. */
    fun strike(base: MeleeOption, modifier: Int, proficiency: Int, useDie: Boolean, useDexterity: Boolean, weapon: Boolean): MeleeOption {
        require(martialArts || (!useDie && !useDexterity && !weapon))
        require(proficiency in 2..6)
        val type = if (weapon) base.strike.type else DamageType.BLUDGEONING
        val damage = when {
            useDie -> WeaponStrike(type, DamageDice(DiceCount(1), martialDie), null)
            weapon -> base.strike
            else -> WeaponStrike(type, null, 1)
        }
        return base.copy(
            attackBonus = Math.addExact(modifier, proficiency),
            strike = damage,
            damageBonus = modifier,
            alternative = null,
            twoHandedStrike = null,
            attackAbility = if (useDexterity) CheckAbility.DEX else CheckAbility.STR,
        )
    }

    private fun focusUses(unit: Combatant): Counter {
        val stored = unit.resources[focus] ?: return Counter(maximumFocus, maximumFocus)
        require(stored.maximum == maximumFocus)
        return stored
    }
}

private fun CombatState.hasMonkStrikeTurn(actor: ActorId): Boolean {
    if (window != null || awaitingConcentration != null || awaitingResistance || timedMasteries.current != actor) return false
    val unit = fighters[actor] ?: return false
    return !unit.death.dead && !unit.unableToAct
}
