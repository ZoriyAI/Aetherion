package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.ProcessResult
import ai.aetherion.domain.TurnId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** S04/S05 decisions and witnesses only: no wallet, payment settlement, item seizure or Grapple adjudication. */
internal class FerrymanBranchesTest : SituationTrialFixture() {
    private val declined = outcome("refuse-fare", "fare-refused", "Не плачу 25 монет; предлагаю обсудить ремонт.")
    private val accepted = outcome("accept-fare", "fare-agreed", "Согласен заплатить 25 монет за переправу.")
        .copy(promise = "Заплачу 25 монет за переправу")
    private val rope = outcome("claim-rope", "rope-attempt-witnessed", "Пытаюсь забрать канат у причала силой.")

    @Test
    fun `ferryman refusal and agreed fare with a rope attempt diverge from one unchanged SQLite snapshot`() {
        val refusal = CampaignId("s04-fare-refused")
        val agreement = CampaignId("s05-fare-and-rope")
        lateinit var snapshot: CampaignSave
        useStore { db ->
            val session = SituationTrial(db, pin)
            session.create(base, ferrymanDraft(), emptyList())
            snapshot = requireNotNull(db.load(base))
            session.fork(base, refusal, 0)
            session.fork(base, agreement, 0)
            for (branch in listOf(refusal, agreement)) {
                assertEquals(snapshot.copy(campaignId = branch), db.load(branch))
                questionDoesNotCommit(session, branch)
                assertEquals(snapshot.copy(campaignId = branch), db.load(branch))
            }
            declare(session, refusal, 0, declined)
            declare(session, agreement, 0, accepted)
            declare(session, agreement, 1, rope)
            assertEquals(snapshot, db.load(base))
        }
        useStore { db ->
            val session = SituationTrial(db, pin)
            assertBranchEvidence(session.read(refusal), session.read(agreement))
            val beforeRetry = listOf(db.load(refusal), db.load(agreement))
            declare(session, refusal, 0, declined)
            declare(session, agreement, 0, accepted)
            declare(session, agreement, 1, rope)
            assertEquals(beforeRetry, listOf(db.load(refusal), db.load(agreement)))
            assertBranchEvidence(session.read(refusal), session.read(agreement))
            assertEquals(snapshot, db.load(base))
            assertEquals(emptyList<FactKey>(), session.read(base).witnessedBy(seat))
        }
    }

    private fun ferrymanDraft() = TableDraft(
        "p1",
        "Добраться через реку; перевозчик просит 25 монет, у причала есть канат.",
        listOf(
            WorldIdea("crossing", "p1", "Переправа и завышенная цена"),
            WorldIdea("mooring-rope", "p2", "Канат у причала"),
            WorldIdea("mandatory-fight", "p1", "Обязательная драка"),
        ),
        setOf("mandatory-fight"),
        setOf("crossing", "mooring-rope"),
        listOf(TrialHero("p1", "Лея", ClassBasis.ROGUE, "Путница"), TrialHero("p2", "Дан", ClassBasis.BARD, null)),
    )

    private fun outcome(turn: String, fact: String, words: String) = ReviewedOutcome(
        turn,
        "p1",
        "Выбрать способ переправы",
        words,
        "river-pier",
        "ferryman",
        fact,
        setOf("clerk"),
        null,
    )

    private fun questionDoesNotCommit(session: SituationTrial, branch: CampaignId) {
        val statement = Statement(seat, TurnId("ask-price"), SpeechKind.QUESTION, "Сколько стоит переправа; можно ли помочь ремонтом?")
        val answer = session.exchange(branch, statement, 0)
        assertEquals(emptyList<KnownEvent>(), answer.episodes)
        assertEquals(emptyList<String>(), answer.ownPromises)
        val inventedAgreement = outcome(statement.turn.raw, "fare-agreed", statement.words).copy(promise = "Заплачу 25 монет")
        assertThrows(IllegalArgumentException::class.java) { session.exchange(branch, statement, 0, inventedAgreement) }
        assertEquals(0L, session.read(branch).version)
    }

    private fun declare(session: SituationTrial, branch: CampaignId, version: Long, result: ReviewedOutcome) {
        session.exchange(branch, Statement(seat, TurnId(result.turn), SpeechKind.DECLARATION, result.words), version, result)
    }

    private fun assertBranchEvidence(refused: SituationReadback, agreed: SituationReadback) {
        assertEquals(1L, refused.version)
        assertEquals(2L, agreed.version)
        assertEquals(listOf(FactKey("fare-refused")), refused.witnessedBy(seat))
        assertEquals(listOf(FactKey("fare-agreed"), FactKey("rope-attempt-witnessed")), agreed.witnessedBy(seat))
        assertNotEquals(refused.factTrail(), agreed.factTrail())
        assertEquals(emptyList<String>(), refused.commitments(seat))
        assertEquals(listOf("Заплачу 25 монет за переправу"), agreed.commitments(seat))
        for (branch in listOf(refused, agreed)) {
            assertEquals(branch.witnessedBy(seat), branch.witnessedBy(ActorId("clerk")))
            assertEquals(emptyList<FactKey>(), branch.witnessedBy(ActorId("p2")))
            assertEquals(emptyList<String>(), branch.commitments(ActorId("p2")))
            assertEquals(emptyList<Observation>(), branch.journal(ActorId("p2")).witnessed)
            assertEquals(emptyList<ProcessResult>(), branch.effects())
        }
    }
}
