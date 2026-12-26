package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.SpellCastTiming
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.SpellComponent
import ai.aetherion.domain.SpellFacts
import ai.aetherion.domain.SpellRange
import ai.aetherion.domain.SpellSchool
import ai.aetherion.rules.CheckAbility

/** ADR-0053 admits only the two reviewed level-one effects; catalog labels never select mechanics. */
internal class CampaignCastingCatalog(private val catalog: CatalogRepository) {
    fun admitted(spell: CampaignSpell, basis: ClassBasis): Boolean {
        val tradition = tradition(basis) ?: return false
        if (tradition !in classes(spell)) return false
        val facts = read(spell) ?: return false
        return tradition in (facts.classes ?: emptySet()) && reviewed(spell, facts)
    }

    private fun read(spell: CampaignSpell): SpellFacts? {
        val key = BlueprintId(spell.id)
        val row = catalog.findRecord(key) ?: return null
        if (row.id != key || row.domain != CatalogDomain.SPELL || row.admission != CatalogAdmission.ACCEPTED) return null
        if (row.facts.equipment != null || row.facts.monster != null) return null
        return row.facts.spell
    }

    private fun reviewed(spell: CampaignSpell, facts: SpellFacts): Boolean {
        if (facts.ritual || facts.concentration || facts.durationText != "instantaneous") return false
        val expected = header(spell)
        return facts.circle == expected.circle &&
            facts.school == expected.school &&
            (facts.range as? SpellRange.DistanceFeet)?.feet?.value == expected.feet &&
            facts.parsedCastingTime()?.timing == expected.timing &&
            facts.components == expected.components
    }

    private fun header(spell: CampaignSpell): CampaignCastingHeader = when (spell) {
        CampaignSpell.HEALING_WORD -> CampaignCastingHeader(
            1,
            60,
            SpellCastTiming.BonusAction,
            SpellSchool.ABJURATION,
            setOf(SpellComponent.V),
        )
        CampaignSpell.FIRE_BOLT -> CampaignCastingHeader(
            0,
            120,
            SpellCastTiming.Action,
            SpellSchool.EVOCATION,
            setOf(SpellComponent.V, SpellComponent.S),
        )
    }

    fun modifier(sheet: CharacterSheet): Int = sheet.abilityModifier(
        when (sheet.basis) {
            ClassBasis.BARD, ClassBasis.SORCERER -> CheckAbility.CHA
            ClassBasis.CLERIC, ClassBasis.DRUID -> CheckAbility.WIS
            ClassBasis.WIZARD -> CheckAbility.INT
            else -> error("Class has no admitted targeted spell")
        },
    )

    private fun classes(spell: CampaignSpell): Set<SpellClass> = when (spell) {
        CampaignSpell.HEALING_WORD -> setOf(SpellClass.BARD, SpellClass.CLERIC, SpellClass.DRUID)
        CampaignSpell.FIRE_BOLT -> setOf(SpellClass.SORCERER, SpellClass.WIZARD)
    }

    private fun tradition(basis: ClassBasis): SpellClass? = when (basis) {
        ClassBasis.BARD -> SpellClass.BARD
        ClassBasis.CLERIC -> SpellClass.CLERIC
        ClassBasis.DRUID -> SpellClass.DRUID
        ClassBasis.SORCERER -> SpellClass.SORCERER
        ClassBasis.WIZARD -> SpellClass.WIZARD
        else -> null
    }
}

private data class CampaignCastingHeader(
    val circle: Int,
    val feet: Int,
    val timing: SpellCastTiming,
    val school: SpellSchool,
    val components: Set<SpellComponent>,
)
