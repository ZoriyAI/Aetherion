package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.TurnId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class SecondWindCheckTest : LongRestFixture() {
    private val feature = SecondWind(CharacterLevel(2))
    private val failed = TestResult(Trigger(owner, ActorId("listener"), TurnId("turn")), RollKind.ABILITY_CHECK, 10, 10, 15, false)

    @Test
    fun typedFailedCheckUsesOnlyOneD10AndDoesNotHealOrSpendAnAction() {
        val actor = unit()
        val rolls = mutableListOf<Int>()
        val dice = DicePort {
            rolls.add(it.value)
            5
        }
        val result = feature.tacticalMind(actor, failed, dice)
        assertEquals(listOf(10), rolls)
        assertEquals(15, result.total)
        assertEquals(true, result.success)
        assertEquals(actor.actor, result.actor.actor)
        assertEquals(actor.resources + (Resource(Pool.SECOND_WIND) to Counter(1, 2)), result.actor.resources)
    }

    @Test
    fun automaticUnrolledSuccessfulUnboundAndOtherTestsRejectBeforeDice() {
        val never = DicePort { error("Ineligible check must not roll") }
        val cases = listOf(
            failed.copy(automaticFailure = true),
            failed.copy(natural = null),
            failed.copy(total = null),
            failed.copy(targetNumber = null),
            failed.copy(success = true),
            failed.copy(total = 15),
            failed.copy(trigger = failed.trigger.copy(source = ActorId("other"))),
        ) + RollKind.entries.filter { it != RollKind.ABILITY_CHECK }.map { failed.copy(kind = it) }
        cases.forEach { check ->
            assertThrows(IllegalArgumentException::class.java) { feature.tacticalMind(unit(), check, never) }
        }
    }
}
