package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.TurnId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class DecisionGuardTest : SituationTrialFixture() {
    @Test
    fun duplicateCannotBecomeOpeningOrLaterEventEvenWithAnotherAuthor() = useStore { db ->
        val original = draft(2)
        val trial = SituationTrial(db, pin)
        for (text in listOf("Обязательная дуэль", "  ОБЯЗАТЕЛЬНАЯ\u00a0 дуэль  ")) {
            val alias = WorldIdea("renamed", "p2", text)
            assertThrows(IllegalArgumentException::class.java) {
                trial.create(base, original.copy(ideas = original.ideas + alias, opening = setOf(alias.key)), emptyList())
            }
            assertNull(db.load(base))
        }
    }

    @Test
    fun unrelatedVoluntaryActionStaysAvailable() {
        val original = draft(1)
        val alternative = WorldIdea("history", "p1", "Изучить историю дуэлей без боя")
        val next = original.copy(ideas = original.ideas + alternative, opening = setOf(alternative.key))
        useStore { db -> SituationTrial(db, pin).create(base, next, emptyList()) }
        useStore { db -> assertEquals(next, SituationTrial(db, pin).read(base).draft) }
    }

    @Test
    fun vetoSurvivesADeclaredTranslationAndUnknownRootsFail() {
        val baseDraft = draft(3)
        val rival = WorldIdea("another", "p3", "A compulsory trial by combat")
        for (key in listOf("required-duel", "unknown")) {
            assertThrows(IllegalArgumentException::class.java) { baseDraft.deriveOpening(rival, setOf(FactKey(key))) }
        }
        val proposal = baseDraft.deriveOpening(WorldIdea("other", "p3", "Examine the docks"), setOf(FactKey("water")))
        assertEquals(baseDraft.opening + "other", proposal.opening)
    }

    @Test
    fun discussionAndAmbiguityNeverCreateFactsAndNarrationCannotChangeTheSpeaker() = useStore { db ->
        val trial = SituationTrial(db, pin)
        trial.create(base, draft(4), emptyList())
        val result = event("one", "copied")
        for (kind in SpeechKind.entries) {
            val words = Statement(seat, TurnId("one"), kind, result.words)
            assertEquals(emptyList<KnownEvent>(), trial.exchange(base, words, 0).episodes)
            if (kind != SpeechKind.DECLARATION) {
                assertThrows(IllegalArgumentException::class.java) { trial.exchange(base, words, 0, result) }
            }
        }
        val action = Statement(seat, TurnId("one"), SpeechKind.DECLARATION, result.words)
        for (forged in listOf(result.copy(actor = "p2"), result.copy(words = "other"), result.copy(turn = "two"))) {
            assertThrows(IllegalArgumentException::class.java) { trial.exchange(base, action, 0, forged) }
        }
        assertEquals(0L, trial.read(base).version)
        assertEquals(trial.exchange(base, action, 0, result), trial.exchange(base, action, 0, result))
        assertEquals(1L, trial.read(base).version)
    }

    @Test
    fun visibilityPrecedesLimitAndOwnCommitmentSurvivesReopen() {
        useStore { db ->
            val trial = SituationTrial(db, pin)
            trial.create(base, draft(2), emptyList())
            trial.commit(base, seat, 0, event("one", "heard").copy(promise = "Верну ключ"))
            trial.commit(base, seat, 1, event("two", "private").copy(witnesses = emptySet()))
        }
        useStore { db ->
            val view = SituationTrial(db, pin).read(base)
            val clerk = view.recall(ActorId("clerk"), 1)
            assertEquals(listOf(KnownEvent(TurnId("one"), FactKey("heard"))), clerk.episodes)
            assertEquals(emptyList<String>(), clerk.ownPromises)
            assertEquals(listOf("Верну ключ"), view.recall(seat, 1).ownPromises)
            assertEquals(Recall(emptyList(), emptyList()), view.recall(ActorId("p2")))
        }
    }
}
