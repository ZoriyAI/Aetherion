package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class RecklessAttackTest {
    private val f = DefensiveActionFixture
    private val attack = f.self.copy(target = f.enemy)

    @Test
    fun `declaration is part of first roll and gives advantage to strength without spending resources`() {
        val state = f.state()
        assertTrue(state.canDeclareReckless(f.hero))
        val result = f.engine(2, 19).apply(
            state,
            attack,
            Effect.AttackRoll(0, f.clear, attackAbility = CheckAbility.STR, reckless = true),
        )
        assertTrue(result.isReckless(f.hero))
        assertFalse(result.canDeclareReckless(f.hero))
        assertEquals(setOf(f.hero), result.recklessAttacks.attacksMade)
        assertEquals(state.fighters, result.fighters)
        assertEquals(19, result.test?.natural)
        assertTrue(requireNotNull(result.test).advantage)
        assertThrows(IllegalArgumentException::class.java) {
            f.engine().apply(result, attack, Effect.AttackRoll(0, f.clear, reckless = true))
        }
    }

    @Test
    fun `declining first roll forecloses later declaration even after a miss`() {
        val result = f.engine(1).apply(f.state(), attack, Effect.AttackRoll(0, f.clear))
        assertFalse(requireNotNull(result.test).success)
        assertFalse(result.isReckless(f.hero))
        assertFalse(result.canDeclareReckless(f.hero))
        assertThrows(IllegalArgumentException::class.java) {
            f.engine().apply(result, attack, Effect.AttackRoll(0, f.clear, reckless = true))
        }
    }

    @Test
    fun `first dexterity roll may declare but its benefit applies only to later strength rolls`() {
        val first = f.engine(12).apply(
            f.state(),
            attack,
            Effect.AttackRoll(0, f.clear, attackAbility = CheckAbility.DEX, reckless = true),
        )
        assertTrue(first.isReckless(f.hero))
        assertFalse(requireNotNull(first.test).advantage)
        val later = f.engine(2, 19).apply(first, attack, Effect.AttackRoll(0, f.clear, attackAbility = CheckAbility.STR))
        assertTrue(requireNotNull(later.test).advantage)
        assertEquals(19, later.test?.natural)
        val dex = f.engine(2).apply(later, attack, Effect.AttackRoll(0, f.clear, attackAbility = CheckAbility.DEX))
        assertFalse(requireNotNull(dex.test).advantage)
        val unknown = f.engine(2).apply(dex, attack, Effect.AttackRoll(0, f.clear))
        assertFalse(requireNotNull(unknown.test).advantage)
        assertTrue(unknown.isReckless(f.hero))
    }

    @Test
    fun `another actors turn or absent actor cannot grant declaration right`() {
        val state = f.state()
        assertFalse(state.canDeclareReckless(f.enemy))
        assertFalse(state.canDeclareReckless(ActorId("absent")))
        assertThrows(IllegalArgumentException::class.java) {
            f.engine().apply(state, f.attack, Effect.AttackRoll(0, f.clear, reckless = true))
        }
        val reaction = f.engine(12).apply(state, f.attack, Effect.AttackRoll(0, f.clear))
        assertTrue(f.start(reaction, f.enemy).canDeclareReckless(f.enemy))
    }

    @Test
    fun `incapacitation and pending decisions block declaration before dice`() {
        val initial = f.state()
        val blocked = listOf(
            f.condition(initial, Condition.INCAPACITATED, true),
            initial.copy(awaitingConcentration = f.attack),
            f.engine().apply(initial, f.attack, Effect.OpenReactionWindow(Effect.Heal(1))),
        )
        blocked.forEach { assertFalse(it.canDeclareReckless(f.hero)) }
    }
}
