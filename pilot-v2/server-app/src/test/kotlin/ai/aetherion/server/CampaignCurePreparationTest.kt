package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.SpellClass
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignCurePreparationTest : CampaignCureFixture() {
    @Test
    fun preparationRequiresExplicitChoiceAndOneOfTheFiveCatalogClasses() {
        val eligible = setOf(ClassBasis.BARD, ClassBasis.CLERIC, ClassBasis.DRUID, ClassBasis.PALADIN, ClassBasis.RANGER)
        for (basis in ClassBasis.entries) {
            assertEquals(basis in eligible, battle.canPrepareCure(basis))
            val ordinary = cureSheet(basis, prepared = false)
            assertFalse(ordinary.preparedCureWounds)
            assertEquals(basis in eligible, battle.canPrepareCure(ordinary))
            if (basis in eligible) {
                assertTrue(cureSheet(basis).preparedCureWounds)
            } else {
                assertThrows(IllegalArgumentException::class.java) { cureSheet(basis) }
            }
        }
        assertFalse(CharacterSheetInput::class.java.recordComponents.any { it.name == "preparedCureWounds" })
    }

    @Test
    fun preparationChecksTheActualAcceptedSpellHeaderAndClassMembership() {
        val real = requireNotNull(catalog.findRecord(BlueprintId("spell:cure-wounds")))
        val facts = requireNotNull(real.facts.spell)
        val wrong = listOf(
            real.copy(admission = CatalogAdmission.REFERENCE),
            real.copy(domain = CatalogDomain.GEAR),
            real.copy(id = BlueprintId("spell:healing-word")),
            real.copy(facts = real.facts.copy(spell = facts.copy(castingTime = "bonus-action"))),
            real.copy(facts = real.facts.copy(spell = facts.copy(classes = setOf(SpellClass.WIZARD)))),
            real.copy(facts = real.facts.copy(spell = facts.copy(ritual = true))),
        )
        for (row in wrong) assertFalse(CampaignBattleCure(substitute(row)).canPrepare(ClassBasis.BARD))
        assertFalse(CampaignBattleCure(substitute(null)).canPrepare(ClassBasis.BARD))
    }

    @Test
    fun staticCatalogHeaderIsReadOnceForAllPreparationAndAvailabilityChecks() {
        var reads = 0
        val measured = object : CatalogRepository by catalog {
            override fun findRecord(id: BlueprintId): CatalogRecord? {
                reads++
                return catalog.findRecord(id)
            }
        }
        val policy = CampaignBattleCure(measured)
        repeat(3) {
            assertTrue(policy.canPrepare(ClassBasis.BARD))
            assertTrue(policy.canPrepare(ClassBasis.CLERIC))
            assertFalse(policy.canPrepare(ClassBasis.WIZARD))
        }
        assertEquals(1, reads)
    }

    private fun substitute(row: CatalogRecord?): CatalogRepository = object : CatalogRepository by catalog {
        override fun findRecord(id: BlueprintId): CatalogRecord? = if (id ==
            BlueprintId("spell:cure-wounds")
        ) {
            row
        } else {
            catalog.findRecord(id)
        }
    }
}
