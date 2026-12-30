package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

internal class CampaignBarbarianDeclarationTest : CampaignRecklessFixture() {
    @ParameterizedTest
    @CsvSource(
        "false,Впадаю в ярость!,Продлеваю ярость",
        "true,I enter Rage.,I extend Rage",
        "true,Использую умение Рёв лавины,Продлеваю умение Рёв лавины",
    )
    fun explicitActivationAndExtensionUseOneBonusEach(party: Boolean, start: String, extend: String) {
        prepareReckless(party = party)
        strikeBattle(party)
        action = "END_TURN"
        val command = declaration(start)
        val after = say(start)
        assertEquals("RAGE", (after["rage"] as Map<*, *>)["lastOrder"])
        assertEquals(1, (after["rage"] as Map<*, *>)["left"])
        assertEquals(0, left(Pool.BONUS_ACTION, after))
        assertEquals(1, left(Pool.ACTION, after))
        assertEquals("RAGE", after["actionTerm"])
        assertRetryAndStale(command, after)
        order("END_TURN")
        if (party) {
            reveal("p2")
            order("END_TURN")
        }
        npc("END_TURN")
        if (party) reveal("p1")
        assertTrue("EXTEND_RAGE" in legal())
        val nextCommand = declaration(extend)
        val renewed = say(extend)
        assertEquals("EXTEND_RAGE", (renewed["rage"] as Map<*, *>)["lastOrder"])
        assertEquals(1, (renewed["rage"] as Map<*, *>)["left"])
        assertEquals(0, left(Pool.BONUS_ACTION, renewed))
        assertRetryAndStale(nextCommand, renewed)
    }

    @ParameterizedTest
    @CsvSource(
        "false,Безрассудно атакую Дину без оружия,0",
        "true,I recklessly attack Дина with my weapon in two hands,10",
        "false,Безрассудно атакую Дину оружием одной рукой,8",
    )
    fun targetAndGripAreResolvedBeforeTheFirstRoll(party: Boolean, words: String, damage: Int) {
        prepareReckless(party = party, weapon = if (damage > 0) "weapon:longsword" else null)
        strikeBattle(party)
        val command = declaration(words)
        faces.addAll(listOf(1, 12))
        if (damage > 0) faces.add(1)
        val after = say(words)
        assertEquals(true, battle(after)["reckless"])
        assertEquals("RECKLESS_ATTACK", after["actionTerm"])
        assertEquals(0, left(Pool.ACTION, after))
        assertEquals(listOf(20, 20) + listOf(damage).filter { it > 0 }, sides())
        assertRetryAndStale(command, after)
    }

    @Test
    fun speechOutsideInitiativeSpendsOnceAndUsesTheSavedWorldName() {
        prepareReckless(veteran = false)
        val words = "Использую умение Рёв лавины"
        val command = declaration(words)
        val after = say(words)
        assertEquals("RAGE", after["actionTerm"])
        assertEquals("RAGE", (after["rage"] as Map<*, *>)["lastOrder"])
        assertEquals(1, (after["rage"] as Map<*, *>)["left"])
        assertRetryAndStale(command, after)
    }

    @Test
    fun modelCannotAuthorizeUncertainSpeechOrGuessTheGripOrTarget() {
        prepareReckless(weapon = "weapon:longsword")
        strikeBattle()
        val before = saved()
        for (words in listOf(
            "Впадаю в ярость?", "Я не впадаю в ярость", "I do not enter Rage", "Может быть, впаду в ярость",
            "Впадаю в ярость и атакую", "Безрассудно атакую Дину оружием", "I recklessly attack with my weapon",
            "Безрассудно атакую Дину и Льва без оружия", "Безрассудно атакую Льва без оружия",
        )) {
            action = if (words.contains("атакую")) "RECKLESS_WEAPON" else "RAGE"
            val after = say(words)
            assertFalse((after["rage"] as Map<*, *>)["active"] as Boolean)
            assertEquals(before.battle, saved().battle)
            assertTrue(faces.isEmpty())
        }
    }

    private fun declaration(words: String): CampaignCommand =
        cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to HeroLine(who, MoveKind.FREE, null, words)))
}
