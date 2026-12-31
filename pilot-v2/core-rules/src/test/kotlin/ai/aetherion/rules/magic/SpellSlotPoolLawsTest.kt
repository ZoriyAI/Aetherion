package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/**
 * Deterministic contract matrices for [SpellSlotPool], independent of class recovery eligibility.
 * Full actor equality pins profile order, capacities, vitality, identity and concentration as well
 * as usage; each transition must preserve its input even when a later selection entry is invalid.
 */
internal class SpellSlotPoolLawsTest {
    @Test
    fun spendingMatrixChangesOnlyTheRequestedUsageAndAcceptsExactlyTheAvailableRange() {
        val profiles = listOf(
            listOf(slot(9, 0, 0), slot(2, 1, 3), slot(5, 2, 2)),
            listOf(slot(5, 3, 5), slot(9, 1, 4), slot(2, 0, 1)),
        )
        for (profile in profiles) {
            assertSpendingProfile(profile)
        }
    }

    @Test
    fun exactRecoveryMatrixRequiresEveryCountAndLeavesUnselectedCirclesIntact() {
        val profile = listOf(slot(5, 3, 5), slot(2, 2, 4), slot(9, 1, 2))
        val before = actor(profile)
        val pool = SpellSlotPool(before)
        for (fifth in 0..4) {
            for (second in 0..3) {
                assertExactRecoveryCase(pool, fifth, second)
                assertEquals(actor(profile), before)
            }
        }
        val absentAfterValid = linkedMapOf(SpellCircle(5) to SlotCount(1), SpellCircle(8) to SlotCount(1))
        assertThrows(IllegalArgumentException::class.java) { pool.recoverExactly(absentAfterValid) }
        assertEquals(actor(profile), before)
        assertEquals(
            actor(listOf(slot(5, 2, 5), slot(2, 1, 4), slot(9, 1, 2))),
            pool.recoverExactly(mapOf(SpellCircle(5) to SlotCount(1), SpellCircle(2) to SlotCount(1))),
        )
    }

    @Test
    fun automaticRecoveryMatrixSaturatesEachCircleSeparatelyAndFullRecoveryIsIdempotent() {
        val profile = listOf(slot(5, 3, 5), slot(2, 2, 4), slot(9, 1, 2))
        val before = actor(profile)
        val pool = SpellSlotPool(before)
        for (fifth in listOf(0, 1, 3, Int.MAX_VALUE)) {
            for (second in listOf(0, 1, 2, Int.MAX_VALUE)) {
                val expected = listOf(slot(5, maxOf(0, 3 - fifth), 5), slot(2, maxOf(0, 2 - second), 4), slot(9, 1, 2))
                val allowance = mapOf(SpellCircle(5) to SlotCount(fifth), SpellCircle(2) to SlotCount(second))
                assertEquals(actor(expected), pool.restoreUpTo(allowance))
                assertEquals(actor(profile), before)
            }
        }
        assertEquals(before, pool.restoreUpTo(emptyMap()))
        assertThrows(IllegalArgumentException::class.java) {
            pool.restoreUpTo(linkedMapOf(SpellCircle(5) to SlotCount(1), SpellCircle(8) to SlotCount(0)))
        }
        val cleared = actor(listOf(slot(5, 0, 5), slot(2, 0, 4), slot(9, 0, 2)))
        assertEquals(cleared, pool.restoreAll())
        assertEquals(cleared, SpellSlotPool(cleared).restoreAll())
        assertEquals(actor(profile), before)
    }

    @Test
    fun exactIntegerMaximumCanBeReachedAndRecoveredWithoutChangingAnotherCircle() {
        val profile = listOf(slot(9, 2, 3), slot(2, Int.MAX_VALUE - 7, Int.MAX_VALUE), slot(5, 1, 4))
        val before = actor(profile)
        val fullProfile = listOf(slot(9, 2, 3), slot(2, Int.MAX_VALUE, Int.MAX_VALUE), slot(5, 1, 4))
        val full = SpellSlotPool(before).spend(SpellCircle(2), SlotCount(7))
        assertEquals(actor(fullProfile), full)
        assertThrows(IllegalArgumentException::class.java) { SpellSlotPool(before).spend(SpellCircle(2), SlotCount(8)) }
        assertEquals(before, SpellSlotPool(full).recoverExactly(mapOf(SpellCircle(2) to SlotCount(7))))
        val emptyTarget = actor(listOf(slot(9, 2, 3), slot(2, 0, Int.MAX_VALUE), slot(5, 1, 4)))
        assertEquals(emptyTarget, SpellSlotPool(full).recoverExactly(mapOf(SpellCircle(2) to SlotCount(Int.MAX_VALUE))))
        assertEquals(emptyTarget, SpellSlotPool(full).restoreUpTo(mapOf(SpellCircle(2) to SlotCount(Int.MAX_VALUE))))
        assertEquals(actor(profile), before)
        assertEquals(actor(fullProfile), full)
    }

    /** Visits every target/count pair while retaining the original profile as an immutability oracle. */
    private fun assertSpendingProfile(profile: List<SpellSlots>) {
        val before = actor(profile)
        for (target in profile) {
            for (amount in 0..6) {
                assertSpendingCase(before, target, amount)
                assertEquals(actor(profile), before)
            }
        }
    }

    /** Pins both acceptance and the complete result for one independent spend request. */
    private fun assertSpendingCase(before: ActorState, target: SpellSlots, amount: Int) {
        val pool = SpellSlotPool(before)
        if (amount > 0 && amount <= target.max.value - target.used.value) {
            assertEquals(actor(spentProfile(before.slots, target, amount)), pool.spend(target.circle, SlotCount(amount)))
        } else {
            assertThrows(IllegalArgumentException::class.java) { pool.spend(target.circle, SlotCount(amount)) }
        }
    }

    /** Builds the expected profile without changing order or any unselected slot. */
    private fun spentProfile(profile: List<SpellSlots>, target: SpellSlots, amount: Int): List<SpellSlots> = profile.map {
        if (it.circle == target.circle) it.copy(used = SlotCount(it.used.value + amount)) else it
    }

    /** Keeps the exact-recovery admission oracle independent of the pool's implementation. */
    private fun assertExactRecoveryCase(pool: SpellSlotPool, fifth: Int, second: Int) {
        val selection = linkedMapOf(SpellCircle(5) to SlotCount(fifth), SpellCircle(2) to SlotCount(second))
        if (fifth in 1..3 && second in 1..2) {
            val expected = listOf(slot(5, 3 - fifth, 5), slot(2, 2 - second, 4), slot(9, 1, 2))
            assertEquals(actor(expected), pool.recoverExactly(selection))
        } else {
            assertThrows(IllegalArgumentException::class.java) { pool.recoverExactly(selection) }
        }
    }

    private fun slot(circle: Int, used: Int, maximum: Int) = SpellSlots(SpellCircle(circle), SlotCount(used), SlotCount(maximum))

    /** Nondefault unrelated facts make accidental state reconstruction visible to full equality. */
    private fun actor(slots: List<SpellSlots>): ActorState = ActorStateCodec.restore(
        id = ActorId("slot-laws"),
        hp = HitPoints(7),
        maxHp = HitPoints(19),
        tempHp = HitPoints(3),
        activeConcentrations = listOf(SpellId("slot-laws-concentration")),
        slots = slots,
    )
}
