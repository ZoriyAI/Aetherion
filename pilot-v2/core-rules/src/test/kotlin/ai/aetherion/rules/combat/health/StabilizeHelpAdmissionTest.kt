package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.Point3
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Invalid input must fail before any action payment or die draw; missing spatial evidence grants no contact. */
internal class StabilizeHelpAdmissionTest {
    private val f = StabilizeHelpFixture

    @Test
    fun `living stable dead and missing recipients cannot be stabilized`() {
        val state = f.state()
        val healed = f.unit(state, f.target) { it.changeHealth(HealthChange.Heal(1)) }
        val stable = f.unit(state, f.target) { it.copy(death = DeathTrack(stable = true)) }
        val dead = f.unit(state, f.target) { it.changeHealth(HealthChange.Death) }
        for (invalid in listOf(healed, stable, dead, state.copy(fighters = state.fighters - f.target))) reject(invalid)
        assertFalse(state.canHelpStabilize(f.helper, ActorId("absent")))
        assertFalse(state.canHelpStabilize(ActorId("absent"), f.target))
    }

    @Test
    fun `self help inactive helper and nonactive turns are rejected`() {
        val state = f.state()
        assertFalse(state.canHelpStabilize(f.helper, f.helper))
        val unconscious = f.unit(state, f.helper) { it.changeHealth(HealthChange.Damage(20)) }
        val nextTurn = DefensiveActionFixture.start(state, TimedMasteryFixture.target)
        for (invalid in listOf(unconscious, nextTurn)) reject(invalid)
    }

    @Test
    fun `pending reaction concentration and spent action reject without rolling`() {
        val state = f.state()
        val self = f.trigger.copy(target = f.helper)
        val pending = TimedMasteryFixture.engine().apply(state, self, Effect.OpenReactionWindow(Effect.Heal(1)))
        val spent = TimedMasteryFixture.engine().spendNonMagicAction(state, f.trigger)
        for (invalid in listOf(pending, state.copy(awaitingConcentration = f.trigger), spent)) reject(invalid)
    }

    @Test
    fun `out of range missing and blocked contact reject before payment`() {
        val state = f.state()
        val distant = f.unit(state, f.target) { it.copy(point = Point3(10.0, 0.0, 0.0)) }
        val blocked = state.copy(lines = mapOf((f.helper to f.target) to SightLine(Cover.TOTAL, false)))
        for (invalid in listOf(distant, blocked, state.copy(lines = emptyMap()))) reject(invalid)
        assertEquals(1, f.action(state))
    }

    private fun reject(state: CombatState) {
        val before = state
        assertFalse(state.canHelpStabilize(f.helper, f.target))
        assertThrows(IllegalArgumentException::class.java) { f.help(state) }
        assertEquals(before, state)
    }
}
