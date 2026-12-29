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
import ai.aetherion.rules.CheckAbility

/** ADR-0053 and ADR-0075 admit reviewed level-one character options; catalog labels never select mechanics. */
internal class CampaignCastingCatalog(private val catalog: CatalogRepository) {
    fun admitted(spell: CampaignSpell, basis: ClassBasis): Boolean {
        val tradition = tradition(basis) ?: return false
        if (tradition !in classes(spell)) return false
        val facts = read(spell) ?: return false
        return facts.classes == classes(spell) && reviewed(spell, facts)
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
        return facts.school == spell.school &&
            (facts.range as? SpellRange.DistanceFeet)?.feet?.value == spell.feet &&
            matchesCasting(facts, spell)
    }

    private fun matchesCasting(facts: SpellFacts, spell: CampaignSpell): Boolean {
        val word = spell == CampaignSpell.HEALING_WORD
        val components = if (word) setOf(SpellComponent.V) else setOf(SpellComponent.V, SpellComponent.S)
        val leveled = spell in setOf(CampaignSpell.HEALING_WORD, CampaignSpell.MAGIC_MISSILE, CampaignSpell.HELLISH_REBUKE)
        return facts.circle == (if (leveled) 1 else 0) &&
            facts.parsedCastingTime()?.timing == timing(spell) &&
            facts.components == components
    }

    private fun timing(spell: CampaignSpell): SpellCastTiming = when (spell) {
        CampaignSpell.HEALING_WORD -> SpellCastTiming.BonusAction
        CampaignSpell.HELLISH_REBUKE -> SpellCastTiming.Reaction(null)
        else -> SpellCastTiming.Action
    }

    fun modifier(sheet: CharacterSheet): Int = sheet.abilityModifier(
        when (sheet.basis) {
            ClassBasis.BARD, ClassBasis.SORCERER, ClassBasis.WARLOCK -> CheckAbility.CHA
            ClassBasis.CLERIC, ClassBasis.DRUID -> CheckAbility.WIS
            ClassBasis.WIZARD -> CheckAbility.INT
            else -> error("Class has no admitted targeted spell")
        },
    )

    private fun classes(spell: CampaignSpell): Set<SpellClass> = when (spell) {
        CampaignSpell.HEALING_WORD -> setOf(SpellClass.BARD, SpellClass.CLERIC, SpellClass.DRUID)
        CampaignSpell.ELDRITCH_BLAST -> setOf(SpellClass.WARLOCK)
        CampaignSpell.HELLISH_REBUKE -> setOf(SpellClass.WARLOCK)
        CampaignSpell.POISON_SPRAY -> setOf(SpellClass.DRUID, SpellClass.SORCERER, SpellClass.WARLOCK, SpellClass.WIZARD)
        CampaignSpell.SACRED_FLAME -> setOf(SpellClass.CLERIC)
        CampaignSpell.FIRE_BOLT -> setOf(SpellClass.SORCERER, SpellClass.WIZARD)
        CampaignSpell.MAGIC_MISSILE -> setOf(SpellClass.SORCERER, SpellClass.WIZARD)
    }

    private fun tradition(basis: ClassBasis): SpellClass? = when (basis) {
        ClassBasis.BARD -> SpellClass.BARD
        ClassBasis.CLERIC -> SpellClass.CLERIC
        ClassBasis.DRUID -> SpellClass.DRUID
        ClassBasis.SORCERER -> SpellClass.SORCERER
        ClassBasis.WARLOCK -> SpellClass.WARLOCK
        ClassBasis.WIZARD -> SpellClass.WIZARD
        else -> null
    }
}
