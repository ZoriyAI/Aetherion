package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * Prevents a zero-HP resident from replying or leaving in narration, without silencing other witnesses.
 * These are dispatcher/storage regressions; live-model plausibility and a separate JVM restart remain release checks.
 */
internal class DownedResidentSpeechRegressionTest : DownedResidentSpeechFixture() {
    @Test
    fun aDownedResidentsPersonalQuestionAndFreeAddressNeverReachTheNarratorOrHistory() {
        downFirstResident()
        narrateInvented = true
        val inputs = listOf(
            MoveKind.QUESTION to "Борис, что произошло?",
            MoveKind.FREE to "Борис, расскажи, что произошло.",
        )
        for ((kind, words) in inputs) {
            narrationKind = if (kind == MoveKind.QUESTION) "ANSWER" else "SCENE"
            requests.clear()
            val before = saved()
            val command = speech(words, kind)
            val view = run(command).also { revision++ }
            val answer = view["answer"] as Narration
            assertEquals(NarrationKind.ANSWER, answer.kind)
            assertTrue(answer.reply.isNotBlank())
            assertEquals("", answer.development)
            assertFalse(invented in answer.reply)
            if (kind == MoveKind.QUESTION) {
                assertTrue(requests.isEmpty(), "A personal QUESTION needs no model")
            } else {
                val (role, scope) = requests.single()
                assertEquals(StoryRole.ACCOUNT_REVIEW, role)
                assertEquals(setOf("current", "resident", "scopeOnly"), scope.fieldNames().asSequence().toSet())
                assertEquals(words, scope.required("current").textValue())
                assertEquals("Борис", scope.required("resident").textValue())
                assertTrue(scope.required("scopeOnly").booleanValue())
            }
            val after = saved()
            assertNoWorldChange(before, after)
            assertEquals(before.placeHistory, after.placeHistory)
            assertReopenedReplay(command, view)
        }
    }

    @Test
    fun anotherResidentCanTestifyEvenWhenTheQuestionMentionsTheDownedResident() {
        downFirstResident()
        topic = "NEWS_SECOND"
        for (words in listOf(
            "Рада, что изменилось за три дня?",
            "Рада, что ты видела перед тем, как Борис упал?",
        )) {
            requests.clear()
            val before = saved()
            val command = speech(words)
            val view = run(command).also { revision++ }
            val answer = view["answer"] as Narration
            assertEquals(NarrationKind.ANSWER, answer.kind)
            assertTrue(secret in answer.reply)
            assertTrue("Рада" in answer.reply)
            val after = saved()
            assertNoWorldChange(before, after)
            val previous = requireNotNull(before.placeHistory)
            val current = requireNotNull(after.placeHistory)
            assertEquals(previous.reports, current.reports)
            assertEquals(previous.hearings, current.hearings.dropLast(1))
            val hearing = current.hearings.last()
            assertEquals(ResidentKey.SECOND, hearing.witness)
            assertEquals(command.operation, hearing.operation)
            assertEquals(FIRST_PLACE, hearing.place)
            assertEquals(
                previous.known(FIRST_PLACE, ResidentKey.SECOND, before.minute).map { it.key() },
                hearing.reports,
            )
            assertTrue(requests.all { it.first == StoryRole.ACCOUNT_REVIEW })
            assertReopenedReplay(command, view)
        }
    }

    @Test
    fun anAvailableListenersFailedAnswerCanRetryTheSameOperationWithoutInventingOrDuplicatingAnEvent() {
        downFirstResident()
        val before = saved()
        val command = speech("Рада, что означает этот знак?")
        failNextNarration = true
        assertThrows(StorageFailure.Unavailable::class.java) { run(command) }
        assertEquals(before, saved())
        assertTrue(requests.any { it.first == StoryRole.GM })
        val view = run(command).also { revision++ }
        val answer = view["answer"] as Narration
        assertEquals(NarrationKind.ANSWER, answer.kind)
        assertTrue(answer.reply.isNotBlank())
        assertNoWorldChange(before, saved())
        assertEquals(before.placeHistory, saved().placeHistory)
        assertReopenedReplay(command, view)
    }
}

/** Mixed declarations use the ordinary dispatcher and persist once; this fixture cannot prove live scope accuracy. */
internal class MixedDownedResidentSpeechRegressionTest : DownedResidentSpeechFixture() {
    @Test
    fun checkingAndBandagingADownedListenerReachesOrdinaryClassificationAndReopenedHistory() {
        downFirstResident()
        scopeReply = """{"scope":"PLAY"}"""
        narrationKind = "SCENE"
        for (words in listOf(
            "Борис, я проверяю твой пульс и перевязываю рану",
            "Борис, I check your pulse and bandage your wound.",
        )) {
            requests.clear()
            val before = saved()
            val command = speech(words, MoveKind.FREE)
            val view = run(command).also { revision++ }
            val answer = view["answer"] as Narration
            assertEquals(Narration(NarrationKind.SCENE, mixedNarration.reply, mixedNarration.development), answer)
            val scope = requests.filter { it.first == StoryRole.ACCOUNT_REVIEW && it.second.path("scopeOnly").asBoolean() }
            assertEquals(1, scope.size)
            assertEquals("Борис", scope.single().second.required("resident").textValue())
            assertTrue(requests.any { it.first == StoryRole.ACTIVITY })
            assertEquals(1, requests.count { it.first == StoryRole.GM })
            val prompt = requests.single { it.first == StoryRole.GM }.second
            assertEquals(words, prompt.at("/current/words").textValue())
            val listener = prompt.required("people").single { it.required("person").asText() == "Борис" }
            assertTrue(listener.required("down").booleanValue())
            val after = saved()
            assertEquals(before.actors, after.actors)
            assertEquals(before.residents, after.residents)
            assertEquals(before.placeHistory, after.placeHistory)
            assertEquals(before.base.story.history, after.base.story.history.dropLast(1))
            assertEquals(words, after.base.story.history.last().hero.words)
            assertEquals(answer, after.base.story.history.last().gm)
            assertFalse(invented in after.base.story.history.last().gm.toString())
            assertReopenedReplay(command, view)
        }
    }

    @Test
    fun invalidScopeCannotDiscardAnActionOrAppendHistoryAndSameOperationCanRetry() {
        downFirstResident()
        val before = saved()
        val command = speech("Борис, проверяю пульс.", MoveKind.FREE)
        for (invalid in listOf("{}", """{"scope":"OFFER"}""", """{"scope":"WORDS","reply":"yes"}""")) {
            requests.clear()
            scopeReply = invalid
            assertThrows(StorageFailure.Unavailable::class.java) { run(command) }
            assertEquals(before, saved())
            assertEquals(listOf(StoryRole.ACCOUNT_REVIEW), requests.map { it.first })
        }
        scopeReply = """{"scope":"PLAY"}"""
        narrationKind = "SCENE"
        val view = run(command).also { revision++ }
        assertEquals(NarrationKind.SCENE, (view["answer"] as Narration).kind)
        assertReopenedReplay(command, view)
    }

    @Test
    fun fullInitialNameWinsOverItsPrefixEvenWithALaterVocativeForTheDownedPerson() {
        residentName = "Tom"
        otherName = "Thomas"
        downFirstResident()
        val game = saved()
        val words = "Thomas, what did you see? Tom, stay there."
        assertEquals(ResidentKey.SECOND, game.residents.directListener(game.base.story.world, words))
        assertEquals(ResidentKey.OPENING, game.residents.directListener(game.base.story.world, "Tom, can you hear me?"))
        assertNull(game.residents.directListener(game.base.story.world, "Thomasina, can you hear me? Tom, listen."))
        topic = "NEWS_SECOND"
        val command = speech(words)
        val view = run(command).also { revision++ }
        assertTrue(secret in (view["answer"] as Narration).reply)
        assertTrue(requests.none { it.second.path("scopeOnly").asBoolean() })
        assertEquals(ResidentKey.SECOND, saved().placeHistory!!.hearings.last().witness)
        assertReopenedReplay(command, view)
    }
}
