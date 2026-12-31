package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import java.io.IOException

/**
 * Reaches the Salt Yard failure through campaign commands, never by editing resident health.
 * The inherited runtime reopens SQLite and constructs a new dispatcher for every command/read.
 * Scripted narration is deliberately false only when testing whether an unavailable listener reaches the GM.
 */
internal abstract class DownedResidentSpeechFixture : LocalAccountsFixture() {
    protected val requests = mutableListOf<Pair<StoryRole, JsonNode>>()
    protected val invented = "Борис встаёт, отвечает на вопрос и самостоятельно уходит со двора."
    protected var narrateInvented = false
    protected var narrationKind = "ANSWER"
    protected var failNextNarration = false
    protected var scopeReply = """{"scope":"WORDS"}"""
    protected var residentName = "Борис"
    protected var otherName = "Рада"
    protected val mixedNarration = SceneOffer("SCENE", "Ответа не слышно.", "На ткани осталась тёмная полоса.")

    override val gm = StoryPort { role, context ->
        val data = trialJson.readTree(context)
        requests += role to data
        when {
            role == StoryRole.ARCHITECT -> {
                val world = trialJson.readTree(super.gm.propose(role, context)) as ObjectNode
                world.put("person", residentName).put("secondPerson", otherName).toString()
            }
            role == StoryRole.ACCOUNT_REVIEW && data.path("scopeOnly").asBoolean() -> scopeReply
            role == StoryRole.ACCOUNT_REVIEW && data.has("accounts") -> {
                val review = trialJson.createObjectNode()
                data.required("accounts").forEach { review.put(it.required("position").asText(), "OTHER") }
                review.put("purpose", if (data.path("clarification").asBoolean()) "QUESTION" else "NEW").toString()
            }
            role == StoryRole.GM && failNextNarration -> {
                failNextNarration = false
                throw StorageFailure.Unavailable("Story unavailable", IOException())
            }
            role == StoryRole.GM && narrateInvented ->
                trialJson.writeValueAsString(SceneOffer(narrationKind, invented, ""))
            role == StoryRole.GM && narrationKind == "SCENE" -> trialJson.writeValueAsString(mixedNarration)
            role == StoryRole.GM && topic == "ANSWER" ->
                trialJson.writeValueAsString(SceneOffer("ANSWER", "Под навесом сухо.", ""))
            else -> super.gm.propose(role, context)
        }
    }

    /** A real unarmed hit leaves the first resident at zero while the second retains her own report. */
    protected fun downFirstResident() {
        witness = "SECOND"
        fundedSolo()
        intent = "DUEL_OPENING"
        say("Вызываю $residentName на поединок.")
        faces.addAll(listOf(20, 1, 17))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val ended = send(CampaignVerb.BATTLE, mapOf("order" to "STRIKE"))
        assertEquals("NPC_DOWN", (ended["battle"] as Map<*, *>)["outcome"])
        val memory = saved().residents.memories.getValue(ResidentKey.OPENING)
        assertEquals(0, memory.health.hp)
        assertEquals(EncounterResult.NPC_DOWN, memory.lastEncounter)
        assertTrue(ResidentKey.SECOND in saved().residents.available())
        assertTrue(faces.isEmpty())
        intent = "NONE"
        requests.clear()
    }

    protected fun speech(words: String, kind: MoveKind = MoveKind.QUESTION) = cmd(
        CampaignVerb.SPEAK,
        mapOf("confirmed" to (kind != MoveKind.QUESTION), "line" to HeroLine(who, kind, null, words)),
    )

    protected fun assertNoWorldChange(before: CampaignSessionV2, after: CampaignSessionV2) {
        assertEquals(before.base.story, after.base.story)
        assertEquals(before.actors, after.actors)
        assertEquals(before.residents, after.residents)
        assertEquals(before.minute, after.minute)
        assertEquals(before.battle, after.battle)
        assertEquals(before.base.pending, after.base.pending)
    }

    /** Exact retry and a fresh dispatcher read must reuse the persisted receipt without calling the model. */
    protected fun assertReopenedReplay(command: CampaignCommand, view: Map<String, Any?>) {
        val accepted = saved()
        val calls = requests.toList()
        assertEquals(view, run())
        assertEquals(view, run(command))
        assertEquals(accepted, saved())
        assertEquals(calls, requests)
    }
}
