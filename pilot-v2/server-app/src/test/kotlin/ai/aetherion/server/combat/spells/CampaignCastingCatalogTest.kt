package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogFacts
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.SpellComponent
import ai.aetherion.domain.SpellSchool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignCastingCatalogTest : CampaignCastingFixtureTest() {
    @Test
    fun onlyReviewedNativeClassesGainOptionsAndPaladinRangerDoNotGainHealingWordFromCure() {
        ClassBasis.entries.forEach { basis ->
            val expected = when (basis) {
                ClassBasis.BARD -> listOf("HEALING_WORD")
                ClassBasis.CLERIC -> listOf("HEALING_WORD", "SACRED_FLAME")
                ClassBasis.DRUID -> listOf("HEALING_WORD", "POISON_SPRAY")
                ClassBasis.WARLOCK -> listOf("ELDRITCH_BLAST", "POISON_SPRAY", "HELLISH_REBUKE")
                ClassBasis.SORCERER, ClassBasis.WIZARD -> listOf(
                    "FIRE_BOLT",
                    "POISON_SPRAY",
                    "MAGIC_MISSILE",
                    "RAY_OF_FROST",
                    "SHOCKING_GRASP",
                )
                else -> emptyList()
            }
            assertEquals(expected, casting.options(basis).map { it.name }, basis.name)
        }
    }

    @Test
    fun healingHeaderAdmissionRejectsEveryUnreviewedMechanicalFieldAndMissingRecord() {
        val row = requireNotNull(catalog.findRecord(BlueprintId(CampaignSpell.valueOf("HEALING_WORD").id)))
        val facts = requireNotNull(row.facts.spell)
        val invalid = listOf(
            row.copy(id = BlueprintId("spell:cure-wounds")),
            row.copy(admission = CatalogAdmission.REFERENCE),
            row.copy(domain = CatalogDomain.GEAR),
            row.copy(facts = CatalogFacts()),
        ) + listOf(
            facts.copy(circle = 2), facts.copy(ritual = true), facts.copy(concentration = true),
            facts.copy(castingTime = "action"), facts.copy(school = SpellSchool.EVOCATION),
            facts.copy(rangeText = "30 feet"), facts.copy(components = setOf(SpellComponent.V, SpellComponent.S)),
            facts.copy(durationText = "1 minute"), facts.copy(classes = setOf(SpellClass.PALADIN)),
        ).map { row.copy(facts = CatalogFacts(spell = it)) }
        invalid.forEach { assertTrue(CampaignCasting(replacing(row.id, it)).options(ClassBasis.BARD).isEmpty()) }
        assertTrue(CampaignCasting(replacing(row.id, null)).options(ClassBasis.BARD).isEmpty())
    }

    @Test
    fun cantripHeaderAndAbsentComponentsCannotAdmitExecutionOrSpendResources() {
        val spell = CampaignSpell.valueOf("FIRE_BOLT")
        val row = requireNotNull(catalog.findRecord(BlueprintId(spell.id)))
        val facts = requireNotNull(row.facts.spell)
        val sheet = caster(ClassBasis.WIZARD, spell)
        val before = frame(sheet)
        val invalid = listOf(
            facts.copy(circle = 1), facts.copy(concentration = true), facts.copy(ritual = true),
            facts.copy(castingTime = "bonus-action"), facts.copy(school = SpellSchool.ABJURATION),
            facts.copy(rangeText = "60 feet"), facts.copy(components = null),
            facts.copy(durationText = null), facts.copy(classes = null),
        )
        invalid.forEach { changed ->
            val policy = CampaignCasting(replacing(row.id, row.copy(facts = CatalogFacts(spell = changed))))
            assertFalse(spell in policy.options(ClassBasis.WIZARD))
            assertFalse(policy.available(spell, sheet, before, target, enemies))
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun newlyAdmittedCantripsRejectClassDriftWrongDistanceAndSilentOrUnreviewedVersions() {
        val options = mapOf(
            CampaignSpell.valueOf("ELDRITCH_BLAST") to ClassBasis.WARLOCK,
            CampaignSpell.valueOf("POISON_SPRAY") to ClassBasis.DRUID,
            CampaignSpell.valueOf("SACRED_FLAME") to ClassBasis.CLERIC,
            CampaignSpell.valueOf("RAY_OF_FROST") to ClassBasis.WIZARD,
            CampaignSpell.valueOf("SHOCKING_GRASP") to ClassBasis.SORCERER,
        )
        for ((spell, basis) in options) {
            val row = requireNotNull(catalog.findRecord(BlueprintId(spell.id)))
            val facts = requireNotNull(row.facts.spell)
            val sheet = caster(basis, spell)
            val invalid = listOf(
                facts.copy(classes = requireNotNull(facts.classes) + SpellClass.PALADIN),
                facts.copy(components = setOf(SpellComponent.S)),
                facts.copy(rangeText = "10 feet"),
                facts.copy(school = SpellSchool.DIVINATION),
            ).map { row.copy(facts = CatalogFacts(spell = it)) } + row.copy(admission = CatalogAdmission.REFERENCE)
            for (candidate in invalid) {
                val policy = CampaignCasting(replacing(row.id, candidate))
                assertFalse(spell in policy.options(basis))
                assertFalse(policy.available(spell, sheet, frame(sheet), target, enemies))
            }
        }
        assertTrue(thrown.isEmpty())
    }

    private fun replacing(key: BlueprintId, row: CatalogRecord?): CatalogRepository = object : CatalogRepository by catalog {
        override fun findRecord(id: BlueprintId): CatalogRecord? = if (id == key) row else catalog.findRecord(id)
    }
}
