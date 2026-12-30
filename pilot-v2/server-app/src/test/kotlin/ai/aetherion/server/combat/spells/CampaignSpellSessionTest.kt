package ai.aetherion.server

import ai.aetherion.rules.Pool
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignSpellSessionTest : CampaignPartyFixture() {
    private val word = "spell:healing-word"
    private val bolt = "spell:fire-bolt"

    private fun create(basis: ClassBasis, count: Int = 1): ObjectNode {
        val members = draft(count).heroes.map { it.copy(basis = if (it.seat == "p1") basis else ClassBasis.FIGHTER) }
        send(CampaignVerb.CREATE, Company("p1", group.premise, members))
        val start = send(CampaignVerb.ACCEPT)
        val options = if (basis == ClassBasis.BARD) {
            listOf(word)
        } else {
            listOf(bolt, "spell:poison-spray", "spell:magic-missile", "spell:ray-of-frost", "spell:shocking-grasp")
        }
        assertEquals(options, start["spellOptions"])
        assertEquals(emptyList<String>(), start["selectedSpells"])
        return trialJson.valueToTree(characterInput(basis).copy(armor = null, shield = false))
    }

    private fun battle(order: String) = send(CampaignVerb.BATTLE, mapOf("order" to order))

    private fun legal() = (run()["battle"] as Map<*, *>)["legal"] as List<*>

    @Test
    fun rejectsWrongClassUnknownDuplicatesAndNonIdsBeforeRecordingAnySheet() {
        val input = create(ClassBasis.WIZARD)
        val before = run()
        for (value in listOf(listOf(word), listOf("Fire Bolt"), listOf(bolt, bolt), listOf(true), emptyList<Int>(), bolt)) {
            input.set<com.fasterxml.jackson.databind.JsonNode>("spells", trialJson.valueToTree(value))
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.SHEET, input) }
            assertEquals(before, run())
        }
        input.remove("spells")
        send(CampaignVerb.SHEET, input)
        assertTrue(saved().spells.isEmpty())
    }

    @Test
    fun wizardReopensDuelAndTheSameAdjacentShotNeverRollsOrDebitsTwice() {
        val input = create(ClassBasis.WIZARD)
        input.putArray("spells").add(bolt)
        val selected = send(CampaignVerb.SHEET, input)
        assertEquals(listOf(bolt), selected["selectedSpells"])
        assertEquals(emptyList<String>(), selected["spellOptions"])
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(19, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val order = "FIRE_BOLT:resident:opening"
        assertTrue(order in legal())
        assertThrows(IllegalArgumentException::class.java) { battle("FIRE_BOLT:p1") }
        val old = saved().actor().slots
        val operation = cmd(CampaignVerb.BATTLE, mapOf("order" to order))
        faces.addAll(listOf(20, 19, 2))
        val cast = battle(order)
        assertEquals(2, (cast["battle"] as Map<*, *>)["damage"])
        assertEquals(cast, run(operation))
        assertEquals(cast, run())
        assertEquals(old, saved().actor().slots)
        assertFalse(order in legal())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun verbalHealingAfterAttackSurvivesHandoffAndCannotBeSpentByFreeSpeech() {
        val input = create(ClassBasis.BARD, 2)
        input.put("preparedCureWounds", true).putArray("spells").add(word)
        send(CampaignVerb.SHEET, input)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(emptyList<String>(), reveal("p2")["selectedSpells"])
        send(CampaignVerb.SHEET, sheet)
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        invite()
        reveal("p2")
        faces.addAll(listOf(14, 10, 20, 19))
        join()
        npc("STRIKE:p2")
        npc("END_TURN")
        reveal("p1")
        faces.add(1)
        battle("STRIKE:resident:opening")
        action = "HEALING_WORD:p2"
        assertTrue(action in legal())
        val before = saved().actors
        say("Не буду тратить ячейку.")
        assertEquals(before, saved().actors)
        faces.addAll(listOf(3, 4))
        assertEquals(1, (battle(action)["battle"] as Map<*, *>)["healed"])
        val actor = saved().actor()
        assertEquals(1, actor.slots.single().used)
        assertEquals(0, actor.resources.single { it.pool == Pool.BONUS_ACTION }.left)
        assertThrows(IllegalArgumentException::class.java) { battle(action) }
        assertTrue(faces.isEmpty())
    }
}
