package ai.aetherion.rules

import ai.aetherion.domain.DifficultyClass
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class DangerSenseTest {
    private val fixture = DefensiveActionFixture
    private val dex = Effect.SavingThrow(0, DifficultyClass(15), SaveAbility.DEX)

    private fun state(): CombatState {
        val state = fixture.state()
        return state.replace(state.fighters.getValue(fixture.hero).copy(dangerSense = true))
    }

    @Test
    fun `dexterity saves use advantage even while blinded`() {
        val blind = fixture.condition(state(), Condition.BLINDED, true)
        val result = requireNotNull(fixture.engine(2, 19).apply(blind, fixture.attack, dex).test)
        assertEquals(19, result.natural)
        assertTrue(result.advantage)
    }

    @Test
    fun `restraint cancels advantage and incapacitation removes it`() {
        val restrained = fixture.condition(state(), Condition.RESTRAINED, true)
        val canceled = requireNotNull(fixture.engine(2).apply(restrained, fixture.attack, dex).test)
        assertEquals(2, canceled.natural)
        assertFalse(canceled.advantage || canceled.disadvantage)
        val stunned = fixture.condition(state(), Condition.STUNNED, true)
        val failed = requireNotNull(fixture.engine().apply(stunned, fixture.attack, dex).test)
        assertTrue(failed.automaticFailure)
        val incapacitated = fixture.condition(state(), Condition.INCAPACITATED, true)
        val ordinary = requireNotNull(fixture.engine(2).apply(incapacitated, fixture.attack, dex).test)
        assertFalse(ordinary.advantage)
    }

    @Test
    fun `other saves and actors without the feature do not gain advantage`() {
        val other = Effect.SavingThrow(0, DifficultyClass(15), SaveAbility.CON)
        assertFalse(requireNotNull(fixture.engine(2).apply(state(), fixture.attack, other).test).advantage)
        assertFalse(requireNotNull(fixture.engine(2).apply(fixture.state(), fixture.attack, dex).test).advantage)
    }
}
