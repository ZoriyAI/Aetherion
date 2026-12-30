package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import org.junit.jupiter.params.provider.ValueSource

/** Exercises the same first-hit rule through duel and party commands, persisted rolls and exact retries. */
internal class CampaignFrenzyBattleTest : CampaignFrenzyFixture() {
    @ParameterizedTest
    @CsvSource("false,false,2,7", "true,false,2,7", "false,true,4,8", "true,true,4,8")
    fun earnedBerserkerAddsActualD6OnlyToTheConfirmedHit(party: Boolean, critical: Boolean, dice: Int, damage: Int) {
        prepareFrenzy(party)
        strikeBattle(party)
        assertFalse(frenzyJournal().has("firstHitFrom"))
        order("RAGE")
        assertTrue(frenzyJournal().has("firstHitFrom"))
        assertEquals(0, frenzyJournal().path("firstHitFrom").intValue())
        assertFalse(battle().containsKey("frenzyDice"))
        val key = frenzyKey(party)
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to key))
        val rolls = if (critical) listOf(20, 1, 1, 1, 1, 1) else listOf(1, 12, 1, 2)
        val after = hit(key, rolls, damage, listOf(20, 20) + List(dice) { 6 })
        assertEquals(dice, battle(after)["frenzyDice"])
        assertRetryAndStale(command, after)
        assertEquals(after, run())
        assertTrue(frenzyJournal().has("firstHitFrom"))
        assertEquals(0, frenzyJournal().path("firstHitFrom").intValue())
        if (party) {
            assertTrue(frenzyJournal().has("revisedDamageFrom"))
            assertEquals(0, frenzyJournal().path("revisedDamageFrom").intValue())
        }
        assertTrue(faces.isEmpty())
    }

    @ParameterizedTest
    @CsvSource("false,false", "true,false", "false,true", "true,true")
    fun rageAndSubclassAreBothRequired(party: Boolean, third: Boolean) {
        prepareFrenzy(party, third)
        strikeBattle(party)
        if (!third) order("RAGE")
        val damage = if (third) 2 else 4
        val after = hit(frenzyKey(party), listOf(1, 12), damage, listOf(20, 20))
        assertFalse(battle(after).containsKey("frenzyDice"))
        assertEquals(after, run())
    }

    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun aDexterityWeaponDoesNotBorrowTheStrengthRider(party: Boolean) {
        prepareFrenzy(party, weapon = "weapon:dagger", ability = "DEX")
        strikeBattle(party)
        order("RAGE")
        val after = hit(frenzyKey(party, "RECKLESS_WEAPON"), listOf(12, 1), 3, listOf(20, 4))
        assertFalse(battle(after).containsKey("frenzyDice"))
    }

    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun publicInputCannotSupplyEligibilityBoundaryOrExtraDice(party: Boolean) {
        prepareFrenzy(party)
        strikeBattle(party)
        order("RAGE")
        val key = frenzyKey(party)
        listOf("frenzyDice", "firstHitFrom", "firstHitRider").forEach { field ->
            assertRejected(mapOf("order" to key, field to 99))
        }
        assertFalse(battle().containsKey("frenzyDice"))
        assertTrue(faces.isEmpty())
    }
}
