package ai.aetherion.rules

import ai.aetherion.domain.ModifierId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class RecklessAttackModifiersTest {
    private val f = DefensiveActionFixture
    private val attack = f.self.copy(target = f.enemy)

    private fun active(): CombatState = f.engine(12, 19).apply(
        f.state(),
        attack,
        Effect.AttackRoll(0, f.clear, attackAbility = CheckAbility.STR, reckless = true),
    )

    @Test
    fun `incoming attacks have advantage for any ability or an untyped spell attack`() {
        for (ability in listOf(CheckAbility.STR, CheckAbility.DEX, CheckAbility.INT, null)) {
            val result = f.engine(2, 19).apply(active(), f.attack, Effect.AttackRoll(0, f.clear, attackAbility = ability))
            assertTrue(requireNotNull(result.test).advantage)
            assertEquals(19, result.test?.natural)
        }
    }

    @Test
    fun `disadvantage cancels reckless strength advantage and leaves declaration active`() {
        val blinded = f.condition(f.state(), Condition.BLINDED, true)
        val result = f.engine(12).apply(
            blinded,
            attack,
            Effect.AttackRoll(0, f.clear, attackAbility = CheckAbility.STR, reckless = true),
        )
        val test = requireNotNull(result.test)
        assertFalse(test.advantage || test.disadvantage)
        assertEquals(12, test.natural)
        assertTrue(result.isReckless(f.hero))
    }

    @Test
    fun `incoming disadvantage cancels the target drawback and multiple advantages still roll only twice`() {
        val state = active()
        val unit = state.fighters.getValue(f.enemy)
        val disadvantage = state.replace(unit.copy(modifiers = mapOf(ModifierId("test:disadvantage") to Modifier.Disadvantage)))
        val canceled = requireNotNull(f.engine(12).apply(disadvantage, f.attack, Effect.AttackRoll(0, f.clear)).test)
        assertFalse(canceled.advantage || canceled.disadvantage)
        val advantage = state.replace(unit.copy(modifiers = mapOf(ModifierId("test:advantage") to Modifier.Advantage)))
        val doubled = requireNotNull(f.engine(2, 19).apply(advantage, f.attack, Effect.AttackRoll(0, f.clear)).test)
        assertTrue(doubled.advantage)
        assertEquals(19, doubled.natural)
    }
}
