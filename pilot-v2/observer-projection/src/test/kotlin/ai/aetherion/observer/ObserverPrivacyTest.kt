package ai.aetherion.observer

import ai.aetherion.domain.Feet
import ai.aetherion.domain.HitPoints
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ObserverPrivacyTest {
    private val projection = ObserverProjection()

    @Test
    fun `foreign HP AC magic blueprint and internal identity never leave projection`() {
        val input = ProjectionInput(3, listOf(fixtureEntity()))
        val view = projection.project(input, bob)
        val item = view.entities.single()
        assertEquals(unknown, item.appearanceKey)
        assertEquals(MagicDetection.UNKNOWN, item.magicDetection)
        assertNull(item.hp)
        assertNull(item.maxHp)
        assertNull(item.armorClass)
        assertNull(item.personalAlias)
        assertEquals(Feet(20), item.visibleLightBrightFt)
        assertEquals(Feet(40), item.visibleLightDimFt)
        val outgoing = view.entities.toString()
        listOf("secret-legacy", "secret-staff", "ACTIVE", "blueprint", "activeEffect").forEach {
            assertFalse(outgoing.contains(it), outgoing)
        }
    }

    @Test
    fun `aliases and evidence are actor scoped even for an owned shared object`() {
        val item = fixtureEntity(
            mapOf(
                alice to EntityKnowledge(IdentityKnowledge.IDENTIFIED, MagicDetection.UNKNOWN, "My lamp"),
                bob to EntityKnowledge(magicDetection = MagicDetection.DETECTED, personalAlias = "Odd stick"),
            ),
        )
        val input = ProjectionInput(8, listOf(item))
        val a = projection.project(input, alice).entities.single()
        val b = projection.project(input, bob).entities.single()
        assertEquals("My lamp", a.personalAlias)
        assertEquals(identified, a.appearanceKey)
        assertEquals(MagicDetection.UNKNOWN, a.magicDetection)
        assertEquals(HitPoints(7), a.hp)
        assertEquals("Odd stick", b.personalAlias)
        assertEquals(unknown, b.appearanceKey)
        assertEquals(MagicDetection.DETECTED, b.magicDetection)
        assertNull(b.hp)
        assertEquals(IdentityKnowledge.UNIDENTIFIED, b.identity)
    }

    @Test
    fun `invisible entities remain absent even for owners or identified observers`() {
        val entity = fixtureEntity(
            mapOf(alice to EntityKnowledge(IdentityKnowledge.IDENTIFIED)),
            visible = setOf(bob),
        )
        val input = ProjectionInput(0, listOf(entity))
        assertTrue(projection.project(input, alice).entities.isEmpty())
        assertEquals(1, projection.project(input, bob).entities.size)
    }

    @Test
    fun `unknown detection is distinct from confirmed absence`() {
        val input = ProjectionInput(
            0,
            listOf(
                fixtureEntity(
                    mapOf(
                        bob to EntityKnowledge(magicDetection = MagicDetection.CONFIRMED_NONMAGICAL),
                    ),
                ),
            ),
        )
        assertEquals(MagicDetection.UNKNOWN, projection.project(input, alice).entities.single().magicDetection)
        assertEquals(MagicDetection.CONFIRMED_NONMAGICAL, projection.project(input, bob).entities.single().magicDetection)
    }
}
