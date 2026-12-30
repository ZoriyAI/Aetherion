package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CharacterHealthTest {
    @Test
    fun `a single mechanical trait changes maximum hp by level independently of language`() {
        val toughness = DwarvenToughnessModifier
        val health = CharacterHealth(listOf(toughness))
        for (i in 1..20) {
            val level = CharacterLevel(i)
            val base = HitPoints(12)
            assertEquals(base, health.maximum(level, base, emptySet()))
            assertEquals(HitPoints(12 + i), health.maximum(level, base, setOf(toughness.id)))
        }
        assertThrows(IllegalArgumentException::class.java) { CharacterHealth(listOf(toughness, toughness)) }
        assertThrows(IllegalArgumentException::class.java) {
            health.maximum(CharacterLevel(1), HitPoints(12), setOf(ModifierId("unknown")))
        }
    }
}
