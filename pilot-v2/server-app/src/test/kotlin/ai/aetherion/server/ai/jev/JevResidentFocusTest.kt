package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class JevResidentFocusTest {
    private val gm = StoryPort { _, context -> context }

    private fun scene(wounded: Boolean = false, helped: Boolean = false): String {
        val root = trialJson.createObjectNode()
        root.putObject("current").put("kind", "FREE").put("words", "Ада, что вам теперь нужно?").put("seat", "omit-seat")
        val people = root.putArray("people")
        people.addObject().put("person", "Ада").put("need", "Попасть домой").put("wounded", wounded)
        people.addObject().put("person", "Дана").put("need", "omit-need").put("wounded", true)
        val facts = root.putArray("localServices")
        facts.addObject().put("person", "Дана").put("minute", 25038)
        if (helped) facts.addObject().put("person", "Ада").put("minute", 25038).put("client", "omit-client")
        root.putArray("recent").add("omit-claim")
        return root.toString()
    }

    private fun reply(focus: String, score: Double = 0.95, uncertain: Double = 0.05, extra: String? = null): ByteArray {
        val root = trialJson.createObjectNode().put("model", "typesafe/jev-1.16-20261216")
        val answers = root.putObject("answers")
        answers.putObject("uncertain").put("type", "noul").put("noul", uncertain)
        val choice = answers.putObject("focus").put("type", "choice").put("choice", focus).put("confidence", 0.9)
        val weights = choice.putObject("probabilities")
        listOf("need", "talk", "objection", "none", focus).forEach { weights.put(it, 0.0) }
        weights.put(focus, score).put("need", 1 - score)
        if (extra != null) weights.put(extra, 0.0)
        return trialJson.writeValueAsBytes(root)
    }

    @Test
    fun identicalWordsOfferOnlyVerifiedFactsOfTheAddressedResident() {
        for ((fact, focus, expected) in listOf(
            Triple("wounded", "wound", "REVIEW_WOUND"),
            Triple("received_help", "help", "REVIEW_HELP"),
        )) {
            val original = scene(focus == "wound", focus == "help")
            var calls = 0
            val actor = JevAdvisor(gm, JevSocial, true) { raw ->
                calls++
                val body = trialJson.readTree(raw)
                assertEquals(setOf("declaration", "recipient_need", fact), body["state"].fieldNames().asSequence().toSet())
                assertTrue(body["state"][fact].booleanValue())
                assertFalse(listOf("omit-", "25038", "Дана", "Ада").any { it in raw.decodeToString() })
                assertEquals(setOf("need", "talk", "objection", "none", focus), body.at("/questions/focus/criteria").keys())
                assertEquals(setOf("focus", "uncertain"), body["questions"].keys())
                assertTrue("TOPIC only" in body.at("/questions/uncertain/instructions").asText())
                reply(focus)
            }
            val actual = trialJson.readTree(actor.propose(StoryRole.GM, original)) as ObjectNode
            assertEquals(expected, actual.at("/socialAdvice/signal").asText())
            actual.remove("socialAdvice")
            assertEquals(trialJson.readTree(original), actual)
            assertEquals(original, actor.propose(StoryRole.GM, original))
            assertEquals(1, calls)
        }
    }

    @Test
    fun noFactsAboutRecipientKeepsOriginalAssessment() {
        var request = ""
        JevAdvisor(gm, JevSocial, true) { raw ->
            request = raw.decodeToString()
            null
        }.propose(StoryRole.GM, scene())
        val body = trialJson.readTree(request)
        assertEquals(setOf("declaration", "recipient_need"), body["state"].keys())
        assertEquals(setOf("need", "objection", "talk", "uncertain"), body["questions"].keys())
    }

    @Test
    fun observeConflictLowEvidenceUncertaintyAndExtraOptionsNeverChangeTheScene() {
        val original = scene(helped = true)
        for (bad in listOf(
            reply("wound"),
            reply("help", 0.51),
            reply("help", 0.1),
            reply("help", uncertain = 0.30),
            reply("help", extra = "wound"),
            reply("help", 1.1),
            "null".toByteArray(),
            null,
        )) {
            assertEquals(original, JevAdvisor(gm, JevSocial, true) { bad }.propose(StoryRole.GM, original))
        }
        assertEquals(original, JevAdvisor(gm, JevSocial, false) { reply("help") }.propose(StoryRole.GM, original))
    }

    @Test
    fun onlyTheNewSpeakersOwnAddressMayInviteAdvice() {
        val scene = trialJson.readTree(scene(wounded = true)) as ObjectNode
        val words = scene.at("/current/words").textValue()
        val current = scene.path("current") as ObjectNode
        scene.putObject("incomingCompanion").put("speaker", "p3").put("recipient", "omit-seat")
            .put("words", "Ада, omit-previous").put("withAction", false)
        var calls = 0
        val advised = JevAdvisor(gm, JevSocial, true) { bytes ->
            calls++
            assertFalse("omit-" in bytes.decodeToString())
            reply("wound")
        }
        current.put("words", "Сначала хочу осмотреть берег.")
        assertEquals(scene.toString(), advised.propose(StoryRole.GM, scene.toString()))
        assertEquals(0, calls)
        current.put("words", words)
        val explicit = JevAdvisor(gm, JevSocial, true) { bytes ->
            calls++
            assertFalse("omit-" in bytes.decodeToString())
            reply("wound")
        }
        assertTrue(trialJson.readTree(explicit.propose(StoryRole.GM, scene.toString())).has("socialAdvice"))
        assertEquals(1, calls)
        assertEquals(scene.toString(), gm.propose(StoryRole.GM, scene.toString()))
    }

    private fun com.fasterxml.jackson.databind.JsonNode.keys() = fieldNames().asSequence().toSet()
}
