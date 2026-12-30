package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Charges
import ai.aetherion.domain.ConsumableComponent
import ai.aetherion.domain.Cover
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Hands
import ai.aetherion.domain.ItemUseId
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots
import ai.aetherion.domain.WorldEntity
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Counter
import ai.aetherion.rules.Effect
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.TurnOrder
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal abstract class HealingFixture : CombatFixture() {
    protected val action = Resource(Pool.ACTION)
    protected val bonus = Resource(Pool.BONUS_ACTION)
    protected val order = TurnOrder(listOf(InitiativeRoll(source, 14, 14), InitiativeRoll(target, 8, 8)))
    protected val vial = WorldEntity(
        EntityId("glass"),
        BlueprintId("gear:potion-of-healing"),
        listOf(
            EquippableComponent(EquipSlot.MAIN_HAND, Hands(1), source),
            MagicStateComponent(MagicNature.CONFIRMED_YES),
            ConsumableComponent(ItemUseId("potion:healing"), Charges(1)),
        ),
    )
    protected val potion = HeldHealingPotion(vial.id)
    protected val scores =
        AbilityScores(AbilityScore(10), AbilityScore(10), AbilityScore(10), AbilityScore(10), AbilityScore(9), AbilityScore(16))
    protected val cure = PreparedCureWounds(SpellClass.BARD, scores, SpellCircle(1))
    protected val service = ReviewedHealing(catalog, engine)

    protected fun state(hp: Int = 1): CombatState {
        val actor = fighter(source, 12)
        val slots = (1..2).map { SpellSlots(SpellCircle(it), SlotCount(0), SlotCount(2)) }
        val stats = ActorStateCodec.restore(
            source,
            actor.actor.hp,
            actor.actor.maxHp,
            activeConcentrations = listOf(SpellId("song")),
            slots = slots,
        )
        val ready = actor.tweaked(actor = stats, resources = mapOf(action to Counter(1, 1), bonus to Counter(1, 1)))
        return initial(fighter(target, hp), ready).copy(
            entities = listOf(vial),
            lines = mapOf((source to target) to SightLine(Cover.NONE, true)),
        )
    }

    protected fun CombatState.use(method: HealingSource) = service.perform(this, order, trigger, version, method)
}

internal class ReviewedHealingTest : HealingFixture() {
    @Test
    fun bardUsesCharismaPaysActionAndOneHigherSlotAndKeepsConcentration() {
        faces.addAll(listOf(1, 8, 2, 7))
        val before = state(0)
        val result = before.use(cure.copy(circle = SpellCircle(2)))
        val caster = result.state.fighters.getValue(source)
        assertEquals(listOf(8, 8, 8, 8), thrown)
        assertEquals(listOf(1, 8, 2, 7), result.faces)
        assertEquals(21, result.restored.value)
        assertEquals(21, result.state.victim.actor.hp.value)
        assertFalse(result.state.victim.unableToAct)
        assertEquals(listOf(0, 1), caster.actor.slots.map { it.used.value })
        assertEquals(listOf(SpellId("song")), caster.actor.activeConcentrations)
        assertEquals(0, caster.resources.getValue(action).left)
        assertEquals(1, caster.resources.getValue(bonus).left)
        assertEquals(0, before.victim.actor.hp.value)
    }

    @Test
    fun potionCostsBonusOnlyAndCannotBeSpentTwice() {
        faces.addAll(listOf(4, 1))
        val result = state(28).use(potion)
        assertEquals(2, result.restored.value)
        assertEquals(30, result.state.victim.actor.hp.value)
        assertEquals(listOf(4, 4), thrown)
        val empty = result.state.entities.single()
        assertEquals(vial.id, empty.id)
        assertEquals(Charges(0), empty.get<ConsumableComponent>()?.charges)
        assertNull(empty.get<EquippableComponent>()?.equippedBy)
        val actor = result.state.fighters.getValue(source)
        assertEquals(1, actor.resources.getValue(action).left)
        assertEquals(0, actor.resources.getValue(bonus).left)
        val next = order.startTurn(result.state, 30.0)
        assertThrows(IllegalArgumentException::class.java) { next.use(potion) }
        assertEquals(listOf(4, 4), thrown)
    }

    @Test
    fun selfHealingRetainsPaymentAndCanCombineSpellAndPotion() {
        faces.addAll(listOf(1, 2, 3, 4))
        val selfCast = trigger.copy(target = source)
        val first = service.perform(state(), order, selfCast, 0, cure).state
        assertEquals(18, first.fighters.getValue(source).actor.hp.value)
        val last = service.perform(first, order, selfCast, first.version, potion).state
        val actor = last.fighters.getValue(source)
        assertEquals(27, actor.actor.hp.value)
        assertEquals(1, actor.actor.slots.first().used.value)
        assertEquals(listOf(0, 0), listOf(action, bonus).map { actor.resources.getValue(it).left })
        assertEquals(listOf(8, 8, 4, 4), thrown)
    }

    @Test
    fun slotLimitIsPerCasterAndPerTurnNotRoundOrResourceSpend() {
        val paid = state().step(Effect.CastWithSlot(SpellCircle(1)), trigger.copy(target = source))
        assertThrows(IllegalArgumentException::class.java) { paid.use(cure) }
        assertTrue(thrown.isEmpty())
        val otherPaid = paid.step(Effect.CastWithSlot(SpellCircle(1)), self)
        assertEquals(setOf(source, target), otherPaid.slotCasters)
        val next = order.advance().startTurn(otherPaid, 30.0)
        assertTrue(next.slotCasters.isEmpty())
        val reaction = next.step(Effect.CastWithSlot(SpellCircle(1)), trigger.copy(target = source))
        assertEquals(setOf(source), reaction.slotCasters)
        val unlinked = state().step(Effect.SpendResource(Resource(Pool.SPELL_SLOT, 1)), trigger.copy(target = source))
        assertTrue(unlinked.slotCasters.isEmpty())
    }

    @Test
    fun wisdomUsesFloorAndReportsActualHealing() {
        faces.addAll(listOf(1, 1))
        val result = state().use(cure.copy(tradition = SpellClass.DRUID))
        assertEquals(1, result.restored.value)
        assertEquals(2, result.state.victim.actor.hp.value)
    }
}

internal class HealingGuardTest : HealingFixture() {
    @Test
    fun unavailableActionStaleRequestMissingSlotAndWrongTurnConsumeNoDice() {
        val initial = state()
        val spent = initial.step(Effect.SpendResource(action), trigger.copy(target = source))
        assertThrows(IllegalArgumentException::class.java) { spent.use(cure) }
        assertThrows(IllegalArgumentException::class.java) { service.perform(initial, order, trigger, 1, potion) }
        assertThrows(IllegalArgumentException::class.java) { service.perform(initial, order.advance(), trigger, 0, potion) }
        assertThrows(IllegalArgumentException::class.java) { initial.use(cure.copy(circle = SpellCircle(3))) }
        assertThrows(IllegalArgumentException::class.java) { initial.use(cure.copy(tradition = SpellClass.WIZARD)) }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun noBypassOfBlockersOrOfPendingDecisions() {
        val base = state()
        val far = base.copy(fighters = base.fighters + (target to base.victim.relocated(point = Point3(6.0, 0.0, 0.0))))
        val wall = base.copy(lines = mapOf((source to target) to SightLine(Cover.TOTAL, false)))
        val waiting = base.step(Effect.OpenReactionWindow(Effect.Heal(1)))
        val dead = state(1).step(damage(40))
        listOf(far, wall, waiting, dead, base.copy(lines = emptyMap())).forEach { test ->
            assertThrows(IllegalArgumentException::class.java) { test.use(cure) }
            assertThrows(IllegalArgumentException::class.java) { test.use(potion) }
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun fakeLabelsSuppressedMagicAndSomeoneElsesBottleDoNotGrantHealing() {
        val other = vial.withComponent(EquippableComponent(EquipSlot.MAIN_HAND, Hands(1), target))
        val suppressed = vial.withComponent(MagicStateComponent(MagicNature.CONFIRMED_YES, ActiveMagicState.INACTIVE, true))
        val fake = WorldEntity(vial.id, BlueprintId("gear:potion-of-healing-fake"), vial.components)
        listOf(other, suppressed, fake).forEach {
            assertThrows(IllegalArgumentException::class.java) { state().copy(entities = listOf(it)).use(potion) }
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun spentBonusCannotConsumeTheVialAndTakingDamageDoesNotErasePriorEvidenceOnRejection() {
        val before = state().step(Effect.SpendResource(bonus), trigger.copy(target = source)).step(damage(1))
        assertThrows(IllegalArgumentException::class.java) { before.use(potion) }
        assertEquals(Charges(1), before.entities.single().get<ConsumableComponent>()?.charges)
        assertEquals(1, before.impact?.taken)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun concentrationDecisionBlocksNewActionsAndAnyRoll() {
        val base = state().step(damage(1), self.copy(target = source))
        assertEquals(source, base.awaitingConcentration?.target)
        assertThrows(IllegalArgumentException::class.java) { base.use(cure) }
        assertThrows(IllegalArgumentException::class.java) { base.use(potion) }
        assertTrue(thrown.isEmpty())
    }
}

internal class CriticalDiceRegressionTest : CombatFixture() {
    @Test
    fun criticalHitRollsTwoIndependentDiceAndAddsTheBonusOnce() {
        faces.addAll(listOf(20, 2, 7))
        val after = initial().step(shot).step(hit)
        assertEquals(listOf(20, 8, 8), thrown)
        assertEquals(12, after.impact?.rolled)
        assertEquals(18, after.victim.actor.hp.value)
    }
}
