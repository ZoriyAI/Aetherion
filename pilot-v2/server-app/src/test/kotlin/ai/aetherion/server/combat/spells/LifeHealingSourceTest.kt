package ai.aetherion.server

import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellClass
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class LifeHealingSourceTest : HealingFixture() {
    @Test
    fun trustedExplicitHigherCircleCureUsesItsActualSlotForTheLifeBonus() {
        val source = PreparedCureWounds(SpellClass.CLERIC, scores, SpellCircle(2), HeroSubclass.LIFE)
        faces.addAll(listOf(1, 1, 1, 1))
        val result = state(1).use(source)
        assertEquals(7, result.restored.value)
        assertEquals(listOf(0, 1), result.state.fighters.getValue(trigger.source).actor.slots.map { it.used.value })
        assertEquals(listOf(8, 8, 8, 8), thrown)
    }

    @Test
    fun otherTraditionsCannotClaimTheLifeClericFeatureAndPotionHealingStaysUnchanged() {
        assertThrows(IllegalArgumentException::class.java) { cure.copy(subclass = HeroSubclass.LIFE) }
        faces.addAll(listOf(1, 2))
        assertEquals(5, state(1).use(potion).restored.value)
        assertEquals(listOf(4, 4), thrown)
    }
}
