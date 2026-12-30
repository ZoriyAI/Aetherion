package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * Exercises SRD 5.2.1 Monk Focus through [MonkStrikes] and [BonusMovement] together.
 * [TurnOrder] renews the Bonus Action, while the actor's shared Focus expenditure survives turns.
 * These consumer tests intentionally avoid depending on the composed resource rule's implementation.
 */
internal class MonkFocusContinuityTest {
    private val f = DefensiveActionFixture
    private val strikes = MonkStrikes(CharacterLevel(2), true)
    private val movement = BonusMovement.monk(CharacterLevel(2))
    private val focus = Resource(Pool.FOCUS)
    private val bonus = Resource(Pool.BONUS_ACTION)
    private val action = Resource(Pool.ACTION)

    /** Both paid consumers exhaust one shared stock across turns; rejected payments leave it intact. */
    @Test
    fun flurryThenWindExhaustFocusWithoutTurnRenewalOrSecondBonusAction() {
        val initial = f.state()
        val flurry = strikes.pay(initial, f.hero, false, MonkCost.FLURRY, f.engine(), f.self)
        assertEquals(Counter(1, 2), flurry.fighters.getValue(f.hero).resources.getValue(focus))
        assertEquals(Counter(0, 1), flurry.fighters.getValue(f.hero).resources.getValue(bonus))
        assertTrue(movement.legal(flurry, f.hero, 30.0).isEmpty())
        val next = f.start(flurry, f.hero)
        assertEquals(Counter(1, 2), next.fighters.getValue(f.hero).resources.getValue(focus))
        assertTrue(BonusMotion.STEP_OF_WIND_FOCUS in movement.legal(next, f.hero, 30.0))
        val wind = movement.use(next, f.hero, 30.0, BonusMotion.STEP_OF_WIND_FOCUS)
        assertEquals(Counter(0, 2), wind.fighters.getValue(f.hero).resources.getValue(focus))
        assertEquals(Counter(0, 1), wind.fighters.getValue(f.hero).resources.getValue(bonus))
        assertEquals(Counter(1, 1), wind.fighters.getValue(f.hero).resources.getValue(action))
        val exhausted = f.start(wind, f.hero)
        val snapshot = exhausted.copy(fighters = exhausted.fighters.toMap())
        assertFalse(MonkCost.FLURRY in strikes.legal(exhausted, f.hero, false))
        assertEquals(listOf(BonusMotion.PATIENT_DEFENSE, BonusMotion.STEP_OF_WIND), movement.legal(exhausted, f.hero, 30.0))
        assertThrows(IllegalArgumentException::class.java) {
            strikes.pay(exhausted, f.hero, false, MonkCost.FLURRY, f.engine(), f.self)
        }
        assertThrows(IllegalArgumentException::class.java) {
            movement.use(exhausted, f.hero, 30.0, BonusMotion.STEP_OF_WIND_FOCUS)
        }
        assertEquals(snapshot, exhausted)
        for (option in listOf(BonusMotion.PATIENT_DEFENSE, BonusMotion.STEP_OF_WIND)) {
            val free = movement.use(exhausted, f.hero, 30.0, option)
            assertEquals(Counter(0, 2), free.fighters.getValue(f.hero).resources.getValue(focus))
            assertEquals(Counter(0, 1), free.fighters.getValue(f.hero).resources.getValue(bonus))
        }
    }

    /** Starting with movement must not let the strike consumer initialise a second full stock. */
    @Test
    fun windThenFlurryAlsoUsesTheSameActorCounter() {
        val wind = movement.use(f.state(), f.hero, 30.0, BonusMotion.STEP_OF_WIND_FOCUS)
        val next = f.start(wind, f.hero)
        val flurry = strikes.pay(next, f.hero, false, MonkCost.FLURRY, f.engine(), f.self)
        assertEquals(Counter(0, 2), flurry.fighters.getValue(f.hero).resources.getValue(focus))
        assertEquals(Counter(1, 2), wind.fighters.getValue(f.hero).resources.getValue(focus))
        assertFalse(focus in wind.fighters.getValue(f.enemy).resources)
        assertEquals(2, strikes.maximumFocus)
        assertEquals(strikes.maximumFocus, movement.maximumFocus)
    }

    /** Free consumers preserve lazy storage even when both are used on successive turns. */
    @Test
    fun freeStrikeThenFreeWindNeverMaterialisesFocus() {
        val initial = f.state()
        val strike = strikes.pay(initial, f.hero, false, MonkCost.BONUS, f.engine(), f.self)
        val wind = movement.use(f.start(strike, f.hero), f.hero, 30.0, BonusMotion.STEP_OF_WIND)
        assertFalse(focus in strike.fighters.getValue(f.hero).resources)
        assertFalse(focus in wind.fighters.getValue(f.hero).resources)
        assertFalse(focus in initial.fighters.getValue(f.hero).resources)
        assertEquals(Counter(1, 1), wind.fighters.getValue(f.hero).resources.getValue(action))
    }

    /** Level one allows Martial Arts but neither consumer may create or spend Monk Focus. */
    @Test
    fun firstLevelCannotUnlockFocusThroughTheOtherConsumer() {
        val firstStrikes = MonkStrikes(CharacterLevel(1), true)
        val firstMovement = BonusMovement.monk(CharacterLevel(1))
        val state = f.state()
        val paid = firstStrikes.pay(state, f.hero, false, MonkCost.BONUS, f.engine(), f.self)
        val next = f.start(paid, f.hero)
        assertEquals(0, firstStrikes.maximumFocus)
        assertEquals(0, firstMovement.maximumFocus)
        assertFalse(MonkCost.FLURRY in firstStrikes.legal(next, f.hero, false))
        assertTrue(firstMovement.legal(next, f.hero, 30.0).isEmpty())
        assertThrows(IllegalArgumentException::class.java) {
            firstStrikes.pay(next, f.hero, false, MonkCost.FLURRY, f.engine(), f.self)
        }
        assertThrows(IllegalArgumentException::class.java) {
            firstMovement.use(next, f.hero, 30.0, BonusMotion.STEP_OF_WIND_FOCUS)
        }
        assertFalse(focus in next.fighters.getValue(f.hero).resources)
    }

    /** A counter produced for another class level is rejected rather than rewritten by either API. */
    @Test
    fun consumersRejectAnInconsistentMaximumBeforeSpending() {
        val higher = MonkStrikes(CharacterLevel(3), true)
        val paid = higher.pay(f.state(), f.hero, false, MonkCost.FLURRY, f.engine(), f.self)
        val state = f.start(paid, f.hero)
        val snapshot = state.copy(fighters = state.fighters.toMap())
        assertThrows(IllegalArgumentException::class.java) {
            strikes.pay(state, f.hero, false, MonkCost.FLURRY, f.engine(), f.self)
        }
        assertThrows(IllegalArgumentException::class.java) {
            movement.use(state, f.hero, 30.0, BonusMotion.STEP_OF_WIND_FOCUS)
        }
        assertEquals(snapshot, state)
        assertEquals(Counter(2, 3), state.fighters.getValue(f.hero).resources.getValue(focus))
        assertEquals(Counter(1, 1), state.fighters.getValue(f.hero).resources.getValue(bonus))
    }
}
