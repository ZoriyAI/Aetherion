package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignCureSpeechGuardTest : CampaignRuntimeFixture() {
    private val bard = characterInput(ClassBasis.BARD).copy(armor = null, shield = false, dexterity = 10, charisma = 16)

    private fun startWoundedDuel(): Int {
        send(CampaignVerb.CREATE, group.copy(heroes = group.heroes.map { it.copy(basis = ClassBasis.BARD) }))
        send(CampaignVerb.ACCEPT)
        val choice = trialJson.valueToTree<ObjectNode>(bard).put("preparedCureWounds", true)
        send(CampaignVerb.SHEET, choice)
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
        return full
    }

    @Test
    fun freeSpeechNegatingHealingNeverBurnsASpellSlotEvenIfTacticReturnsCureSelf() {
        val full = startWoundedDuel()
        action = "CURE_SELF"
        val before = run()
        faces.addAll(listOf(4, 6))
        val clarified = say("Не трачу последнее лечение, отступать рано")
        assertEquals("ASK", trialJson.valueToTree<ObjectNode>(clarified).required("answer").required("kind").asText())
        assertEquals(0, usedSlots(clarified))
        assertEquals(full - 1, hp(clarified))
        assertEquals(before["battle"], clarified["battle"])
        assertEquals(before["runtime"], clarified["runtime"])
        assertEquals(clarified, run())
        assertEquals(listOf(4, 6), faces.toList())
    }

    @Test
    fun freeSpeechTargetingAnotherCreatureNeverAutoCastsCureSelf() {
        val full = startWoundedDuel()
        action = "CURE_SELF"
        val clarified = say("Пытаюсь вылечить Дину, себя не лечу")
        assertEquals("ASK", trialJson.valueToTree<ObjectNode>(clarified).required("answer").required("kind").asText())
        assertEquals(0, usedSlots(clarified))
        assertEquals(full - 1, hp(clarified))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun explicitBattleCureSelfStillHealsAndSpendsOneSlotAfterSpeechClarification() {
        val full = startWoundedDuel()
        action = "CURE_SELF"
        val clarified = say("Лечу себя")
        assertEquals("ASK", trialJson.valueToTree<ObjectNode>(clarified).required("answer").required("kind").asText())
        assertEquals(0, usedSlots(clarified))
        faces.addAll(listOf(1, 2))
        val healed = send(CampaignVerb.BATTLE, mapOf("order" to "CURE_SELF"))
        assertEquals(full, hp(healed))
        assertEquals(1, (healed["battle"] as Map<*, *>)["healed"])
        assertEquals(1, usedSlots(healed))
        assertTrue(faces.isEmpty())
    }

    private fun hp(view: Map<String, Any?>): Int = (view["runtime"] as Map<*, *>)["currentHp"] as Int

    private fun usedSlots(view: Map<String, Any?>): Int =
        ((view["runtime"] as Map<*, *>)["slots"] as List<*>).sumOf { (it as Map<*, *>)["used"] as Int }

    @Test
    fun noLegalTacticCanTurnARefusalIntoAnAction() {
        startWoundedDuel()
        val before = run()
        val legal = (before["battle"] as Map<*, *>)["legal"] as List<*>
        assertTrue("STRIKE" in legal)
        faces.addAll(listOf(1, 4, 5))
        for (order in legal) {
            action = order as String
            val view = say("Не трачу последнее лечение.")
            assertEquals(before["battle"], view["battle"], order)
            assertEquals(before["runtime"], view["runtime"], order)
            assertEquals(NarrationKind.ASK, (view["answer"] as Narration).kind)
            assertEquals(view, run())
        }
        assertEquals(listOf(1, 4, 5), faces.toList())
    }
}
