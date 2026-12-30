package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Grasp changes Opportunity Attack admission, never general reaction availability or the reaction resource. */
class SpellRiderOpportunityTest {
    private val f = TimedMasteryFixture
    private val reaction = Resource(Pool.REACTION)

    @Test
    fun `grasp suppresses passage opportunity without consuming the reactor resource`() {
        val hit = f.start(f.state(), f.target).applySpellRider(f.first, f.second, SpellRider.SHOCKING_GRASP)
        val progress = PassageEngine(f.engine()).begin(hit, route())
        assertTrue(progress.completed)
        assertEquals(null, progress.waitingFor)
        assertEquals(Point3(15.0, 0.0, 0.0), progress.state.fighters.getValue(f.target).point)
        assertEquals(Counter(1, 1), progress.state.fighters.getValue(f.second).resources.getValue(reaction))
        assertEquals(hit.spellRiders, progress.state.spellRiders)
        assertFalse(progress.state.canMakeOpportunityAttack(f.second))
    }

    @Test
    fun `target next start restores passage opportunity while caster start does not`() {
        val hit = f.start(f.state(), f.target).applySpellRider(f.first, f.second, SpellRider.SHOCKING_GRASP)
        val casterStart = f.start(hit, f.first)
        assertTrue(PassageEngine(f.engine()).begin(casterStart, route()).completed)
        val targetStart = f.start(hit, f.second)
        val progress = PassageEngine(f.engine()).begin(targetStart, route())
        assertFalse(progress.completed)
        assertEquals(f.second, progress.waitingFor)
    }

    @Test
    fun `ordinary reaction remains legal and snapshot copies retain grasp until target turn`() {
        val hit = f.state().applySpellRider(f.first, f.second, SpellRider.SHOCKING_GRASP)
        assertTrue(hit.fighters.getValue(f.second).canReact())
        val trigger = f.trigger(f.first, f.second)
        val opened = f.engine().apply(hit, trigger, Effect.OpenReactionWindow(Effect.RestoreResource(reaction)))
        val responded = f.engine().respond(opened, f.second, opened.version, true)
        assertEquals(hit.spellRiders, responded.spellRiders)
        assertEquals(Counter(1, 1), responded.fighters.getValue(f.second).resources.getValue(reaction))
        assertFalse(responded.canMakeOpportunityAttack(f.second))
    }

    @Test
    fun `direct opportunity window is rejected and a previously opened one cannot bypass grasp`() {
        val state = f.state()
        val trigger = f.trigger(f.target, f.second)
        val op = Effect.OpenReactionWindow(Effect.AttackRoll(0, f.clear), againstProvoker = true)
        val hit = state.applySpellRider(f.first, f.second, SpellRider.SHOCKING_GRASP)
        assertThrows(IllegalArgumentException::class.java) { f.engine().apply(hit, trigger, op) }
        val opened = f.engine().apply(state, trigger, op)
        val blocked = opened.applySpellRider(f.first, f.second, SpellRider.SHOCKING_GRASP)
        assertThrows(IllegalArgumentException::class.java) {
            f.engine().respond(blocked, f.second, blocked.version, true)
        }
        val declined = f.engine().respond(blocked, f.second, blocked.version, false)
        assertEquals(hit.spellRiders, declined.spellRiders)
        assertEquals(Counter(1, 1), declined.fighters.getValue(f.second).resources.getValue(reaction))
    }

    private fun route(): Passage = Passage(
        f.target,
        f.trigger(f.target, f.target).turn,
        Travel.Walk,
        listOf(
            PassageStep(
                Point3(15.0, 0.0, 0.0),
                false,
                listOf(MeleeOption(f.second, Feet(5), f.clear, 0, WeaponStrike(DamageType.SLASHING, null, 1), 0)),
            ),
        ),
    )
}
