package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.RollKind
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Deterministic core continuation and vitality provenance checks; persisted campaign idempotency belongs to the server. */
internal class StabilizeHelpContinuityTest {
    private val f = StabilizeHelpFixture

    @Test
    fun `Action Surge funds Help and forfeits unfinished attacks without spending the bonus action`() {
        val engine = TimedMasteryFixture.engine(10)
        val attack = ExtraAttack(CharacterLevel(5)).pay(f.state(), f.trigger, engine)
        val surged = ActionSurge(CharacterLevel(5)).use(attack, f.helper)
        val result = engine.helpStabilize(surged, f.trigger, 0)
        assertTrue(f.recipient(result).death.stable)
        assertFalse(result.hasSurgeAction(f.helper))
        assertEquals(AttackTurn(), result.attackTurn)
        assertEquals(0, f.action(result))
        assertEquals(1, result.fighters.getValue(f.helper).resources.getValue(Resource(Pool.BONUS_ACTION)).left)
    }

    @Test
    fun `replay of same input and dice is identical while repeating a paid attempt cannot reroll`() {
        val before = f.state()
        for (face in listOf(9, 10)) {
            val result = f.help(before, 0, face)
            assertEquals(result, f.help(before, 0, face))
            assertThrows(IllegalArgumentException::class.java) { f.help(result) }
            assertEquals(1, f.action(before))
        }
    }

    @Test
    fun `health owner rejects failed wrong DC or mismatched roll evidence`() {
        val valid = requireNotNull(f.help(faces = intArrayOf(10)).test)
        val invalid = listOf(
            valid.copy(success = false),
            valid.copy(targetNumber = 11),
            valid.copy(kind = RollKind.DEATH_SAVE),
            valid.copy(trigger = valid.trigger.copy(target = f.helper)),
            valid.copy(trigger = valid.trigger.copy(source = f.target)),
        )
        val recipient = f.recipient(f.state())
        for (result in invalid) {
            assertThrows(IllegalArgumentException::class.java) { recipient.changeHealth(HealthChange.Stabilize(result)) }
        }
        assertEquals(DeathTrack(1, 2), recipient.death)
    }

    @Test
    fun `independent unconsciousness persists after stabilization and later healing`() {
        val curse = ConditionInstance(Condition.UNCONSCIOUS, f.helper, 2)
        val state = f.unit(f.state(), f.target) { it.applyInstance(curse) }
        val stable = f.recipient(f.help(state, 0, 10))
        assertTrue(stable.death.stable)
        assertEquals(setOf(curse), stable.instancesOf(Condition.UNCONSCIOUS))
        assertTrue(Condition.UNCONSCIOUS in stable.changeHealth(HealthChange.Heal(1)).conditions)
    }
}
