package ai.aetherion.catalog

import java.sql.Connection
import java.sql.ResultSet
import java.util.Collections

internal val catalogFlags = CatalogFlag.entries.map { it.field }

internal inline fun Connection.eachRow(sql: String, consume: (ResultSet) -> Unit) {
    createStatement().use { statement ->
        statement.executeQuery(sql).use { rows -> rows.consumeRows(consume) }
    }
}

private inline fun ResultSet.consumeRows(consume: (ResultSet) -> Unit) {
    while (next()) consume(this)
}

/** The same pinned database provides the legal values and the facts being queried. */
internal class DiscoveryVocabulary(connection: Connection) {
    private val parents = mutableMapOf<String, String>()
    private val single = mutableSetOf<String>()
    val fields: Map<String, Set<String>>

    init {
        val concepts = mutableMapOf<String, MutableSet<String>>()
        connection.eachRow("SELECT axis, multiple FROM vocab_axes") {
            val axis = it.getString(1)
            concepts[axis] = mutableSetOf()
            if (it.getInt(2) == 0) single += axis
        }
        connection.eachRow("SELECT axis, concept_id, parent FROM concepts") {
            val code = it.getString(2)
            concepts.getValue(it.getString(1)).add(code)
            it.getString(3)?.let { parent -> parents[code] = parent }
        }
        val categories = mutableSetOf<String>()
        connection.eachRow("SELECT DISTINCT domain, category FROM catalog_entities") {
            categories += it.getString(1) + ":" + it.getString(2)
        }
        fields = vocabulary(concepts, categories)
        single += fields.keys - concepts.keys
        concepts.keys.forEach { axis -> fields.getValue(axis).forEach { ancestors(axis, it) } }
    }

    private fun vocabulary(concepts: Map<String, Set<String>>, categories: Set<String>): Map<String, Set<String>> {
        val result = concepts.toMutableMap()
        CatalogKeys.axes.forEach { binding ->
            val source = result.getOrPut(binding.field) { binding.terms }
            require(source.containsAll(binding.terms)) { "Missing enum binding for ${binding.field}" }
        }
        // The vocabulary also describes market offers, which are not catalog entities.
        result[CatalogKeys.domain.field] = CatalogKeys.domain.terms
        result["category"] = categories
        catalogFlags.forEach { result[it] = setOf("true", "false") }
        require(result.values.none { it.isEmpty() })
        CatalogMeasure.entries.forEach { require(result.put(it.field, emptySet()) == null) }
        return Collections.unmodifiableMap(result.toSortedMap().mapValues { Collections.unmodifiableSet(it.value.toSortedSet()) })
    }

    fun isComplete(field: String) = field in single

    fun ancestors(field: String, code: String): Set<String> {
        val terms = fields.getValue(field)
        val chain = mutableSetOf<String>()
        var current: String? = code
        while (current != null) {
            require(current in terms && chain.add(current)) { "Invalid concept or parent under $field" }
            current = parents[current]
        }
        return chain
    }
}
