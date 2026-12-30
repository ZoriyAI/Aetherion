package ai.aetherion.server

import ai.aetherion.ai.IntentResult
import ai.aetherion.ai.NetworkntIntentAdapter
import ai.aetherion.ai.Refusal
import ai.aetherion.ai.SpeechSource
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroSkills
import ai.aetherion.rules.RequiredSense
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.Skill
import ai.aetherion.rules.SkillTraining
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal abstract class IntentToSkillCommitFixture : SituationTrialFixture() {
    protected val speech = "Осматриваю край пристани в поисках следов на канате"
    protected val turn = TurnId("t-search-1")
    protected val p1 = ActorId("p1")
    protected val p2 = ActorId("p2")
    protected val adapter = NetworkntIntentAdapter()
    protected val intentJson = """
        {
          "kind": "INTENT",
          "actor": "p1",
          "raw": "$speech",
          "intent": {"type": "SEARCH", "target": "pier_rope", "method": "visual"},
          "confidence": 0.94,
          "needs_clarification": false
        }
    """.trimIndent()

    protected val source = SpeechSource(base, p1, turn, 0L, speech)
    protected val ruling = SearchRuling(
        source,
        EntityId("harbor"),
        EntityId("pier_rope"),
        "visual",
        RequiredSense.SIGHT,
        DifficultyClass(16),
        FactKey("rope:water_marks_found"),
        FactKey("search:inconclusive"),
    )
    protected val scores =
        AbilityScores(AbilityScore(10), AbilityScore(14), AbilityScore(12), AbilityScore(12), AbilityScore(16), AbilityScore(10))
    protected val skills = HeroSkills(p1, CharacterLevel(5), scores, mapOf(Skill.PERCEPTION to SkillTraining.PROFICIENT))
    protected val p1Sheet = CombatantFactory.assemble(
        ActorStateCodec.restore(p1, HitPoints(12), HitPoints(12)),
        ArmorClass(14),
        Point3(0.0, 0.0, 0.0),
        30.0,
    )
    protected val combat = CombatState(mapOf(p1 to p1Sheet))
    protected val catalogPath = Path.of(System.getProperty("aetherion.root"), "data/catalog-v2.sqlite")
    protected val catalog = SqliteCatalogAdapter(catalogPath, expectedCatalogHash())
    protected val faces = ArrayDeque<Int>()
    protected val engine = CombatEngine(
        catalog,
        ReviewedBlueprints { null },
        DicePort { die ->
            assertEquals(20, die.value)
            faces.removeFirst()
        },
    )

    @AfterEach
    fun close() = catalog.close()
}

internal class IntentToSkillCommitIntegrationTest : IntentToSkillCommitFixture() {
    @Test
    fun onlyTheSuccessfulBranchRevealsTheClueEvenAfterReopening() {
        val other = CampaignId("other")
        faces.addAll(listOf(12, 1))
        useStore { db ->
            val trial = SituationTrial(db, pin)
            trial.create(base, draft(2), emptyList())
            trial.fork(base, other, 0)
            val success = trial.review(source, intentJson, adapter)
            val alternate = ruling.copy(speech = source.copy(campaign = other))
            val failure = trial.review(alternate.speech, intentJson, adapter)
            assertEquals(18, trial.resolveSearch(success, ruling, p1, skills, combat, engine)?.total)
            assertEquals(7, trial.resolveSearch(failure, alternate, p1, skills, combat, engine)?.total)
        }
        useStore { db ->
            val trial = SituationTrial(db, pin)
            for ((campaign, expected) in listOf(base to ruling.found, other to ruling.missed)) {
                val readback = trial.read(campaign)
                assertEquals(1L, readback.version)
                assertEquals(listOf(Observation(p1.raw, expected.raw)), readback.journal(p1).witnessed)
                assertTrue(readback.journal(p2).witnessed.isEmpty())
                assertEquals(turn, readback.factTrail().single().turn)
            }
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun onlyTheConfirmedSeatWithMatchingSkillsCanRoll() = useStore { db ->
        val trial = SituationTrial(db, pin)
        trial.create(base, draft(2), emptyList())
        val pending = trial.review(source, intentJson, adapter)
        assertNull(trial.resolveSearch(pending, ruling, null, skills, combat, engine))
        assertThrows(IllegalArgumentException::class.java) { trial.resolveSearch(pending, ruling, p2, skills, combat, engine) }
        val other = HeroSkills(p2, CharacterLevel(1), scores, emptyMap())
        assertThrows(IllegalArgumentException::class.java) { trial.resolveSearch(pending, ruling, p1, other, combat, engine) }
        assertEquals(0L, trial.read(base).version)
    }
}

internal class IntentToSkillCommitEdgeCasesTest : IntentToSkillCommitFixture() {
    @Test
    fun rejectedOrSubstitutedProposalAndInvalidBranchesCannotRoll() = useStore { db ->
        val trial = SituationTrial(db, pin)
        trial.create(base, draft(2), emptyList())
        val pending = trial.review(source, intentJson, adapter)
        val wrong = listOf(
            ruling.copy(speech = source.copy(campaign = CampaignId("elsewhere"))),
            ruling.copy(speech = source.copy(words = "Ищу выход")),
            ruling.copy(target = EntityId("other")),
            ruling.copy(method = "listen"),
            ruling.copy(missed = FactKey("required-duel")),
        )
        for (candidate in wrong) {
            assertThrows(IllegalArgumentException::class.java) { trial.resolveSearch(pending, candidate, p1, skills, combat, engine) }
        }
        for (text in listOf("{}", intentJson.replace("SEARCH", "ATTACK"))) {
            val rejected = trial.review(source, text, adapter)
            assertThrows(IllegalArgumentException::class.java) { trial.resolveSearch(rejected, ruling, p1, skills, combat, engine) }
        }
        assertEquals(0L, trial.read(base).version)
    }

    @Test
    fun replayAndStaleReviewAreRejectedBeforeAnotherRoll() = useStore { db ->
        val trial = SituationTrial(db, pin)
        trial.create(base, draft(2), emptyList())
        val first = trial.review(source, intentJson, adapter)
        val later = ruling.copy(speech = source.copy(turn = TurnId("another")))
        val pending = trial.review(later.speech, intentJson, adapter)
        faces.add(10)
        assertEquals(true, trial.resolveSearch(first, ruling, p1, skills, combat, engine)?.success)
        assertThrows(IllegalArgumentException::class.java) { trial.resolveSearch(first, ruling, p1, skills, combat, engine) }
        assertThrows(IllegalArgumentException::class.java) { trial.resolveSearch(pending, later, p1, skills, combat, engine) }
        assertEquals(IntentResult.Rejected(Refusal.STALE), trial.review(source.copy(version = 1), intentJson, adapter))
        assertEquals(1L, trial.read(base).version)
    }
}
