package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A model may select public quotes, but cannot establish their meaning or play a hero's next move. */
internal class CompanionReplyTest : CompanionContextFixture() {
    private var selection = """{"kind":"SAME","first":"среднее кольцо","second":"левое"}"""
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.ACTIVITY && trialJson.readTree(context).path("comparisonOnly").asBoolean()) {
            sent[role] = trialJson.readTree(context)
            selection
        } else {
            super.gm.propose(role, context)
        }
    }

    private fun invite() {
        assemble(2)
        say("«Герой 2, мой вариант — среднее кольцо. А твой?»")
        passTo("p2")
    }

    @Test
    fun contradictorySameLabelCannotTurnDifferentWordsIntoASuccess() {
        invite()
        val before = saved()
        val response = say("Я выбираю левое. Я угадал?")
        val game = saved()
        val answer = game.base.story.history.last().gm
        assertEquals(NarrationKind.SCENE, answer.kind)
        assertTrue("«среднее кольцо»" in answer.reply && "«левое»" in answer.reply)
        assertTrue("различаются" in answer.reply)
        assertEquals(setOf(StoryRole.ACTIVITY), sent.keys)
        assertEquals(before.actors, game.actors)
        assertEquals(before.growth, game.growth)
        assertNull(game.base.pending)
        assertNull(game.base.plan)
        assertFalse(response.containsKey("addressedBy"))
        assertEquals(0, game.remarks?.last()?.replyTo)
        assertEquals(setOf(0, 1), game.statementPositions())
        game.validateRemarks()
        assertEquals(response, run())
    }

    @Test
    fun lexicalOverlapIsNotAnUnverifiedAgreement() {
        invite()
        selection = """{"kind":"DIFFERENT","first":"среднее кольцо","second":"среднее"}"""
        say("Тоже среднее. Совпало?")
        val answer = saved().base.story.history.last().gm.reply
        assertTrue("«среднее кольцо»" in answer && "«среднее»" in answer)
        assertTrue("Это слово прозвучало оба раза." in answer)
        assertFalse("различаются" in answer || "угадал" in answer)
        assertEquals(setOf(StoryRole.ACTIVITY), sent.keys)
    }

    @Test
    fun noneKeepsObservationsAndRefusalsOnTheOrdinaryRoute() {
        invite()
        selection = """{"kind":"NONE","first":"","second":""}"""
        say("Не хочу играть. Осматриваю левое кольцо. Что под ним?")
        assertTrue(StoryRole.GM in sent)
        assertNull(saved().remarks?.last()?.replyTo)
        assertEquals("На стене видна отметина.", saved().base.story.history.last().gm.development)
    }

    @Test
    fun untrustedSelectionsCannotCommitOrLeakIntoANewRequest() {
        invite()
        val before = saved()
        val invalid = listOf(
            """{"kind":"SHORT","first":"среднее кольцо","second":"левое"}""",
            """{"kind":"SAME","first":"левое","second":"среднее кольцо"}""",
            """{"kind":"SAME","first":"сред","second":"левое"}""",
            """{"kind":"SAME","first":"Среднее кольцо","second":"левое"}""",
            """{"kind":"SAME","first":"среднее кольцо","second":"левое","reply":"PRIVATE"}""",
            """{"kind":"NONE","first":"среднее кольцо","second":""}""",
            """{"kind":"SAME","first":"среднее кольцо","second":null}""",
            """{"kind":"SAME","first":"среднее кольцо","second":2}""",
            """{"kind":"SAME","first":"среднее кольцо","second":"левое","second":"левое"}""",
            """{"kind":"SAME","first":"среднее кольцо"}""",
            """{"kind":"SAME","first":"среднее кольцо","second":"левое"} {}""",
        )
        for (raw in invalid) {
            selection = raw
            val words = HeroLine("p2", MoveKind.FREE, null, "Мой ответ — левое. Угадал?")
            assertNull(CompanionReply(before, words, gm).compare(requireNotNull(before.incomingCompanion())))
            assertEquals(before, saved())
            assertEquals(setOf(StoryRole.ACTIVITY), sent.keys)
        }
    }

    @Test
    fun unusableComparisonFallsBackToTheOriginalMoveWithoutImportingModelText() {
        invite()
        selection = """{"kind":"NONE","first":"PRIVATE_INVALID","second":""}"""
        val words = "Я отказываюсь и проверяю следы у воды."
        val view = say(words)
        assertTrue(StoryRole.GM in sent)
        assertEquals(words, sent.getValue(StoryRole.GM).at("/current/words").asText())
        assertFalse("PRIVATE_INVALID" in view.toString() + sent.toString())
        assertEquals(setOf(0), saved().statementPositions())
        assertEquals(2, saved().base.story.history.size)
    }

    @Test
    fun providerFailureIsNotAnInvalidQuote() {
        invite()
        val state = saved()
        val words = HeroLine("p2", MoveKind.FREE, null, "Мой ответ — левое.")
        val offline = StoryPort { _, _ -> throw StorageFailure.Unavailable("Disconnected", IllegalStateException()) }
        assertThrows(StorageFailure.Unavailable::class.java) {
            CompanionReply(state, words, offline).compare(requireNotNull(state.incomingCompanion()))
        }
        assertEquals(state, saved())
    }
}

internal class CompanionSelectionTest {
    @Test
    fun bothLanguagesCompareWholeWordsWithoutInferringSynonymsOrChoices() {
        val same = CompanionSelection("DIFFERENT", "MiDdLe", "middle").compare("I said MiDdLe.", "I said middle.", english = true)
        assertEquals("Earlier: “MiDdLe”. In reply: “middle”. The selected words match.", same.reply)
        val russian = CompanionSelection("DIFFERENT", "СИНИЙ", "синий").compare("Мой ответ СИНИЙ.", "Выбираю синий.", english = false)
        assertTrue("«СИНИЙ»" in russian.reply && "«синий»" in russian.reply && "слова совпадают" in russian.reply)
        val negative = CompanionSelection("SAME", "left", "not left").compare("left", "not left", english = true)
        assertTrue("That word was used both times." in negative.reply)
        assertFalse("words match" in negative.reply)
        val unknown = CompanionSelection("SAME", "crimson", "red").compare("My word: crimson.", "My word: red.", english = true)
        assertTrue("words differ" in unknown.reply)
        val opposite = CompanionSelection("SAME", "I choose middle", "I choose left")
            .compare("I choose middle", "I choose left", english = true)
        assertTrue("words differ" in opposite.reply)
        val pronoun = CompanionSelection("SAME", "I prefer middle", "I answered left")
            .compare("I prefer middle", "I answered left", english = true)
        assertTrue("words differ" in pronoun.reply)
        val contained = CompanionSelection("DIFFERENT", "I choose middle ring", "I choose middle")
            .compare("I choose middle ring", "I choose middle", english = true)
        assertTrue("contains the other" in contained.reply)
        for (source in listOf("middleward", "x_middle", "middle2", "middle\u0301")) {
            assertThrows(IllegalArgumentException::class.java) {
                CompanionSelection("SAME", "middle", "middle").compare(source, "middle", english = true)
            }
        }
        assertThrows(IllegalArgumentException::class.java) { CompanionSelection("SAME", "x".repeat(121), "x") }
        assertThrows(IllegalArgumentException::class.java) {
            CompanionSelection("SAME", "...", "...").compare("...", "...", english = true)
        }
    }
}
