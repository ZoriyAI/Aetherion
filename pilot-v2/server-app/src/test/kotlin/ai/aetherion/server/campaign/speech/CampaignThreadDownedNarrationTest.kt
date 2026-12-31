package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Thread decisions use real combat state and dispatcher persistence; model prose stays isolated test input. */
internal class CampaignThreadDownedNarrationTest : DownedResidentSpeechFixture() {
    private val proposals = ArrayDeque<Narration>()
    private val possible = Narration(NarrationKind.SCENE, "Рада молчит.", "Борис лежит у ворот.")

    override val gm = StoryPort { role, context ->
        if (role == StoryRole.GM && proposals.isNotEmpty()) {
            requests += role to trialJson.readTree(context)
            trialJson.writeValueAsString(proposals.removeFirst())
        } else {
            super.gm.propose(role, context)
        }
    }

    @Test
    fun followAndDeclineRepairDownedReplyAndDevelopmentBeforeCommittingOnlyTheValidScene() {
        downFirstResident()
        for (kind in listOf(MoveKind.FOLLOW, MoveKind.DECLINE)) {
            for (bad in listOf(
                possible.copy(reply = "Борис отвечает: «Идём»."),
                possible.copy(development = "Борис встаёт и открывает ворота."),
            )) {
                requests.clear()
                val before = saved()
                val command = decision(kind)
                proposals.addAll(listOf(bad, possible))
                val view = run(command).also { revision++ }
                val calls = requests.filter { it.first == StoryRole.GM }.map { it.second }
                assertEquals(2, calls.size)
                calls.forEach(::assertNarrowDownContext)
                assertEquals("RESIDENT_DOWN", calls.last().path("narrationIssue").asText())
                assertFalse(calls.last().toString().contains("Идём"))
                assertFalse(calls.last().toString().contains("открывает ворота"))
                val after = saved()
                assertEquals(possible, view["answer"])
                assertEquals(before.base.story.history.size + 1, after.base.story.history.size)
                assertEquals(possible, after.base.story.history.last().gm)
                assertEquals(kind, after.base.story.progress().getValue(who)[ThreadName.CENTRAL])
                assertEquals(before.residents, after.residents)
                assertEquals(before.actors, after.actors)
                assertEquals(before.minute, after.minute)
                assertReopenedReplay(command, view)
            }
        }
    }

    @Test
    fun anImpossibleSecondThreadAnswerLeavesTheCommandUncommittedAndTheSameOperationCanRetry() {
        downFirstResident()
        for (kind in listOf(MoveKind.FOLLOW, MoveKind.DECLINE)) {
            for (second in listOf(
                possible.copy(reply = "Борис говорит: «Я снова здесь»."),
                possible.copy(development = "Борис уходит со двора."),
                possible.copy(reply = "Вы соглашаетесь помочь."),
            )) {
                requests.clear()
                val before = saved()
                val command = decision(kind)
                proposals.addAll(listOf(possible.copy(development = "Борис встаёт."), second))
                assertThrows(StorageFailure.Unavailable::class.java) { run(command) }
                assertEquals(before, saved())
                assertEquals(2, requests.count { it.first == StoryRole.GM })
                proposals += possible
                val view = run(command).also { revision++ }
                assertEquals(possible, saved().base.story.history.last().gm)
                assertEquals(before.base.story.history.size + 1, saved().base.story.history.size)
                assertReopenedReplay(command, view)
            }
        }
    }

    @Test
    fun noDownThreadContextStaysNarrowAndNegationOrOtherWitnessSpeechNeedsNoRepair() {
        assemble(1)
        val alive = saved()
        val down = alive.copy(
            residents = alive.residents.copy(
                memories = mapOf(
                    ResidentKey.OPENING to
                        ResidentMemory(CampaignResident(ResidentKey.OPENING.instance, 0, 4), EncounterResult.NPC_DOWN, setOf(who)),
                ),
            ),
        )
        for (kind in listOf(MoveKind.FOLLOW, MoveKind.DECLINE)) {
            val line = HeroLine(who, kind, ThreadName.CENTRAL, "Мой выбор.")
            assertFalse(trialJson.readTree(CampaignThreadReaction.context(alive, line)).has("people"))
            val context = CampaignThreadReaction.context(down, line)
            for (reply in listOf("Борис не встаёт.", "Рада говорит: «Борис лежит у ворот».")) {
                val answer = Narration(NarrationKind.SCENE, reply, "У ворот тихо.")
                assertEquals(
                    answer,
                    CampaignFreeVoice.checked(
                        line,
                        context,
                        alive.base.story.group,
                        trialJson.writeValueAsString(answer),
                        StoryPort { _, _ -> error("unexpected repair") },
                        context,
                    ),
                )
            }
        }
    }

    private fun assertNarrowDownContext(data: JsonNode) {
        assertTrue(data.path("people").any { it.path("person").asText() == "Борис" && it.path("down").asBoolean() })
        assertFalse(listOf("group", "recent", "lastDecisions", "continuity").any { data.has(it) })
    }

    private fun decision(kind: MoveKind) = cmd(
        CampaignVerb.SPEAK,
        mapOf("confirmed" to true, "line" to HeroLine(who, kind, ThreadName.CENTRAL, "Мой выбор остаётся моим.")),
    )
}
