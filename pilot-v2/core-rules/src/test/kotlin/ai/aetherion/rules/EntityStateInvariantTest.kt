package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.KeyComponent
import ai.aetherion.domain.WorldEntity
import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class EntityStateInvariantTest {
    private val checker = StateInvariantChecker()
    private val fixture = StateInvariantFixtures

    @Test
    fun `entity identifiers must be unique`() {
        val entity = WorldEntity(EntityId("entity-1"))
        rejects(listOf(entity, entity))
    }

    @Test
    fun `container cannot reference absent entity`() {
        rejects(listOf(fixture.container("bag", "missing")))
    }

    @Test
    fun `key cannot reference absent entity`() {
        rejects(listOf(WorldEntity(EntityId("key"), components = listOf(KeyComponent(EntityId("missing"))))))
    }

    @Test
    fun `equipment cannot reference absent actor`() {
        rejects(listOf(fixture.equipment("sword", 1, equippedBy = ActorId("missing"))))
    }

    @Test
    fun `container cannot contain itself`() {
        rejects(listOf(fixture.container("bag", "bag")))
    }

    @Test
    fun `cycles across multiple nested containers are rejected`() {
        rejects(listOf(fixture.container("a", "b"), fixture.container("b", "c"), fixture.container("c", "a")))
    }

    @Test
    fun `equipment cannot occupy more than two hands across entities`() {
        rejects(
            listOf(
                fixture.equipment("greatsword", 2, equippedBy = fixture.actorId),
                fixture.equipment("dagger", 1, EquipSlot.OFF_HAND, fixture.actorId),
            ),
        )
    }

    @Test
    fun `valid nested containers keys and two equipped hands are accepted`() {
        val entities = listOf(
            fixture.container("outer", "inner"),
            fixture.container("inner", "key"),
            WorldEntity(EntityId("key"), components = listOf(KeyComponent(EntityId("outer")))),
            fixture.equipment("sword", 1, equippedBy = fixture.actorId),
            fixture.equipment("dagger", 1, EquipSlot.OFF_HAND, fixture.actorId),
        )
        assertDoesNotThrow { checker.check(CampaignState(listOf(fixture.actor()), entities)) }
    }

    private fun rejects(entities: List<WorldEntity>) {
        val state = CampaignState(listOf(fixture.actor()), entities)
        assertThrows(IllegalArgumentException::class.java) { checker.check(state) }
    }
}
