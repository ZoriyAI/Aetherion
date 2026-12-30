package ai.aetherion.rules

import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots
import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class ActorStateInvariantTest {
    private val checker = StateInvariantChecker()
    private val actorId = StateInvariantFixtures.actorId

    @Test
    fun `valid zero hp and temporary hp independent of maximum are accepted`() {
        val actor = ActorStateCodec.restore(
            actorId,
            HitPoints(0),
            HitPoints(10),
            tempHp = HitPoints(20),
            activeConcentrations = listOf(SpellId("spell-1")),
            slots = listOf(SpellSlots(SpellCircle(1), SlotCount(2), SlotCount(2))),
        )
        assertDoesNotThrow { checker.check(CampaignState(listOf(actor))) }
    }

    @Test
    fun `current hp cannot exceed maximum`() {
        // Инвариант перенесён на границу конструирования: кодек отвергает снимок
        // ещё до того, как состояние сможет появиться. Checker остаётся вторым рубежом.
        assertThrows(IllegalArgumentException::class.java) {
            ActorStateCodec.restore(actorId, HitPoints(11), HitPoints(10))
        }
    }

    @Test
    fun `spent spell slots cannot exceed available slots`() {
        assertThrows(IllegalArgumentException::class.java) {
            ActorStateCodec.restore(
                actorId,
                HitPoints(8),
                HitPoints(10),
                slots = listOf(SpellSlots(SpellCircle(1), SlotCount(3), SlotCount(2))),
            )
        }
    }

    @Test
    fun `one actor cannot have duplicate spell slot circles`() {
        val slots = SpellSlots(SpellCircle(1), SlotCount(0), SlotCount(2))
        assertThrows(IllegalArgumentException::class.java) {
            ActorStateCodec.restore(actorId, HitPoints(8), HitPoints(10), slots = listOf(slots, slots))
        }
    }

    @Test
    fun `multiple distinct concentration effects are rejected`() {
        assertThrows(IllegalArgumentException::class.java) {
            ActorStateCodec.restore(
                actorId,
                HitPoints(8),
                HitPoints(10),
                activeConcentrations = listOf(SpellId("spell-1"), SpellId("spell-2")),
            )
        }
    }

    @Test
    fun `duplicate concentration entries are rejected too`() {
        val spell = SpellId("spell-1")
        assertThrows(IllegalArgumentException::class.java) {
            ActorStateCodec.restore(
                actorId,
                HitPoints(8),
                HitPoints(10),
                activeConcentrations = listOf(spell, spell),
            )
        }
    }

    @Test
    fun `actor identifiers must be unique`() {
        val actor = StateInvariantFixtures.actor()
        assertThrows(IllegalArgumentException::class.java) {
            checker.check(CampaignState(listOf(actor, actor)))
        }
    }
}
