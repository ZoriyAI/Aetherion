package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.RollKind
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class BonusMovementTest {
    private val f = DefensiveActionFixture
    private val rogue = BonusMovement.rogue(CharacterLevel(2))
    private val monk = BonusMovement.monk(CharacterLevel(2))
    private val focus = Resource(Pool.FOCUS)
    private val bonus = Resource(Pool.BONUS_ACTION)

    @Test
    fun classLevelGatesOptionsAndFocusWithoutWritingMissingResources() {
        val state = f.state()
        for (level in listOf(1, 2, 10, 20)) {
            val rogueRule = BonusMovement.rogue(CharacterLevel(level))
            val monkRule = BonusMovement.monk(CharacterLevel(level))
            assertEquals(if (level < 2) 0 else 2, rogueRule.legal(state, f.hero, 30.0).size)
            assertEquals(if (level < 2) 0 else 4, monkRule.legal(state, f.hero, 30.0).size)
            assertEquals(0, rogueRule.maximumFocus)
            assertEquals(if (level < 2) 0 else level, monkRule.maximumFocus)
        }
        assertFalse(focus in state.fighters.getValue(f.hero).resources)
        assertThrows(IllegalArgumentException::class.java) { rogue.use(state, f.hero, 30.0, BonusMotion.STEP_OF_WIND) }
    }

    @Test
    fun freeOptionsSpendOnlyBonusActionAndNeverCreateFocusOrDodge() {
        val state = f.state()
        val profiles = listOf(
            rogue to rogue.legal(state, f.hero, 30.0),
            monk to listOf(BonusMotion.PATIENT_DEFENSE, BonusMotion.STEP_OF_WIND),
        )
        for ((rule, options) in profiles) {
            for (option in options) {
                val result = rule.use(state, f.hero, 30.0, option)
                val before = state.fighters.getValue(f.hero)
                val after = result.fighters.getValue(f.hero)
                assertEquals(before.resources + (bonus to Counter(0, 1)), after.resources)
                assertFalse(result.isDodging(f.hero))
                assertEquals(1, result.jumpMultiplier(f.hero))
                assertEquals(state.version + 1, result.version)
                assertEquals(emptyList<BonusMotion>(), rule.legal(result, f.hero, 30.0))
            }
        }
    }

    @Test
    fun emptyFocusKeepsBothFreeMonkOptionsAndRejectsPaidOrWrongClassOptionsAtomically() {
        val state = withFocus(Counter(0, 2))
        assertEquals(listOf(BonusMotion.PATIENT_DEFENSE, BonusMotion.STEP_OF_WIND), monk.legal(state, f.hero, 30.0))
        for (option in listOf(BonusMotion.PATIENT_DEFENSE_FOCUS, BonusMotion.STEP_OF_WIND_FOCUS, BonusMotion.CUNNING_DASH)) {
            assertThrows(IllegalArgumentException::class.java) { monk.use(state, f.hero, 30.0, option) }
        }
        assertEquals(Counter(1, 1), state.fighters.getValue(f.hero).resources.getValue(bonus))
        val invalid = withFocus(Counter(1, 3))
        assertThrows(IllegalArgumentException::class.java) { monk.use(invalid, f.hero, 30.0, BonusMotion.PATIENT_DEFENSE_FOCUS) }
    }

    @Test
    fun blockedTurnsAndPendingResolutionNeverAdmitBonusMovement() {
        val state = f.state()
        val window = f.engine().apply(state, f.attack, Effect.OpenReactionWindow(Effect.Heal(1)))
        val dead = state.replace(state.fighters.getValue(f.hero).update(hp = 0, track = DeathTrack(dead = true)))
        val conditions = listOf(Condition.INCAPACITATED, Condition.PARALYZED, Condition.PETRIFIED, Condition.STUNNED, Condition.UNCONSCIOUS)
        val resistance = state.copy(
            awaitingConcentration = f.attack,
            test = TestResult(f.attack, RollKind.CONCENTRATION, 1, 1, 10, false),
        )
        assertTrue(resistance.awaitingResistance)
        val blocked = listOf(window, dead, state.copy(awaitingConcentration = f.attack), resistance) +
            conditions.map { f.condition(state, it, true) }
        for (invalid in blocked) {
            assertTrue(monk.legal(invalid, f.hero, 30.0).isEmpty())
            assertThrows(IllegalArgumentException::class.java) { monk.use(invalid, f.hero, 30.0, BonusMotion.STEP_OF_WIND) }
        }
        assertTrue(rogue.legal(state, f.enemy, 30.0).isEmpty())
        assertTrue(rogue.legal(state, ActorId("absent"), 30.0).isEmpty())
        assertTrue(rogue.legal(state.copy(timedMasteries = TimedMasteries()), f.hero, 30.0).isEmpty())
        for (speed in listOf(-1.0, Double.NaN, Double.POSITIVE_INFINITY)) {
            assertThrows(IllegalArgumentException::class.java) { rogue.legal(state, f.hero, speed) }
        }
    }

    @Test
    fun disengageEvidenceMatchesEveryOptionAndRequiresNoMovementToRemain() {
        val disengaging = BonusMotion.entries.filter { it.disengages }
        assertEquals(
            listOf(
                BonusMotion.CUNNING_DISENGAGE,
                BonusMotion.PATIENT_DEFENSE,
                BonusMotion.PATIENT_DEFENSE_FOCUS,
                BonusMotion.STEP_OF_WIND_FOCUS,
            ),
            disengaging,
        )
        val immobile = f.condition(f.state(), Condition.RESTRAINED, true)
        assertEquals(4, monk.legal(immobile, f.hero, 30.0).size)
        assertEquals(4, monk.legal(f.state(0.0), f.hero, 0.0).size)
    }

    private fun withFocus(counter: Counter): CombatState {
        val state = f.state()
        val unit = state.fighters.getValue(f.hero)
        return state.replace(unit.copy(resources = unit.resources + (focus to counter)))
    }
}
