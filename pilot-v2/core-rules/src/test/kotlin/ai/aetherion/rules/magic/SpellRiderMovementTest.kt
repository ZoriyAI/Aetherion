package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.WeaponMastery
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Frost composes with the existing movement ledger; no spell-specific Dash or movement accounting exists. */
class SpellRiderMovementTest {
    private val f = DefensiveActionFixture

    @Test
    fun `frost reconciles every Dash and preserves already spent movement`() {
        val moved = f.move(f.engine().dash(f.state(), f.self, 30.0), 25.0)
        val hit = moved.applySpellRider(f.enemy, f.hero, SpellRider.RAY_OF_FROST)
        assertEquals(15.0, hit.fighters.getValue(f.hero).movementLeft)
        assertEquals(TurnMovement(30.0, dashes = 1, spent = 25.0), hit.defensiveActions.movement.getValue(f.hero))
        val repeated = hit.applySpellRider(f.enemy, f.hero, SpellRider.RAY_OF_FROST)
            .applySpellRider(f.other, f.hero, SpellRider.RAY_OF_FROST)
        assertEquals(15.0, repeated.fighters.getValue(f.hero).movementLeft)
        assertThrows(IllegalArgumentException::class.java) { f.move(repeated, 20.0) }
    }

    @Test
    fun `ordinary and bonus Dash use the reduced Speed after frost`() {
        val hit = f.move(f.state(), 5.0).applySpellRider(f.enemy, f.hero, SpellRider.RAY_OF_FROST)
        val dashed = f.engine().dash(hit, f.self, 30.0)
        val bonus = BonusMovement.rogue(CharacterLevel(2)).use(dashed, f.hero, 30.0, BonusMotion.CUNNING_DASH)
        assertEquals(55.0, bonus.fighters.getValue(f.hero).movementLeft)
        assertEquals(TurnMovement(30.0, dashes = 2, spent = 5.0), bonus.defensiveActions.movement.getValue(f.hero))
    }

    @Test
    fun `frost and distinct Slow mastery combine and expiry restores spent movement accurately`() {
        val moved = f.move(f.engine().dash(f.state(), f.self, 30.0), 25.0)
        val hit = moved.applyTimedMastery(f.enemy, f.hero, WeaponMastery.SLOW)
            .applySpellRider(f.enemy, f.hero, SpellRider.RAY_OF_FROST)
        assertEquals(10.0, hit.walkingSpeed(f.hero, 30.0))
        assertEquals(0.0, hit.fighters.getValue(f.hero).movementLeft)
        val expired = f.start(hit, f.enemy)
        assertEquals(30.0, expired.walkingSpeed(f.hero, 30.0))
        assertEquals(35.0, expired.fighters.getValue(f.hero).movementLeft)
    }

    @Test
    fun `zero floor and condition reconciliation retain the cost of movement already made`() {
        val hit = f.move(f.state(), 15.0).applySpellRider(f.enemy, f.hero, SpellRider.RAY_OF_FROST)
        val restrained = f.condition(hit, Condition.RESTRAINED, true)
        assertEquals(0.0, restrained.fighters.getValue(f.hero).movementLeft)
        val freed = f.condition(restrained, Condition.RESTRAINED, false)
        assertEquals(5.0, freed.fighters.getValue(f.hero).movementLeft)
        val exhausted = f.condition(freed, Condition.EXHAUSTION, true)
        assertEquals(0.0, exhausted.fighters.getValue(f.hero).movementLeft)
        val slow = exhausted.applyTimedMastery(f.other, f.hero, WeaponMastery.SLOW)
        assertEquals(0.0, slow.walkingSpeed(f.hero, 5.0))
        assertEquals(0.0, slow.fighters.getValue(f.hero).movementLeft)
        assertEquals(15.0, slow.defensiveActions.movement.getValue(f.hero).spent)
    }

    @Test
    fun `frost floors a low base Speed and Dash grants no movement at zero Speed`() {
        val hit = f.state(5.0).applySpellRider(f.enemy, f.hero, SpellRider.RAY_OF_FROST)
        assertEquals(0.0, hit.walkingSpeed(f.hero, 5.0))
        val dashed = f.engine().dash(hit, f.self, 5.0)
        assertEquals(0.0, dashed.fighters.getValue(f.hero).movementLeft)
        assertEquals(1, dashed.defensiveActions.movement.getValue(f.hero).dashes)
    }
}
