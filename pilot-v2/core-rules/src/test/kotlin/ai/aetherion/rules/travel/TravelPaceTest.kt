package ai.aetherion.rules

import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Checks the minute-column policy and its composition with the existing dice owner. */
internal class TravelPaceTest {
    @Test
    fun minuteRatesAndTwelveHundredFootRouteMatchTheBook() {
        assertEquals(listOf(200, 300, 400), TravelPace.entries.map { it.feetPerMinute })
        assertEquals(listOf(360, 240, 180), TravelPace.entries.map { it.durationSeconds(Feet(1200)) })
        for (pace in TravelPace.entries) {
            assertEquals(60, pace.durationSeconds(Feet(pace.feetPerMinute)))
            assertEquals(0, pace.durationSeconds(Feet(0)))
        }
    }

    @Test
    fun routeGridPreservesSecondsAcrossOppositePaces() {
        assertEquals(listOf(90, 60, 45), TravelPace.entries.map { it.durationSeconds(Feet(300)) })
        assertEquals(135, TravelPace.SLOW.durationSeconds(Feet(300)) + TravelPace.FAST.durationSeconds(Feet(300)))
        assertEquals(3, TravelPace.SLOW.durationSeconds(Feet(10)))
        assertEquals(1, TravelPace.NORMAL.durationSeconds(Feet(5)))
        assertEquals(3, TravelPace.FAST.durationSeconds(Feet(20)))
    }

    @Test
    fun fractionsAndNegativeDomainAmountsAreRejectedWithoutRounding() {
        for (pace in TravelPace.entries) {
            assertThrows(IllegalArgumentException::class.java) { pace.durationSeconds(Feet(1)) }
            assertThrows(IllegalArgumentException::class.java) { pace.durationSeconds(Feet(Int.MAX_VALUE)) }
        }
        assertThrows(IllegalArgumentException::class.java) { Feet(-1) }
        assertThrows(IllegalArgumentException::class.java) { Feet(Int.MIN_VALUE) }
    }

    @Test
    fun largestExactDistancesDoNotOverflowTheIntermediateProduct() {
        assertEquals(644245092, TravelPace.SLOW.durationSeconds(Feet(2147483640)))
        assertEquals(429496729, TravelPace.NORMAL.durationSeconds(Feet(2147483645)))
        assertEquals(322122546, TravelPace.FAST.durationSeconds(Feet(2147483640)))
    }

    @Test
    fun everyAbilitySkillPairHasOnlyTheBookEffect() {
        for (skill in Skill.entries) {
            for (ability in CheckAbility.entries) {
                assertBookEffects(skill, ability)
            }
        }
    }

    /** Independently checks all three pace effects for one pair supplied by the exhaustive traversal. */
    private fun assertBookEffects(skill: Skill, ability: CheckAbility) {
        val wisdom = ability == CheckAbility.WIS && skill in setOf(Skill.PERCEPTION, Skill.SURVIVAL)
        val stealth = ability == CheckAbility.DEX && skill == Skill.STEALTH
        val slow = if (wisdom) listOf(Modifier.Advantage) else emptyList()
        val normal = if (stealth) listOf(Modifier.Disadvantage) else emptyList()
        val fast = if (wisdom || stealth) listOf(Modifier.Disadvantage) else emptyList()
        assertEquals(slow, TravelPace.SLOW.modifiers(skill, ability), "SLOW $ability $skill")
        assertEquals(normal, TravelPace.NORMAL.modifiers(skill, ability), "NORMAL $ability $skill")
        assertEquals(fast, TravelPace.FAST.modifiers(skill, ability), "FAST $ability $skill")
    }

    @Test
    fun sharedRollOwnerCancelsIndependentEffectsAndDoesNotStackThem() {
        val slow = TravelPace.SLOW.modifiers(Skill.PERCEPTION, CheckAbility.WIS)
        val fast = TravelPace.FAST.modifiers(Skill.SURVIVAL, CheckAbility.WIS)
        assertEquals(12, score(slow + Modifier.Disadvantage, 12))
        assertEquals(12, score(fast + Modifier.Advantage, 12))
        assertEquals(18, score(slow + Modifier.Advantage, 2, 18))
        assertEquals(2, score(fast + Modifier.Disadvantage, 18, 2))
        assertEquals(12, score(slow + slow + Modifier.Disadvantage, 12))
        assertEquals(12, score(fast + fast + Modifier.Advantage, 12))
    }

    /** Uses the production resolver and proves exact die consumption rather than reproducing its formula. */
    private fun score(effects: List<Modifier>, vararg faces: Int): Int {
        val pending = ArrayDeque(faces.toList())
        val rolls = CombatRolls(
            DicePort {
                assertEquals(DieSides(20), it)
                pending.removeFirst()
            },
        )
        val result = rolls.score(effects, 0).first
        assertTrue(pending.isEmpty())
        return result
    }
}
