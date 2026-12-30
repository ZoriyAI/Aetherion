package ai.aetherion.rules

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class RecklessAttackDurationTest {
    private val f = DefensiveActionFixture

    private fun declare(state: CombatState, trigger: Trigger): CombatState = f.engine(12, 19).apply(
        state,
        trigger,
        Effect.AttackRoll(0, f.clear, attackAbility = CheckAbility.STR, reckless = true),
    )

    @Test
    fun `other actors starts preserve active effect and own start expires it while restoring choice`() {
        val declared = declare(f.state(), f.self.copy(target = f.enemy))
        val enemyTurn = f.start(declared, f.enemy)
        assertTrue(enemyTurn.isReckless(f.hero))
        assertFalse(enemyTurn.canDeclareReckless(f.hero))
        val own = f.start(enemyTurn, f.hero)
        assertFalse(own.isReckless(f.hero))
        assertTrue(own.canDeclareReckless(f.hero))
    }

    @Test
    fun `turn start resets only entering actor and does not erase another reckless actor`() {
        val first = declare(f.state(), f.self.copy(target = f.enemy))
        val both = declare(f.start(first, f.enemy), f.attack)
        assertTrue(both.isReckless(f.hero) && both.isReckless(f.enemy))
        val heroTurn = f.start(both, f.hero)
        assertFalse(heroTurn.isReckless(f.hero))
        assertTrue(heroTurn.isReckless(f.enemy))
        assertTrue(heroTurn.canDeclareReckless(f.hero))
        val enemyTurn = f.start(heroTurn, f.enemy)
        assertFalse(enemyTurn.isReckless(f.enemy))
        assertTrue(enemyTurn.canDeclareReckless(f.enemy))
    }

    @Test
    fun `incapacitation does not remove the incoming attack drawback before own turn starts`() {
        val declared = declare(f.state(), f.self.copy(target = f.enemy))
        val unable = f.condition(declared, Condition.INCAPACITATED, true)
        assertTrue(unable.isReckless(f.hero))
        val checked = f.engine(2, 19).apply(unable, f.attack, Effect.AttackRoll(0, f.clear))
        assertTrue(requireNotNull(checked.test).advantage)
        assertFalse(f.start(checked, f.hero).isReckless(f.hero))
    }
}
