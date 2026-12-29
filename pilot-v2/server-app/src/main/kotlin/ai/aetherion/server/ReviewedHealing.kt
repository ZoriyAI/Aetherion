package ai.aetherion.server

import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.Charges
import ai.aetherion.domain.ConsumableComponent
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Hands
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ItemUseId
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.SpellCastTiming
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.SpellComponent
import ai.aetherion.domain.SpellRange
import ai.aetherion.domain.SpellSchool
import ai.aetherion.domain.modifier
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.TurnOrder

/** Trusted inputs only. Preparation, components and class scores come from the server. */
internal sealed interface HealingSource

internal data class PreparedCureWounds(
    val tradition: SpellClass,
    val scores: AbilityScores,
    val circle: SpellCircle,
    val subclass: HeroSubclass? = null,
) : HealingSource {
    init {
        require(subclass != HeroSubclass.LIFE || tradition == SpellClass.CLERIC)
    }
}

/** SRD 5.2.1 p.40: immediate healing from a spell paid with a slot, including self-healing. */
internal fun HeroSubclass?.discipleOfLifeBonus(circle: SpellCircle): Int = if (this == HeroSubclass.LIFE) 2 + circle.value else 0

internal data class HeldHealingPotion(val item: EntityId) : HealingSource

internal data class HealingResult(val state: CombatState, val faces: List<Int>, val restored: HitPoints)

internal class ReviewedHealing(private val catalog: CatalogRepository, private val engine: CombatEngine) {
    private data class Payment(val state: CombatState, val count: Int, val sides: Int, val bonus: Int)

    fun perform(state: CombatState, order: TurnOrder, trigger: Trigger, expected: Long, source: HealingSource): HealingResult {
        require(state.version == expected && expected <= Long.MAX_VALUE - 3)
        require(order.current == trigger.source && order.entries.map { it.actor }.toSet() == state.fighters.keys)
        checkTarget(state, trigger)
        val payer = trigger.copy(target = trigger.source)
        val payment = when (source) {
            is PreparedCureWounds -> cast(state, payer, source)
            is HeldHealingPotion -> drinkOrAdminister(state, payer, source)
        }
        val faces = engine.rollHealing(DiceCount(payment.count), DieSides(payment.sides))
        val heal = Effect.Heal(maxOf(0, faces.sum() + payment.bonus))
        val result = engine.apply(payment.state, trigger, heal).copy(test = null, sight = null, impact = null)
        val delta = result.fighters.getValue(trigger.target).actor.hp.value - state.fighters.getValue(trigger.target).actor.hp.value
        return HealingResult(result, faces, HitPoints(delta))
    }

    private fun checkTarget(state: CombatState, trigger: Trigger) {
        val giver = state.fighters.getValue(trigger.source)
        val recipient = requireNotNull(state.fighters[trigger.target])
        require(!giver.unableToAct && !recipient.death.dead)
        if (trigger.source == trigger.target) return
        require(state.metric.feet(giver.point, recipient.point) <= 5.0)
        require(state.lines[trigger.source to trigger.target]?.directPath == true)
    }

    private fun record(id: BlueprintId, domain: CatalogDomain): CatalogRecord {
        val record = requireNotNull(catalog.findRecord(id))
        require(record.id == id && record.domain == domain && record.admission == CatalogAdmission.ACCEPTED)
        return record
    }

    private fun spend(state: CombatState, payer: Trigger, pool: Pool): CombatState {
        val cost = Resource(pool)
        require((state.fighters.getValue(payer.source).resources[cost]?.left ?: 0) > 0)
        return engine.apply(state, payer, Effect.SpendResource(cost))
    }

    private fun cast(state: CombatState, payer: Trigger, spell: PreparedCureWounds): Payment {
        val facts = requireNotNull(record(BlueprintId("spell:cure-wounds"), CatalogDomain.SPELL).facts.spell)
        require(facts.parsedCastingTime()?.timing == SpellCastTiming.Action)
        require(facts.circle == 1 && facts.range == SpellRange.Touch && !facts.concentration)
        require(facts.school == SpellSchool.ABJURATION && facts.components == setOf(SpellComponent.V, SpellComponent.S))
        require(spell.tradition in requireNotNull(facts.classes))
        val score = when (spell.tradition) {
            SpellClass.BARD, SpellClass.PALADIN -> spell.scores.charisma
            SpellClass.CLERIC, SpellClass.DRUID, SpellClass.RANGER -> spell.scores.wisdom
            else -> error("Unexpected class for Cure Wounds")
        }
        require(score.value in 1..30)
        val action = spend(state, payer, Pool.ACTION)
        val paid = engine.apply(action, payer, Effect.CastWithSlot(spell.circle))
        val bonus = score.modifier() + spell.subclass.discipleOfLifeBonus(spell.circle)
        return Payment(paid, 2 * spell.circle.value, 8, bonus)
    }

    private fun drinkOrAdminister(state: CombatState, payer: Trigger, potion: HeldHealingPotion): Payment {
        val key = BlueprintId("gear:potion-of-healing")
        require(record(key, CatalogDomain.GEAR).magicNature == MagicNature.CONFIRMED_YES)
        val item = requireNotNull(state.entities.singleOrNull { it.id == potion.item })
        require(item.blueprintId == key && state.temporary.none { it.entity == item.id })
        val magic = requireNotNull(item.get<MagicStateComponent>())
        require(magic.nature == MagicNature.CONFIRMED_YES && !magic.suppressed)
        val grip = requireNotNull(item.get<EquippableComponent>())
        require(grip.slot in setOf(EquipSlot.MAIN_HAND, EquipSlot.OFF_HAND))
        require(grip.handsRequired == Hands(1) && grip.equippedBy == payer.source)
        val use = requireNotNull(item.get<ConsumableComponent>())
        require(use.useId == ItemUseId("potion:healing") && use.charges == Charges(1))
        val empty = item.withComponent(use.copy(charges = Charges(0))).withComponent(grip.copy(equippedBy = null))
        val paid = spend(state, payer, Pool.BONUS_ACTION)
        val entities = paid.entities.map { if (it.id == item.id) empty else it }
        return Payment(paid.copy(entities = entities), 2, 4, 2)
    }
}
