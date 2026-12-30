package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellSlots
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal open class ArcaneRecoveryFixture : LongRestFixture() {
    protected val feature = ArcaneRecovery(CharacterLevel(11))
    protected val pool = Resource(Pool.ARCANE_RECOVERY)

    protected fun slot(circle: Int, used: Int, maximum: Int = used) = SpellSlots(SpellCircle(circle), SlotCount(used), SlotCount(maximum))

    protected fun selection(vararg entries: Pair<Int, Int>) =
        entries.associate { (circle, count) -> SpellCircle(circle) to SlotCount(count) }

    protected fun withSlots(vararg slots: SpellSlots): Combatant {
        val base = unit()
        val actor = base.actor
        return base.copy(
            actor = ActorStateCodec.restore(actor.id, actor.hp, actor.maxHp, actor.tempHp, actor.activeConcentrations, slots.toList()),
        )
    }

    protected fun completed(unit: Combatant, actor: ActorId = unit.actor.id): ShortRest =
        ShortRest.complete(actor, unit.actor.hp, unit.actor.maxHp, AbilityScore(14), emptyList(), 60, emptySet())
}

internal class ArcaneRecoveryTest : ArcaneRecoveryFixture() {
    @Test
    fun wizardLevelDeterminesRoundedUpBudget() {
        for ((level, expected) in listOf(1 to 1, 2 to 1, 3 to 2, 9 to 5, 10 to 5, 11 to 6, 19 to 10, 20 to 10)) {
            assertEquals(expected, ArcaneRecovery(CharacterLevel(level)).budget)
        }
    }

    @Test
    fun mixedSlotsRecoverExactlyTheChosenCountsAndSpendOneUse() {
        val actor = withSlots(slot(1, 3, 4), slot(2, 2, 3), slot(3, 1, 2), slot(6, 1))
        val rest = completed(actor)
        val result = feature.recover(rest, actor, selection(1 to 1, 2 to 1, 3 to 1))
        assertEquals(listOf(slot(1, 2, 4), slot(2, 1, 3), slot(3, 0, 2), slot(6, 1)), result.actor.slots)
        assertEquals(Counter(0, 1), feature.uses(result))
        assertEquals(actor.resources + (pool to Counter(0, 1)), result.resources)
        assertEquals(actor.actor.hp, result.actor.hp)
        assertThrows(IllegalArgumentException::class.java) { feature.recover(rest, result, selection(1 to 1)) }
        assertEquals(Counter(1, 1), feature.uses(actor))
    }

    @Test
    fun levelFiveIsAllowedAndHigherOrOverBudgetSelectionsAreRejected() {
        val actor = withSlots(slot(1, 3), slot(5, 1), slot(6, 1))
        val low = ArcaneRecovery(CharacterLevel(9))
        assertEquals(0, low.recover(completed(actor), actor, selection(5 to 1)).actor.slots[1].used.value)
        for (invalid in listOf(selection(6 to 1), selection(5 to 1, 1 to 1), selection(1 to 4))) {
            assertThrows(IllegalArgumentException::class.java) { low.recover(completed(actor), actor, invalid) }
        }
        assertThrows(IllegalArgumentException::class.java) {
            ArcaneRecovery(CharacterLevel(20)).recover(completed(actor), actor, selection(6 to 1))
        }
    }

    @Test
    fun invalidSelectionsAndInconsistentStateAreRejectedWithoutChangingTheActor() {
        val actor = withSlots(slot(1, 1))
        for (invalid in listOf(emptyMap(), selection(1 to 0), selection(1 to 2), selection(2 to 1))) {
            assertThrows(IllegalArgumentException::class.java) { feature.recover(completed(actor), actor, invalid) }
        }
        // Дубли кругов и перерасход слотов непредставимы: кодек отвергает такой снимок
        // при конструировании, задолго до вызова recover (граница владения в core-domain).
        assertThrows(IllegalArgumentException::class.java) { withSlots(slot(1, 1), slot(1, 1)) }
        assertThrows(IllegalArgumentException::class.java) { withSlots(slot(1, 2, 1)) }
        val badCounter = actor.copy(resources = actor.resources + (pool to Counter(1, 2)))
        assertThrows(IllegalArgumentException::class.java) { feature.recover(completed(badCounter), badCounter, selection(1 to 1)) }
        assertThrows(IllegalArgumentException::class.java) {
            feature.recover(completed(actor, ActorId("other")), actor, selection(1 to 1))
        }
        val rest = completed(actor)
        val stale = actor.changeHealth(HealthChange.Damage(actor.actor.tempHp.value + actor.actor.hp.value - 2))
        assertEquals(2, stale.actor.hp.value)
        assertThrows(IllegalArgumentException::class.java) {
            feature.recover(rest, stale, selection(1 to 1))
        }
        assertEquals(3, actor.actor.hp.value)
    }
}

internal class ArcaneRecoveryRestTest : ArcaneRecoveryFixture() {
    @Test
    fun shortRestDoesNotRefreshButLongRestRefreshesTheDailyUse() {
        val actor = withSlots(slot(1, 2))
        val rest = completed(actor)
        val spent = feature.recover(rest, actor, selection(1 to 1))
        val short = completed(spent).recoverFeatures(spent, profile)
        assertEquals(Counter(0, 1), feature.uses(short))
        val long = start(short).sleep(480).done().combatant
        assertEquals(Counter(1, 1), feature.uses(long))
        val recast = long.copy(actor = spent.actor)
        assertEquals(Counter(0, 1), feature.uses(feature.recover(completed(recast), recast, selection(1 to 1))))
    }
}
