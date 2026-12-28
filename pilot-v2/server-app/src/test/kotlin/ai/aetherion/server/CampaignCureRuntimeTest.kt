package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignCureRuntimeTest : CampaignRuntimeFixture() {
    private val bard = characterInput(ClassBasis.BARD).copy(armor = null, shield = false, dexterity = 10, charisma = 16)

    @Test
    fun actualCampaignCastSurvivesReadRetryRestAndPhoneHandoffWithoutGrantingItToAnotherSeat() {
        prepareTwoSeats()
        woundAndCast()
        restAndHandOff()
    }

    private fun prepareTwoSeats() {
        send(CampaignVerb.CREATE, group.copy(heroes = group.heroes.map { it.copy(basis = ClassBasis.BARD) }))
        send(CampaignVerb.ACCEPT)
        val choice = trialJson.valueToTree<ObjectNode>(bard).put("preparedCureWounds", true)
        assertEquals(true, send(CampaignVerb.SHEET, choice)["preparedCureWounds"])
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        who = "p2"
        send(CampaignVerb.REVEAL)
        assertEquals(false, send(CampaignVerb.SHEET, bard)["preparedCureWounds"])
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        who = "p1"
        assertEquals(true, send(CampaignVerb.REVEAL)["preparedCureWounds"])
    }

    private fun woundAndCast() {
        reply = "DUEL"
        val full = hp(say("Вступаю в поединок с Диной"))
        faces.addAll(listOf(1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        action = "STRIKE"
        faces.add(20)
        assertEquals(full - 1, hp(send(CampaignVerb.NPC_STEP)))
        action = "END_TURN"
        val ready = send(CampaignVerb.NPC_STEP)
        assertTrue("CURE_SELF" in ((ready["battle"] as Map<*, *>)["legal"] as List<*>))
        val order = cmd(CampaignVerb.BATTLE, mapOf("order" to "CURE_SELF"))
        faces.addAll(listOf(1, 2))
        val healed = send(CampaignVerb.BATTLE, mapOf("order" to "CURE_SELF"))
        assertEquals(full, hp(healed))
        assertEquals(1, (healed["battle"] as Map<*, *>)["healed"])
        assertEquals(listOf(1, 2), (healed["battle"] as Map<*, *>)["dice"])
        assertEquals(1, usedSlots(healed))
        assertEquals(healed, run(order))
        assertEquals(healed, run())
        assertTrue(faces.isEmpty())
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BATTLE, mapOf("order" to "CURE_SELF")) }
    }

    private fun restAndHandOff() {
        val next = send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        assertFalse("healed" in (next["battle"] as Map<*, *>))
        action = "TRUCE"
        send(CampaignVerb.NPC_STEP)
        reply = "LONG"
        say("Отдыхаю восемь часов")
        send(CampaignVerb.CONFIRM)
        val rested = completeLongRest()
        assertEquals(0, usedSlots(rested))
        assertEquals(true, rested["preparedCureWounds"])
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        who = "p2"
        val second = send(CampaignVerb.REVEAL)
        assertEquals(false, second["preparedCureWounds"])
        assertEquals(0, usedSlots(second))
        assertEquals(second, run())
    }

    @Test
    fun unselectedAndIneligiblePreparationCannotSilentlyGrantTheSpell() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
        val illegal = trialJson.valueToTree<ObjectNode>(sheet).put("preparedCureWounds", true)
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.SHEET, illegal) }
        val ordinary = send(CampaignVerb.SHEET, sheet)
        assertEquals(false, ordinary["preparedCureWounds"])
        assertEquals(ordinary, run())
    }

    private fun hp(view: Map<String, Any?>): Int = (view["runtime"] as Map<*, *>)["currentHp"] as Int

    private fun usedSlots(view: Map<String, Any?>): Int =
        ((view["runtime"] as Map<*, *>)["slots"] as List<*>).sumOf { (it as Map<*, *>)["used"] as Int }
}
