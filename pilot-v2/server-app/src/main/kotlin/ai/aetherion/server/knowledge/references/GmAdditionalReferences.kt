package ai.aetherion.server

import ai.aetherion.catalog.CatalogText
import ai.aetherion.domain.CatalogDomain

/** A complete, already admitted source text on the question's language; never a campaign instance. */
internal data class GmAdditionalReference(val id: String, val domain: CatalogDomain, val text: CatalogText) {
    val cost: Int get() = text.name.length + text.description.length
}

/**
 * Packs only surplus named evidence supplied by [GmReferences]; it cannot change the pinned cards.
 * Complete texts compete for [TEXT_LIMIT]. [PortfolioPlanner] owns numeric optimization and safe
 * failure; this caller owns localization, eligible identities and original mention ordering.
 */
internal class GmAdditionalReferences(private val planner: PortfolioPlanner) {
    /** A skipped long entry cannot conceal later complete evidence; pending topics remain explicit. */
    fun select(candidates: List<GmAdditionalReference>): List<GmAdditionalReference> {
        val unique = candidates.distinctBy { it.id }
        val fallback = ordinary(unique)
        if (!planner.enabled || fallback.size == unique.size || fallback.size >= PortfolioProblem.MAX_LIMIT) return fallback
        val selected = planner.select(
            PlanningScope.GM_CONTEXT,
            unique,
            limit = minOf(unique.size, PortfolioProblem.MAX_LIMIT),
            familyLimit = PortfolioProblem.MAX_LIMIT,
            family = { it.domain.name },
            topic = { it.id },
            identity = { it.id },
            fallback = fallback,
            budget = TEXT_LIMIT,
            cost = { it.cost },
        ).map { it.id }.toSet()
        return unique.filter { it.id in selected }
    }

    /** Baseline is a single ordered admission pass, not a second optimizer or truncated quotation. */
    private fun ordinary(candidates: List<GmAdditionalReference>): List<GmAdditionalReference> {
        var remaining = TEXT_LIMIT
        return candidates.filter {
            if (it.cost > remaining) {
                false
            } else {
                remaining -= it.cost
                true
            }
        }
    }

    companion object {
        const val TEXT_LIMIT = 2400
    }
}
