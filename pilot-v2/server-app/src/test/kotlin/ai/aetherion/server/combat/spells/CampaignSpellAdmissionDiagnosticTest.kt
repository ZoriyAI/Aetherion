package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.lang.System.Logger.Level

/** Admission diagnostics contain closed reasons only and never hide repository failures or repeat successful reads. */
internal class CampaignSpellAdmissionDiagnosticTest : CampaignCastingFixtureTest() {
    private val rows = mutableListOf<Pair<Level, String>>()
    private val spell = CampaignSpell.valueOf("HEALING_WORD")

    @Test
    fun successfulRepeatedReadsEmitOnlyOneInfoAndDriftRemainsRejected() {
        var changed = false
        val source = object : CatalogRepository by catalog {
            override fun findRecord(id: BlueprintId): CatalogRecord? = catalog.findRecord(id)?.let { record ->
                if (!changed || id != BlueprintId(spell.id)) return@let record
                val facts = requireNotNull(record.facts.spell).copy(durationText = "private rejected value")
                record.copy(facts = record.facts.copy(spell = facts))
            }
        }
        val policy = CampaignSpellAdmission(source) { level, reason -> rows += level to reason }
        repeat(3) { assertNotNull(policy.read(spell)) }
        changed = true
        assertNull(policy.read(spell))
        assertEquals(listOf(Level.INFO, Level.WARNING), rows.map { it.first })
        assertFalse(rows.joinToString().contains("private"))
    }

    @Test
    fun documentedInvalidCastingSyntaxIsAClosedWarningRatherThanAParserException() {
        val source = object : CatalogRepository by catalog {
            override fun findRecord(id: BlueprintId): CatalogRecord? = catalog.findRecord(id)?.let { record ->
                if (id != BlueprintId(spell.id)) return@let record
                val facts = requireNotNull(record.facts.spell).copy(castingTime = "private malformed syntax")
                record.copy(facts = record.facts.copy(spell = facts))
            }
        }
        assertNull(CampaignSpellAdmission(source) { level, reason -> rows += level to reason }.read(spell))
        assertEquals(listOf(Level.WARNING to "HEADER_REJECTED_OUTCOME_DENIED"), rows)
    }

    @Test
    fun repositoryFailuresRetainIdentityAndCauseAndCanBeRetriedWithoutPrivateDiagnostics() {
        val cause = IllegalStateException("private storage cause")
        val failure = StorageFailure.Unavailable("private storage details", cause)
        val policy = CampaignSpellAdmission(failing(failure)) { level, reason -> rows += level to reason }
        repeat(2) {
            assertSame(failure, assertThrows(StorageFailure.Unavailable::class.java) { policy.read(spell) })
        }
        assertSame(cause, failure.cause)
        assertEquals(List(2) { Level.ERROR to "CATALOG_READ_FAILED_OUTCOME_RETRYABLE" }, rows)
        assertFalse(rows.joinToString().contains("private"))
    }

    @Test
    fun unexpectedRepositoryArgumentFailureIsNotConfusedWithCastingTimeRejection() {
        val failure = IllegalArgumentException("private adapter defect")
        val policy = CampaignSpellAdmission(failing(failure)) { level, reason -> rows += level to reason }
        assertSame(failure, assertThrows(IllegalArgumentException::class.java) { policy.read(spell) })
        assertEquals(listOf(Level.ERROR to "CATALOG_READ_FAILED_OUTCOME_RETRYABLE"), rows)
    }

    private fun failing(failure: RuntimeException): CatalogRepository = object : CatalogRepository by catalog {
        override fun findRecord(id: BlueprintId): CatalogRecord? = throw failure
    }
}
