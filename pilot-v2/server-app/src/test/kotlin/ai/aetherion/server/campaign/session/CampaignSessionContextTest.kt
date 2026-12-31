package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Real dispatcher and reopened SQLite prove model input delivery, independently of live prose quality. */
internal class CampaignSessionContextTest : CampaignPartyFixture() {
    private val contexts = mutableListOf<Pair<StoryRole, JsonNode>>()
    override val gm = StoryPort { role, context ->
        val tree = trialJson.readTree(context)
        contexts += role to tree
        when (role) {
            StoryRole.ACCOUNT_REVIEW -> """{"scope":"PLAY"}"""
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            StoryRole.GM -> {
                val kind = if (tree.at("/current/kind").asText() == "QUESTION") NarrationKind.ANSWER else NarrationKind.SCENE
                val development = if (kind == NarrationKind.SCENE) "Вода блестит." else ""
                trialJson.writeValueAsString(Narration(kind, "Над мостом тихо.", development))
            }
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun `accepted continuation reaches GM and classifier after SQLite reopen without world changes`() {
        assemble(1)
        question("Что видно сейчас?")
        assertFalse(contexts.last { it.first == StoryRole.GM }.second.has("sessionContext"))
        val before = saved()
        val calls = contexts.size

        val view = send(CampaignVerb.CONTINUE)
        val resumed = saved()
        val marker = SessionContext(revision, before.minute)
        assertEquals(marker, resumed.sessionContext)
        assertEquals(calls, contexts.size)
        assertEquals(before.copy(base = resumed.base, sessionContext = marker), resumed)
        assertFalse(view.containsKey("sessionContext"))
        assertEquals(view, run())

        question("Что было до перерыва за столом?")
        assertEquals(marker, saved().sessionContext)
        val firstReply = contexts.last { it.first == StoryRole.GM }.second
        assertSessionContext(firstReply, marker)
        assertEquals(true, firstReply.required("answeredBeforeBreak").booleanValue())
        assertEquals("Над мостом тихо.", firstReply.at("/priorAnswerBeforeBreak/reply").textValue())
        say("Осматриваю воду с мостика.")
        for (role in listOf(StoryRole.ACTIVITY, StoryRole.GM)) {
            assertSessionContext(contexts.last { it.first == role }.second, marker)
            assertFalse(contexts.last { it.first == role }.second.has("priorAnswerBeforeBreak"))
        }
        assertEquals(before.minute, saved().minute)
        assertEquals(before.actors, saved().actors)
    }

    @Test
    fun `read restart exact retry stale and invalid commands cannot invent another continuation`() {
        assemble(1)
        val command = cmd(CampaignVerb.CONTINUE)
        val first = run(command)
        revision++
        val accepted = saved()
        val calls = contexts.size
        val trail = trail()
        repeat(2) {
            assertEquals(first, run(command))
            assertEquals(first, run())
        }
        assertEquals(accepted, saved())
        assertEquals(trail, trail())
        assertEquals(calls, contexts.size)
        assertThrows(StorageFailure.Conflict::class.java) { run(command.copy(operation = "f".repeat(32))) }
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONTINUE, mapOf("worldMinute" to 100)) }
        assertEquals(accepted, saved())
        assertEquals(trail, trail())
        send(CampaignVerb.CONTINUE)
        assertEquals(SessionContext(revision, accepted.minute), saved().sessionContext)
        assertEquals(trail.size + 1, trail().size)
    }

    @Test
    fun `continuation metadata stays within its game and outside handoff and private speech`() {
        assemble(2)
        question("ЛИЧНЫЙ ВОПРОС")
        send(CampaignVerb.CONTINUE)
        val marker = requireNotNull(saved().sessionContext)
        val curtain = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(setOf("revision", "phase", "seat"), curtain.keys)
        reveal("p2")
        question("Что было до перерыва?")
        val gm = contexts.last { it.first == StoryRole.GM }.second
        assertSessionContext(gm, marker)
        assertFalse(gm.has("answeredBeforeBreak"))
        assertFalse(gm.has("priorAnswerBeforeBreak"))
        assertFalse(gm.toString().contains("ЛИЧНЫЙ ВОПРОС"))

        val other = CampaignId("separate")
        run(newCommand(0, CampaignVerb.CREATE, group), other)
        run(newCommand(1, CampaignVerb.ACCEPT), other)
        run(newCommand(2, CampaignVerb.SPEAK, questionInput("Где мы?", "p1")), other)
        assertFalse(contexts.last { it.first == StoryRole.GM }.second.has("sessionContext"))
        assertEquals(marker, saved().sessionContext)
    }

    @Test
    fun `snapshots without the optional marker keep their historical hash and replay`() {
        assemble(1)
        val current = saved()
        val old = trialJson.readTree(CampaignDelta.encodeCurrent(current)) as ObjectNode
        assertFalse(old.has("sessionContext"))
        val decoded = CampaignDelta.decodeCurrent(old.toString())
        assertNull(decoded.sessionContext)
        assertEquals(current, decoded)
        assertEquals(old, trialJson.readTree(CampaignDelta.encodeCurrent(decoded)))
        useStore { CampaignDelta.verifyHead(it.history(base, revision - 1, revision).single().delta, decoded) }
        send(CampaignVerb.CONTINUE)
        assertEquals(saved(), CampaignChronicle.restore(trail()))
        val broken = trialJson.readTree(CampaignDelta.encodeCurrent(saved())) as ObjectNode
        (broken.required("sessionContext") as ObjectNode).put("continuedAtRevision", 0)
        assertThrows(Exception::class.java) { CampaignDelta.decodeCurrent(broken.toString()) }
    }

    private fun question(words: String) = send(CampaignVerb.SPEAK, questionInput(words, who))

    private fun questionInput(words: String, seat: String) =
        mapOf("confirmed" to false, "line" to HeroLine(seat, MoveKind.QUESTION, null, words))

    private fun newCommand(expected: Long, verb: CampaignVerb, input: Any = emptyMap<String, String>()) =
        CampaignCommand(expected.toString().padStart(32, '0'), expected, "p1", verb, trialJson.valueToTree(input))

    private fun trail() = buildList { useStore { addAll(it.history(base, 0L, revision)) } }
}
