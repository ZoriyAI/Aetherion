package ai.aetherion.rules

import ai.aetherion.domain.RollKind
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Checks the actual Help pipeline, including the ordinary ability-check semantics rather than death-save rules. */
internal class StabilizeHelpTest {
    private val f = StabilizeHelpFixture

    @Test
    fun `untrained DC ten success stabilizes at zero HP and retains roll identity`() {
        val before = f.state()
        val result = f.help(before, f.skills().bonus(Skill.MEDICINE), 10)
        assertEquals(DeathTrack(stable = true), f.recipient(result).death)
        assertEquals(0, f.recipient(result).actor.hp.value)
        assertTrue(Condition.UNCONSCIOUS in f.recipient(result).conditions)
        assertTrue(Condition.PRONE in f.recipient(result).conditions)
        assertEquals(f.trigger, result.test?.trigger)
        assertEquals(RollKind.ABILITY_CHECK, result.test?.kind)
        assertEquals(10, result.test?.targetNumber)
        assertEquals(0, f.action(result))
        assertEquals(1, f.action(before))
        assertEquals(DeathTrack(1, 2), f.recipient(before).death)
    }

    @Test
    fun `failed Medicine check spends action but keeps both death counts`() {
        val before = f.state()
        val result = f.help(before, 0, 9)
        assertFalse(requireNotNull(result.test).success)
        assertEquals(f.recipient(before), f.recipient(result))
        assertEquals(0, f.action(result))
    }

    @Test
    fun `proficiency and expertise use their ordinary Medicine bonuses`() {
        for (rank in listOf(SkillTraining.PROFICIENT, SkillTraining.EXPERTISE)) {
            val bonus = f.skills(rank).bonus(Skill.MEDICINE)
            val result = f.help(bonus = bonus, faces = intArrayOf(10 - bonus))
            assertEquals(10, result.test?.total)
            assertTrue(f.recipient(result).death.stable)
        }
    }

    @Test
    fun `ordinary check has no automatic one failure or twenty success`() {
        assertTrue(f.recipient(f.help(bonus = 9, faces = intArrayOf(1))).death.stable)
        assertFalse(f.recipient(f.help(bonus = -11, faces = intArrayOf(20))).death.stable)
    }

    @Test
    fun `poison disadvantage uses the shared check conditions`() {
        val state = f.unit(f.state(), f.helper) { it.applyInstance(ConditionInstance(Condition.POISONED, f.target, 1)) }
        val result = f.help(state, 0, 15, 9)
        assertTrue(requireNotNull(result.test).disadvantage)
        assertEquals(9, result.test?.natural)
        assertFalse(f.recipient(result).death.stable)
    }

    @Test
    fun `stabilized target loses stability on damage and positive healing wakes it`() {
        val stable = f.recipient(f.help(faces = intArrayOf(10)))
        assertEquals(DeathTrack(failures = 1), stable.changeHealth(HealthChange.Damage(1)).death)
        assertEquals(DeathTrack(failures = 2), stable.changeHealth(HealthChange.Damage(1, critical = true)).death)
        val healed = stable.changeHealth(HealthChange.Heal(1))
        assertEquals(1, healed.actor.hp.value)
        assertEquals(DeathTrack(), healed.death)
        assertFalse(Condition.UNCONSCIOUS in healed.conditions)
    }
}
