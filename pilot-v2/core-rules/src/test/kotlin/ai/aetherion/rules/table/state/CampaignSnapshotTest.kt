package ai.aetherion.rules

import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots
import ai.aetherion.domain.WorldEntity
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CampaignSnapshotTest {
    @Test
    fun `caller mutation cannot alter actor concentration or spell slot snapshots`() {
        val spell = SpellId("spell-1")
        val slot = SpellSlots(SpellCircle(1), SlotCount(1), SlotCount(2))
        val concentrations = mutableListOf(spell)
        val slots = mutableListOf(slot)
        val actor = ActorStateCodec.restore(
            StateInvariantFixtures.actorId,
            HitPoints(8),
            HitPoints(10),
            activeConcentrations = concentrations,
            slots = slots,
        )
        concentrations.clear()
        slots.clear()
        assertEquals(listOf(spell), actor.activeConcentrations)
        assertEquals(listOf(slot), actor.slots)
    }

    @Test
    fun `caller mutation cannot alter campaign actor and entity snapshots`() {
        val actor = StateInvariantFixtures.actor()
        val entity = WorldEntity(EntityId("entity-1"))
        val actors = mutableListOf(actor)
        val entities = mutableListOf(entity)
        val state = CampaignState(actors, entities)
        actors.clear()
        entities.clear()
        assertEquals(listOf(actor), state.actors)
        assertEquals(listOf(entity), state.entities)
    }

    @Test
    fun `read only collections also reject writes through mutable casts`() {
        val actor = ActorStateCodec.restore(
            StateInvariantFixtures.actorId,
            HitPoints(8),
            HitPoints(10),
            activeConcentrations = listOf(SpellId("spell-1")),
            slots = listOf(SpellSlots(SpellCircle(1), SlotCount(0), SlotCount(2))),
        )
        val state = CampaignState(listOf(actor), listOf(WorldEntity(EntityId("entity-1"))))
        assertThrows(UnsupportedOperationException::class.java) { (state.actors as MutableList<*>).clear() }
        assertThrows(UnsupportedOperationException::class.java) { (state.entities as MutableList<*>).clear() }
        assertThrows(UnsupportedOperationException::class.java) { (actor.slots as MutableList<*>).clear() }
        assertThrows(UnsupportedOperationException::class.java) {
            (actor.activeConcentrations as MutableList<*>).clear()
        }
        assertEquals(1, state.actors.size)
        assertEquals(1, state.entities.size)
        StateInvariantChecker().check(state)
    }
}
