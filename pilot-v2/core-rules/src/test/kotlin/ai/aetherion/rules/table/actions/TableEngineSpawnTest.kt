package ai.aetherion.rules

import ai.aetherion.domain.Blueprint
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.DomainEvent
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.KeyComponent
import ai.aetherion.domain.LightEmitterComponent
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class TableEngineSpawnTest {
    private val engine = TableEngine()

    @Test
    fun `spawn instantiates blueprint and returns creation event without changing old state`() {
        val light = LightEmitterComponent(Feet(20), Feet(40))
        val blueprint = Blueprint(BlueprintId("lamp"), listOf(light))
        val state = CampaignState(listOf(StateInvariantFixtures.actor()))
        val id = EntityId("instance-1")
        val accepted = assertInstanceOf(CommandResult.Accepted::class.java, engine.spawn(state, blueprint, id))
        val entity = accepted.state.entities.single()
        assertNotSame(state, accepted.state)
        assertTrue(state.entities.isEmpty())
        assertEquals(id, entity.id)
        assertEquals(blueprint.id, entity.blueprintId)
        assertEquals(light, entity.get<LightEmitterComponent>())
        assertEquals(DomainEvent.EntityCreated(id), accepted.event)
        assertEquals(listOf(light), blueprint.components)
        assertEquals(state.actors, accepted.state.actors)
    }

    @Test
    fun `duplicate spawn id is rejected with identical old state`() {
        val blueprint = Blueprint(BlueprintId("lamp"), listOf(LightEmitterComponent(Feet(20), Feet(40))))
        val id = EntityId("instance-1")
        val state = CampaignState(listOf(StateInvariantFixtures.actor()), listOf(blueprint.instantiate(id)))
        val before = state.entities.single()
        val rejected = assertInstanceOf(CommandResult.Rejected::class.java, engine.spawn(state, blueprint, id))
        assertSame(state, rejected.state)
        assertSame(before, state.entities.single())
        assertEquals(1, state.entities.size)
    }

    @Test
    fun `spawn which introduces unknown key reference is rejected atomically`() {
        val blueprint = Blueprint(BlueprintId("key"), listOf(KeyComponent(EntityId("missing"))))
        val state = CampaignState(listOf(StateInvariantFixtures.actor()))
        val result = engine.spawn(state, blueprint, EntityId("key-instance"))
        val rejected = assertInstanceOf(CommandResult.Rejected::class.java, result)
        assertSame(state, rejected.state)
        assertTrue(state.entities.isEmpty())
        val key = blueprint.components.filterIsInstance<KeyComponent>().single()
        assertEquals(EntityId("missing"), key.unlocksEntityId)
    }
}
