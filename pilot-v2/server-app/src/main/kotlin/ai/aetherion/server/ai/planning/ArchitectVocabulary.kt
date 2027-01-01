package ai.aetherion.server

import ai.aetherion.rules.Skill

/** One alias's known class relationship; its strings stay inside Kotlin's [PortfolioPlanner] encoding boundary. */
private data class ArchitectAlias(val key: String, val basis: ClassBasis, val topic: String)

/**
 * Composes the existing optimizer with class-skill and catalog spell relationships for [Company.architectGroup].
 * Only aliases already present in this world's dictionary compete. These relationships describe context relevance,
 * never actual proficiency, preparation or permission to cast. Selected classes are pinned by the caller.
 * Disabled planning preserves the legacy window; an enabled failed plan preserves the relevant-first window.
 */
internal class ArchitectVocabulary(private val planner: PortfolioPlanner) {
    /** Up to four aliases in each existing family, without consulting names, portraits, lore or player text. */
    fun select(group: Company): Set<String> {
        val names = group.worldTerms?.names ?: return emptySet()
        val skills = Skill.entries.filter { it.name in names }
        val spellKeys = names.keys.filter { it.startsWith("spell:") }
        if (!planner.enabled) return (spellKeys.take(LIMIT) + skills.take(LIMIT).map { it.name }).toSet()
        val bases = group.heroes.map { it.basis }.distinct()
        val skillRows = skills.flatMap { skill ->
            bases.filter { skill in CharacterSheetClassRules.forClass(it).skills }
                .map { ArchitectAlias(skill.name, it, skill.usual.name) }
        }
        val spells = (CampaignSpell.entries + CampaignSpell.touchHealing).associateBy { it.id }
        val spellRows = spellKeys.flatMap { key ->
            val spell = spells.getValue(key)
            bases.filter { basis -> basis.spellList?.let { it in spell.classes } == true }
                .map { ArchitectAlias(key, it, spell.school.name) }
        }
        return (selected(spellRows) + selected(skillRows)).toSet()
    }

    /** Shared identities may have multiple class rows, but at most one row can survive the common port validation. */
    private fun selected(rows: List<ArchitectAlias>): List<String> = planner.select(
        PlanningScope.ARCHITECT_VOCABULARY,
        rows,
        limit = LIMIT,
        familyLimit = LIMIT,
        family = { it.basis.name },
        topic = { it.topic },
        identity = { it.key },
        fallback = rows.distinctBy { it.key }.take(LIMIT),
    ).map { it.key }

    private companion object {
        const val LIMIT = 4
    }
}
