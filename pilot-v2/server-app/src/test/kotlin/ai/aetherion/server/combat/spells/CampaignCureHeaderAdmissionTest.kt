package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Touch preparation must admit exactly the database recipe, rather than trusting a matching class membership alone. */
internal class CampaignCureHeaderAdmissionTest : CampaignCureFixture() {
    private val key = BlueprintId(CampaignSpell.touchHealing.id)
    private val original = requireNotNull(catalog.findRecord(key))
    private val facts = requireNotNull(original.facts.spell)

    @Test
    fun changedOrMissingDurationNeverAdmitsTouchPreparation() {
        listOf(null, "1 minute", "until dispelled").forEach { duration ->
            val changed = facts.copy(durationText = duration)
            assertFalse(
                CampaignBattleCure(replacing(original.copy(facts = original.facts.copy(spell = changed)))).canPrepare(ClassBasis.BARD),
            )
        }
    }

    @Test
    fun removingOrAddingOtherClassesRejectsEvenWhenTheChosenCasterRemainsListed() {
        val classes = requireNotNull(facts.classes)
        for (changed in listOf(classes - SpellClass.RANGER, classes + SpellClass.WIZARD)) {
            val header = facts.copy(classes = changed)
            assertFalse(
                CampaignBattleCure(replacing(original.copy(facts = original.facts.copy(spell = header)))).canPrepare(ClassBasis.BARD),
            )
        }
    }

    @Test
    fun unsupportedCastingSyntaxIsARejectedOptionRatherThanAnUnhandledParserFailure() {
        val changed = facts.copy(castingTime = "2 Actions")
        assertFalse(CampaignBattleCure(replacing(original.copy(facts = original.facts.copy(spell = changed)))).canPrepare(ClassBasis.BARD))
        val ranged = CampaignSpell.valueOf("HEALING_WORD")
        val record = requireNotNull(catalog.findRecord(BlueprintId(ranged.id)))
        val header = requireNotNull(record.facts.spell).copy(castingTime = "2 Actions")
        val changedCatalog = replacing(record.copy(facts = record.facts.copy(spell = header)), record.id)
        assertFalse(CampaignCastingCatalog(changedCatalog).admitted(ranged, ClassBasis.BARD))
    }

    @Test
    fun unavailableRepositoryRemainsAnExplicitFailureAndCanBeRetried() {
        val failure = StorageFailure.Unavailable("private source details", IllegalStateException("private cause"))
        var failed = true
        val source = object : CatalogRepository by catalog {
            override fun findRecord(id: BlueprintId): CatalogRecord? {
                if (failed) throw failure
                return catalog.findRecord(id)
            }
        }
        val policy = CampaignBattleCure(source)
        assertSame(failure, assertThrows(StorageFailure.Unavailable::class.java) { policy.canPrepare(ClassBasis.BARD) })
        failed = false
        org.junit.jupiter.api.Assertions.assertTrue(policy.canPrepare(ClassBasis.BARD))
    }

    private fun replacing(row: CatalogRecord?, replaced: BlueprintId = key): CatalogRepository = object : CatalogRepository by catalog {
        override fun findRecord(id: BlueprintId): CatalogRecord? = if (id == replaced) row else catalog.findRecord(id)
    }
}
