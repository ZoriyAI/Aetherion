package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.SpellFacts
import java.lang.System.Logger.Level
import java.util.concurrent.atomic.AtomicBoolean

/**
 * One header-to-recipe admission for targeted options, touch preparation and direct healing execution.
 * The immutable database recipe owns expected values. Missing, mixed or changed catalog facts grant no option.
 * Only the casting-time parser's documented invalid-input exception is converted to a rejected header;
 * repository failures remain explicit and retryable, with their original type and cause preserved.
 */
internal class CampaignSpellAdmission(
    private val catalog: CatalogRepository,
    private val report: (Level, String) -> Unit = { level, reason ->
        System.getLogger(CampaignSpellAdmission::class.java.name).log(
            level,
            "component=spell_admission stage=header reason=$reason",
        )
    },
) {
    private val announced = AtomicBoolean(false)

    /** Reads afresh without paying or rolling; only the first accepted read emits INFO for this policy instance. */
    fun read(spell: CampaignSpell): SpellFacts? {
        val key = BlueprintId(spell.id)
        val row = try {
            catalog.findRecord(key)
        } catch (failure: Exception) {
            report(Level.ERROR, "CATALOG_READ_FAILED_OUTCOME_RETRYABLE")
            throw failure
        }
        val facts = row?.takeIf { matchesIdentity(it, key) }?.facts?.spell?.takeIf { matchesHeader(it, spell) }
        if (facts == null) {
            report(Level.WARNING, "HEADER_REJECTED_OUTCOME_DENIED")
        } else if (announced.compareAndSet(false, true)) {
            report(Level.INFO, "HEADER_REVIEWED_OUTCOME_ALLOWED")
        }
        return facts
    }

    private fun matchesIdentity(row: CatalogRecord, key: BlueprintId): Boolean = row.id == key &&
        row.domain == CatalogDomain.SPELL &&
        row.admission == CatalogAdmission.ACCEPTED &&
        row.facts.equipment == null &&
        row.facts.monster == null

    private fun matchesHeader(facts: SpellFacts, spell: CampaignSpell): Boolean {
        if (facts.ritual || facts.concentration || facts.durationText != "instantaneous") return false
        return facts.classes == spell.classes &&
            facts.school == spell.school &&
            facts.range == spell.range &&
            facts.circle == spell.cost.circle &&
            facts.components == spell.cost.components &&
            matchesTiming(facts, spell)
    }

    private fun matchesTiming(facts: SpellFacts, spell: CampaignSpell): Boolean = try {
        facts.parsedCastingTime()?.timing == spell.cost.timing
    } catch (_: IllegalArgumentException) {
        false
    }
}
