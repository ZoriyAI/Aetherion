package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Uses current armor and damage modifiers to establish when an admitted attack actually consumes the rider. */
internal class BarbarianFrenzyResolutionTest {
    private val f = FrenzyFixture

    @Test
    fun `defensive reaction converting provisional hit to miss preserves readiness`() {
        val rolled = f.roll(f.state(), reckless = true, faces = intArrayOf(2, 12))
        assertTrue(requireNotNull(rolled.test).success)
        val key = ModifierId("test:frenzy-defense")
        val engine = f.base.engine()
        val opened = engine.apply(rolled, f.attack, Effect.OpenReactionWindow(Effect.RegisterModifier(key, Modifier.AcBonus(5))))
        val defended = engine.respond(opened, f.base.enemy, opened.version, true)
        assertEquals(0, defended.fighters.getValue(f.base.enemy).resources.getValue(Resource(Pool.REACTION)).left)
        val missed = f.damage(defended, faces = intArrayOf())
        assertNull(missed.impact)
        val restored = engine.apply(missed, f.attack, Effect.RegisterModifier(key, null))
        val hit = f.damage(f.roll(restored))
        assertEquals(2, hit.impact?.firstHitDice)
        assertEquals(20, hit.impact?.rolled)
    }

    @Test
    fun `immunity still consumes first confirmed hit`() {
        val initial = f.state()
        val target = initial.fighters.getValue(f.base.enemy)
        val key = ModifierId("test:frenzy-immunity")
        val immune = initial.replace(target.copy(modifiers = mapOf(key to Modifier.Immune(DamageType.SLASHING))))
        val first = f.damage(f.roll(immune, reckless = true))
        assertEquals(2, first.impact?.firstHitDice)
        assertEquals(20, first.impact?.rolled)
        assertEquals(0, first.impact?.taken)
        assertEquals(target.actor.hp, first.fighters.getValue(f.base.enemy).actor.hp)
        val removed = f.base.engine().apply(first, f.attack, Effect.RegisterModifier(key, null))
        val second = f.damage(f.roll(removed), faces = intArrayOf(4))
        assertEquals(0, second.impact?.firstHitDice)
        assertEquals(9, second.impact?.taken)
    }

    @Test
    fun `rider participates in one reduction and resistance calculation`() {
        val initial = f.state()
        val target = initial.fighters.getValue(f.base.enemy)
        val defended = initial.replace(
            target.copy(
                modifiers = mapOf(
                    ModifierId("test:frenzy-reduction") to Modifier.Reduction(3),
                    ModifierId("test:frenzy-resistance") to Modifier.Resistance(DamageType.SLASHING),
                ),
            ),
        )
        val result = f.damage(f.roll(defended, reckless = true))
        assertEquals(2, result.impact?.firstHitDice)
        assertEquals(20, result.impact?.rolled)
        assertEquals(17, result.impact?.afterReduction)
        assertEquals(8, result.impact?.afterResistance)
        assertEquals(8, result.impact?.taken)
        assertEquals(92, result.fighters.getValue(f.base.enemy).actor.hp.value)
    }

    @Test
    fun `disadvantage canceling reckless advantage does not cancel rider`() {
        val poisoned = f.base.condition(f.state(), Condition.POISONED, true)
        val rolled = f.roll(poisoned, reckless = true, faces = intArrayOf(19))
        val test = requireNotNull(rolled.test)
        assertFalse(test.advantage || test.disadvantage)
        val result = f.damage(rolled)
        assertEquals(2, result.impact?.firstHitDice)
        assertEquals(20, result.impact?.rolled)
    }
}
