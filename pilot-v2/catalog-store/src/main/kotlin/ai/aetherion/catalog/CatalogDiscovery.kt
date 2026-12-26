package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.RuleGraph
import ai.aetherion.domain.WeaponFacts
import java.math.BigDecimal
import java.sql.Connection

/** Unknown survives negation. Partial lists, including recorded materials, prove presence only. */
internal class DiscoveryFacts(val admission: CatalogAdmission) {
    val terms = mutableMapOf<String, MutableSet<String>>()
    val numbers = mutableMapOf<String, BigDecimal>()

    fun add(vocabulary: DiscoveryVocabulary, field: String, code: String) {
        terms.getOrPut(field) { mutableSetOf() }.addAll(vocabulary.ancestors(field, code))
    }

    fun matches(term: CatalogFilter.Term, complete: Boolean): Boolean? {
        val values = terms[term.field] ?: return null
        if (term.code in values) return true
        if (term.field == CatalogKeys.magic.field && values.single() in unresolvedMagic) return null
        return if (complete) false else null
    }

    private companion object {
        val unresolvedMagic = listOf(MagicNature.UNKNOWN, MagicNature.NOT_APPLICABLE).map { CatalogKeys.magic(it).code }
    }
}

internal class CatalogDiscovery(
    connection: Connection,
    graph: RuleGraph,
    weapons: Map<BlueprintId, WeaponFacts>,
    private val translations: CatalogTranslations,
) : CatalogSearch {
    private val vocabulary = DiscoveryVocabulary(connection)
    private val rows = discoveryRows(connection, vocabulary, graph, weapons)
    override val dictionary get() = vocabulary.fields
    override val languages get() = translations.languages

    override fun text(id: BlueprintId, locale: String): CatalogText {
        require(locale.uppercase() in languages)
        require(id in rows)
        return translations.read(id, locale.uppercase())
    }

    override fun find(filter: CatalogFilter, includeReferences: Boolean): List<BlueprintId> {
        val matches = DiscoveryPredicate(dictionary, vocabulary::isComplete).compile(filter)
        return rows.filterValues {
            val visible = it.admission == CatalogAdmission.ACCEPTED || includeReferences && it.admission == CatalogAdmission.REFERENCE
            visible && matches(it) == true
        }.keys.toList()
    }
}

internal class DiscoveryPredicate(private val dictionary: Map<String, Set<String>>, private val complete: (String) -> Boolean) {
    fun compile(filter: CatalogFilter) = compile(filter, 1, QueryBudget())

    /** Validate and freeze every branch before matching, even for an OR whose first branch always matches. */
    private fun compile(filter: CatalogFilter, depth: Int, budget: QueryBudget): (DiscoveryFacts) -> Boolean? {
        require(depth <= 8 && ++budget.count <= 64)
        fun children(nodes: List<CatalogFilter>): List<(DiscoveryFacts) -> Boolean?> {
            require(nodes.isNotEmpty())
            return nodes.map { compile(it, depth + 1, budget) }
        }
        return when (filter) {
            is CatalogFilter.Term -> term(filter)
            is CatalogFilter.Range -> range(filter)
            is CatalogFilter.Not -> {
                val test = compile(filter.child, depth + 1, budget)
                return { test(it)?.not() }
            }
            is CatalogFilter.All -> combine(children(filter.children), false)
            is CatalogFilter.AnyOf -> combine(children(filter.children), true)
        }
    }

    private fun term(term: CatalogFilter.Term): (DiscoveryFacts) -> Boolean? {
        require(dictionary[term.field]?.contains(term.code) == true) { "Unknown field or dictionary code" }
        val known = complete(term.field)
        return { it.matches(term, known) }
    }

    private fun range(range: CatalogFilter.Range): (DiscoveryFacts) -> Boolean? {
        require(dictionary[range.field]?.isEmpty() == true) { "Not a numeric catalog measure" }
        return { row ->
            row.numbers[range.field]?.let { n -> (range.min?.let { n >= it } ?: true) && (range.max?.let { n <= it } ?: true) }
        }
    }

    private fun combine(tests: List<(DiscoveryFacts) -> Boolean?>, decisive: Boolean): (DiscoveryFacts) -> Boolean? = { row ->
        val results = tests.map { it(row) }
        when {
            decisive in results -> decisive
            null in results -> null
            else -> !decisive
        }
    }

    private class QueryBudget(var count: Int = 0)
}
