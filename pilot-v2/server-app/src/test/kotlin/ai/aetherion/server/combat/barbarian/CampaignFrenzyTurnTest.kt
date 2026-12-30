package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** Higher-level valid sheets exercise first-hit readiness across a missed first attack and later choices. */
internal class CampaignFrenzyTurnTest : CampaignFrenzyFixture() {
    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun missedRecklessDeclarationSurvivesReopenUntilTheSecondAttackHits(party: Boolean) {
        prepareFrenzy(party, strength = 6)
        advanceFrenzyToFifth()
        strikeBattle(party)
        order("RAGE")
        val missed = hitOrMiss(frenzyKey(party), listOf(1, 2), expected = false)
        assertFalse(battle(missed).containsKey("frenzyDice"))
        assertEquals(missed, run())
        val key = frenzyKey(party, "STRIKE")
        assertTrue(key in legal())
        val after = hit(key, listOf(1, 12, 1, 1), 3, listOf(20, 20, 6, 6))
        assertEquals(2, battle(after)["frenzyDice"])
        val next = order("END_TURN")
        val visible = if (party) reveal("p2") else next
        assertFalse(battle(visible).containsKey("frenzyDice"))
    }

    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun secondHitOnTheSameTargetCannotReuseThePaidFirstHitRider(party: Boolean) {
        prepareFrenzy(party, strength = 6)
        advanceFrenzyToFifth()
        strikeBattle(party)
        order("RAGE")
        val first = hit(frenzyKey(party), listOf(1, 12, 1, 1), 3, listOf(20, 20, 6, 6))
        assertEquals(2, battle(first)["frenzyDice"])
        val second = hit(frenzyKey(party, "STRIKE"), listOf(1, 12), 1, listOf(20, 20))
        assertFalse(battle(second).containsKey("frenzyDice"))
        assertEquals(second, run())
    }

    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun rageStartedAfterTheDeclarationCannotArmTheRemainingAttack(party: Boolean) {
        prepareFrenzy(party, strength = 6)
        advanceFrenzyToFifth()
        strikeBattle(party)
        hitOrMiss(frenzyKey(party), listOf(1, 2), expected = false)
        order("RAGE")
        val after = hit(frenzyKey(party, "STRIKE"), listOf(1, 12), 1, listOf(20, 20))
        assertFalse(battle(after).containsKey("frenzyDice"))
    }

    private fun hitOrMiss(key: String, rolls: List<Int>, expected: Boolean): Map<String, Any?> {
        faces.addAll(rolls)
        val after = order(key)
        assertEquals(expected, battle(after)["hit"])
        assertEquals(0, battle(after)["damage"])
        assertEquals(listOf(20, 20), sides())
        assertTrue(faces.isEmpty())
        return after
    }
}
