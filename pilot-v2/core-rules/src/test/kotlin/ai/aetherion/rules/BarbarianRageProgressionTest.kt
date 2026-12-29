package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class BarbarianRageProgressionTest {
    private val fixture = DefensiveActionFixture
    private val stock = Resource(Pool.RAGE)

    @Test
    fun `fourth level retains all spent rages and the same damage bonus`() {
        val rule = BarbarianRage(CharacterLevel(4))
        val actor = fixture.state().fighters.getValue(fixture.hero)
        assertEquals(3, rule.maximum)
        assertEquals(2, rule.damageBonus)
        for (left in 0..3) {
            val before = actor.copy(resources = actor.resources + (stock to Counter(left, 3)))
            assertEquals(Counter(left, 3), rule.uses(before))
        }
        assertEquals(rule.maximum, BarbarianRage(CharacterLevel(5)).maximum)
        assertThrows(IllegalArgumentException::class.java) { BarbarianRage(CharacterLevel(6)) }
    }

    @Test
    fun `third level has three rages without changing rage damage or spending stock on read`() {
        val rule = BarbarianRage(CharacterLevel(3))
        val before = fixture.state()
        val actor = before.fighters.getValue(fixture.hero)
        assertEquals(Counter(3, 3), rule.uses(actor))
        assertEquals(2, rule.damageBonus)
        assertFalse(stock in actor.resources)
        val after = rule.start(before, fixture.hero, false)
        assertEquals(Counter(2, 3), rule.uses(after.fighters.getValue(fixture.hero)))
        assertFalse(stock in before.fighters.getValue(fixture.hero).resources)
    }

    @Test
    fun `third level rejects stale maximum rather than restoring spent rages`() {
        val rule = BarbarianRage(CharacterLevel(3))
        val actor = fixture.state().fighters.getValue(fixture.hero)
        assertThrows(IllegalArgumentException::class.java) {
            rule.uses(actor.copy(resources = actor.resources + (stock to Counter(1, 2))))
        }
        assertEquals(Counter(0, 3), rule.uses(actor.copy(resources = actor.resources + (stock to Counter(0, 3)))))
    }
}
