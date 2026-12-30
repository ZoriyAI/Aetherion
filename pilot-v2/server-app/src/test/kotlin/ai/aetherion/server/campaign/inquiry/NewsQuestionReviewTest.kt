package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class NewsQuestionReviewTest : LocalAccountsFixture() {
    private val question = "Дина, где встречаемся по знаку «Зимняя радуга»?"
    private var conflict = SceneOffer("NEWS_OPENING", "Не выдавать эту догадку", "")
    private var correction = SceneOffer("ANSWER", "У старого парома.", "")
    private val requests = mutableListOf<String>()
    override val gm = StoryPort { role, context ->
        val data = trialJson.readTree(context)
        if (role != StoryRole.GM) return@StoryPort super.gm.propose(role, context)
        val result = if (data["current"]["kind"].asText() == "FREE") {
            SceneOffer("SCENE", "Зимняя радуга.", "Ждём у старого парома.")
        } else {
            requests += context
            if (data.has("reviewAccounts")) correction else conflict
        }
        trialJson.writeValueAsString(result)
    }

    private fun prepare() {
        fundedSolo()
        intent = "NONE"
        say("Договариваюсь о встрече.")
        say("Повторяю условный знак.")
    }

    @Test
    fun contradictoryNewsAndAnswerCannotMarkAnUnrelatedReportHeard() {
        prepare()
        val before = saved()
        val cmd = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, question)))
        assertEquals(correction.reply, ask(question))
        assertEquals(before.placeHistory, saved().placeHistory)
        assertEquals(before.base.story, saved().base.story)
        assertEquals(saved().base.answer, run(cmd)["answer"])
        assertEquals(2, requests.size)
        val second = trialJson.readTree(requests.last())
        assertEquals(2, second["reviewAccounts"].size())
        assertEquals(question, second["current"]["words"].asText())
        assertEquals(setOf("NEWS_OPENING"), second["newsTopics"].fieldNames().asSequence().toSet())
        assertFalse(secret in second.toString() || conflict.reply in second.toString() || second.has("marketTopics"))
    }

    @Test
    fun aBlankFirstReplyAlsoNeedsReviewWhenThereAreRelatedOutcomes() {
        prepare()
        conflict = conflict.copy(reply = "")
        val history = saved().placeHistory
        assertEquals(correction.reply, ask(question))
        assertEquals(history, saved().placeHistory)
        assertEquals(2, requests.size)
        val review = trialJson.readTree(requests.last())
        assertEquals(saved().base.story.world.opening, review.at("/present/opening").textValue())
        assertFalse(secret in review.toString())
    }

    @Test
    fun onlyTheOriginalWitnessMaySupplyNewsAfterClarification() {
        prepare()
        correction = SceneOffer("NEWS_OPENING", "", "")
        assertTrue(secret in ask(question))
        assertEquals(2, requests.size)
        assertEquals(ResidentKey.OPENING, requireNotNull(saved().placeHistory).hearings.single().witness)
    }

    @Test
    fun noRecursiveRetryOrMutationOnASecondContradiction() {
        prepare()
        val before = saved()
        for (kind in listOf("NEWS_SECOND", "NEWS_OPENING", "MY_AID", "SCENE")) {
            correction = if (kind == conflict.kind) conflict else SceneOffer(kind, "", "")
            val calls = requests.size
            assertThrows(StorageFailure.Unavailable::class.java) { ask(question) }
            assertEquals(calls + 2, requests.size)
            assertEquals(before, saved())
        }
    }
}
