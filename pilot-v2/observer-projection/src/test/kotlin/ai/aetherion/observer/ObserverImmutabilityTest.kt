package ai.aetherion.observer

import ai.aetherion.domain.RollKind
import ai.aetherion.rules.RollDifficulty
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class ObserverImmutabilityTest {
    @Test
    fun `input snapshots detach caller collections and output forbids mutation`() {
        val visibility = mutableSetOf(alice)
        val knowledge = mutableMapOf(alice to EntityKnowledge(personalAlias = "Mine"))
        val entity = fixtureEntity(knowledge, visibility)
        val entities = mutableListOf(entity)
        val rolls = mutableListOf(ProjectionRoll(alice, RollDifficulty.resolve(RollKind.DEATH_SAVE)))
        val input = ProjectionInput(1, entities, rolls)
        visibility += bob
        knowledge[alice] = EntityKnowledge(personalAlias = "Changed")
        entities.clear()
        rolls.clear()
        val view = ObserverProjection().project(input, alice)
        assertEquals(1, view.entities.size)
        assertEquals(1, view.rolls.size)
        assertEquals("Mine", view.entities.single().personalAlias)
        assertEquals(0, ObserverProjection().project(input, bob).entities.size)
        assertThrows(UnsupportedOperationException::class.java) { (view.entities as MutableList).clear() }
        assertThrows(UnsupportedOperationException::class.java) { (view.rolls as MutableList).clear() }
        assertThrows(UnsupportedOperationException::class.java) { (entity.knowledge as MutableMap).clear() }
    }

    @Test
    fun `input rejects ambiguous public and internal identities`() {
        val entity = fixtureEntity()
        assertThrows(IllegalArgumentException::class.java) { ProjectionInput(0, listOf(entity, entity)) }
        assertThrows(IllegalArgumentException::class.java) { ProjectionInput(-1, listOf(entity)) }
        assertThrows(IllegalArgumentException::class.java) { EntityRef("secret-item-name") }
        assertThrows(IllegalArgumentException::class.java) { EntityRef("1-1-1-1-1") }
        assertThrows(IllegalArgumentException::class.java) { AppearanceKey(" ") }
        assertThrows(IllegalArgumentException::class.java) { EntityKnowledge(personalAlias = " ") }
    }
}
