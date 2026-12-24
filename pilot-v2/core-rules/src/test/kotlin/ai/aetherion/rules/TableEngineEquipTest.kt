package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.DomainEvent
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.RuleRejection
import ai.aetherion.domain.WorldEntity
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test

class TableEngineEquipTest {
    private val engine = TableEngine()
    private val fixture = StateInvariantFixtures

    @Test
    fun `equip returns a new entity and event while preserving old components`() {
        val entity = fixture.equipment("sword", 1)
        val state = CampaignState(listOf(fixture.actor()), listOf(entity))
        val result = engine.equip(state, fixture.actorId, entity.id)
        val accepted = assertInstanceOf(CommandResult.Accepted::class.java, result)
        val updated = accepted.state.entities.single()
        assertNotSame(state, accepted.state)
        assertNotSame(entity, updated)
        assertSame(entity, state.entities.single())
        assertNull(entity.get<EquippableComponent>()?.equippedBy)
        assertEquals(fixture.actorId, updated.get<EquippableComponent>()?.equippedBy)
        assertEquals(DomainEvent.Equipped(fixture.actorId, entity.id), accepted.event)
        assertEquals(state.actors, accepted.state.actors)
    }

    @Test
    fun `unknown actor is rejected without touching equipment`() {
        val entity = fixture.equipment("sword", 1)
        val state = CampaignState(listOf(fixture.actor()), listOf(entity))
        rejects(state, ActorId("missing"), entity.id)
        assertNull(entity.get<EquippableComponent>()?.equippedBy)
    }

    @Test
    fun `unknown entity is rejected with the identical state`() {
        val state = CampaignState(listOf(fixture.actor()))
        rejects(state, fixture.actorId, EntityId("missing"))
    }

    @Test
    fun `entity without equipment component is rejected`() {
        val entity = WorldEntity(EntityId("stone"))
        val state = CampaignState(listOf(fixture.actor()), listOf(entity))
        rejects(state, fixture.actorId, entity.id)
        assertEquals(emptyList<Any>(), entity.components)
    }

    @Test
    fun `equipping a third hand is rejected atomically`() {
        val sword = fixture.equipment("greatsword", 2, equippedBy = fixture.actorId)
        val dagger = fixture.equipment("dagger", 1, EquipSlot.OFF_HAND)
        val state = CampaignState(listOf(fixture.actor()), listOf(sword, dagger))
        rejects(state, fixture.actorId, dagger.id)
        assertSame(sword, state.entities[0])
        assertSame(dagger, state.entities[1])
        assertNull(dagger.get<EquippableComponent>()?.equippedBy)
        assertEquals(fixture.actorId, sword.get<EquippableComponent>()?.equippedBy)
    }

    @Test
    fun `equipping an already equipped item is rejected with explicit reason`() {
        val entity = fixture.equipment("sword", 1, equippedBy = fixture.actorId)
        val state = CampaignState(listOf(fixture.actor()), listOf(entity))
        val result = assertInstanceOf(
            CommandResult.Rejected::class.java,
            engine.equip(state, fixture.actorId, entity.id),
        )
        assertSame(state, result.state)
        assertEquals(RuleRejection.ALREADY_EQUIPPED, result.reason)
        assertSame(entity, result.state.entities.single())
    }

    private fun rejects(state: CampaignState, actorId: ActorId, entityId: EntityId) {
        val result = assertInstanceOf(CommandResult.Rejected::class.java, engine.equip(state, actorId, entityId))
        assertSame(state, result.state)
    }
}
