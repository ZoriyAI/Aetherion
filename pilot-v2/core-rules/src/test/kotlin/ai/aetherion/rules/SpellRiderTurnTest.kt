package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Source and target clocks must remain distinct even when a spell is cast outside the caster's turn. */
class SpellRiderTurnTest {
    private val f = TimedMasteryFixture

    @Test
    fun `frost survives target start and expires at caster next start`() {
        val hit = f.start(f.state(), f.first).applySpellRider(f.first, f.target, SpellRider.RAY_OF_FROST)
        val targetTurn = f.start(hit, f.target)
        assertEquals(20.0, targetTurn.walkingSpeed(f.target, 30.0))
        assertEquals(20.0, targetTurn.fighters.getValue(f.target).movementLeft)
        val otherTurn = f.start(targetTurn, f.second)
        assertEquals(hit.spellRiders, otherTurn.spellRiders)
        val expired = f.start(otherTurn, f.first)
        assertTrue(expired.spellRiders.isEmpty())
        assertEquals(30.0, expired.walkingSpeed(f.target, 30.0))
    }

    @Test
    fun `identical frost hits never stack but each caster expires independently`() {
        val hit = f.start(f.state(), f.first).applySpellRider(f.first, f.target, SpellRider.RAY_OF_FROST)
        val repeated = hit.applySpellRider(f.first, f.target, SpellRider.RAY_OF_FROST)
            .applySpellRider(f.second, f.target, SpellRider.RAY_OF_FROST)
        assertEquals(2, repeated.spellRiders.size)
        assertEquals(20.0, repeated.fighters.getValue(f.target).movementLeft)
        val firstExpired = f.start(repeated, f.first)
        assertEquals(f.second, firstExpired.spellRiders.single().source)
        assertEquals(20.0, firstExpired.walkingSpeed(f.target, 30.0))
        val allExpired = f.start(firstExpired, f.second)
        assertTrue(allExpired.spellRiders.isEmpty())
        assertEquals(30.0, allExpired.walkingSpeed(f.target, 30.0))
    }

    @Test
    fun `off turn frost expires at upcoming caster turn rather than a later round`() {
        val hit = f.start(f.start(f.state(), f.first), f.target)
            .applySpellRider(f.first, f.target, SpellRider.RAY_OF_FROST)
        assertEquals(MasteryTurn(2), hit.spellRiders.single().expiresOn)
        assertTrue(f.start(hit, f.first).spellRiders.isEmpty())
    }

    @Test
    fun `grasp survives caster next start and expires at target next start`() {
        val hit = f.start(f.state(), f.target).applySpellRider(f.first, f.target, SpellRider.SHOCKING_GRASP)
        val casterTurn = f.start(hit, f.first)
        assertFalse(casterTurn.canMakeOpportunityAttack(f.target))
        assertTrue(casterTurn.canMakeOpportunityAttack(f.second))
        val expired = f.start(casterTurn, f.target)
        assertTrue(expired.spellRiders.isEmpty())
        assertTrue(expired.canMakeOpportunityAttack(f.target))
    }

    @Test
    fun `mixed effects in the same snapshot expire on their respective actors`() {
        val hit = f.start(f.state(), f.first).applySpellRider(f.first, f.target, SpellRider.RAY_OF_FROST)
            .applySpellRider(f.first, f.target, SpellRider.SHOCKING_GRASP)
        val targetTurn = f.start(hit.copy(version = 7), f.target)
        assertEquals(SpellRider.RAY_OF_FROST, targetTurn.spellRiders.single().rider)
        assertTrue(targetTurn.canMakeOpportunityAttack(f.target))
        assertEquals(20.0, targetTurn.walkingSpeed(f.target, 30.0))
        assertEquals(hit.spellRiders.size, 2)
    }

    @Test
    fun `rider snapshots reject missing participants and invalid expiry`() {
        assertThrows(IllegalArgumentException::class.java) {
            f.state().applySpellRider(ActorId("missing"), f.target, SpellRider.RAY_OF_FROST)
        }
        assertThrows(IllegalArgumentException::class.java) {
            f.state().applySpellRider(f.first, ActorId("missing"), SpellRider.SHOCKING_GRASP)
        }
        assertThrows(IllegalArgumentException::class.java) {
            TimedSpellRider(f.first, f.target, SpellRider.RAY_OF_FROST, MasteryTurn(0))
        }
        assertThrows(IllegalArgumentException::class.java) {
            f.state().copy(spellRiders = setOf(TimedSpellRider(f.first, ActorId("missing"), SpellRider.RAY_OF_FROST, MasteryTurn(1))))
        }
    }
}
