package ai.aetherion.server

import ai.aetherion.ai.IntentResult
import ai.aetherion.ai.NetworkntIntentAdapter
import ai.aetherion.ai.Refusal
import ai.aetherion.ai.SpeechSource
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.TurnId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Test

internal class IntentReviewTest : SituationTrialFixture() {
    @Test
    fun proposalCannotChangeTheSaveOrReuseARecordedTurn() {
        val source = SpeechSource(base, seat, TurnId("one"), 0, "Иду")
        val json = """{"actor":"p1","raw":"Иду","kind":"INTENT","intent":{"type":"MOVE"}}"""
        val adapter = NetworkntIntentAdapter()
        useStore { db ->
            val trial = SituationTrial(db, pin)
            trial.create(base, draft(2), emptyList())
            val before = db.load(base)
            assertInstanceOf(IntentResult.Review::class.java, trial.review(source, json, adapter))
            assertEquals(IntentResult.Rejected(Refusal.SOURCE), trial.review(source.copy(seat = ActorId("p2")), json, adapter))
            val absent = source.copy(seat = ActorId("p3"))
            assertEquals(IntentResult.Rejected(Refusal.NOT_SEATED), trial.review(absent, json, adapter))
            assertEquals(before, db.load(base))
            trial.commit(base, seat, 0, event("one", "fact"))
        }
        useStore { db ->
            val trial = SituationTrial(db, pin)
            assertEquals(IntentResult.Rejected(Refusal.STALE), trial.review(source, json, adapter))
            assertEquals(IntentResult.Rejected(Refusal.STALE), trial.review(source.copy(version = 1), json, adapter))
            assertEquals(1L, trial.read(base).version)
        }
    }
}
