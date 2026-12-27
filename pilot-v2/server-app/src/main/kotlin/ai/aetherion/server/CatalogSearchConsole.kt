package ai.aetherion.server

import ai.aetherion.catalog.CatalogFilter
import ai.aetherion.catalog.CatalogSearch
import ai.aetherion.catalog.SqliteCatalogAdapter
import com.fasterxml.jackson.core.JsonFactory
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.core.StreamReadConstraints
import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.json.JsonMapper
import java.io.InputStream
import java.math.BigDecimal
import java.nio.file.Path

/** Internal catalog evidence only: no campaign projection, grants or execution. */
internal fun catalogSearchConsole(args: Array<String>) {
    require(args.size == 2) { "--catalog-search catalog-file; provide one JSON request on stdin" }
    val request = CatalogSearchJson.parse(System.`in`)
    val path = Path.of(args[1])
    SqliteCatalogAdapter(path, expectedCatalogHash()).use { catalog ->
        val search = catalog.discovery(path.resolveSibling("stage2-graph.sqlite"))
        val result = catalogSearchResult(catalog, search, request)
        println(trialJson.writeValueAsString(result))
    }
}

internal fun catalogSearchResult(catalog: SqliteCatalogAdapter, search: CatalogSearch, request: CatalogSearchRequest): Map<String, Any> =
    if (request.dictionary) {
        mapOf("dictionary" to search.dictionary.toSortedMap().mapValues { it.value.sorted() }, "languages" to search.languages)
    } else {
        require(request.locale in search.languages) { "Unknown catalog language" }
        val ids = search.find(requireNotNull(request.filter), request.includeReferences).sortedBy { it.raw }
        val matches = ids.take(request.limit).map { id ->
            val record = requireNotNull(catalog.findRecord(id)) { "Missing catalog search result: ${id.raw}" }
            val text = search.text(id, request.locale)
            mapOf("id" to id.raw, "admission" to record.admission.name, "name" to text.name, "description" to text.description)
        }
        mapOf("total" to ids.size, "matches" to matches)
    }

internal data class CatalogSearchRequest(
    val dictionary: Boolean,
    val filter: CatalogFilter?,
    val locale: String = "RU",
    val includeReferences: Boolean = false,
    val limit: Int = 20,
)

internal object CatalogSearchJson {
    private const val MAX_BYTES = 16384
    private val mapper = JsonMapper.builder(
        JsonFactory.builder()
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .streamReadConstraints(StreamReadConstraints.builder().maxNestingDepth(18).build())
            .build(),
    ).enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
        .enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).build()

    fun parse(input: InputStream): CatalogSearchRequest {
        val bytes = input.readNBytes(MAX_BYTES + 1)
        require(bytes.size <= MAX_BYTES) { "Catalog search request exceeds $MAX_BYTES bytes" }
        return request(document(bytes))
    }

    internal fun document(bytes: ByteArray): JsonNode {
        val root = try {
            mapper.readTree(bytes)
        } catch (failure: JsonProcessingException) {
            throw IllegalArgumentException("Invalid catalog search JSON: ${failure.originalMessage}", failure)
        }
        require(root != null && !root.isMissingNode) { "Catalog search requires one JSON document" }
        return root
    }

    internal fun request(root: JsonNode): CatalogSearchRequest {
        require(root.isObject && !root.isEmpty) { "Catalog search request must be a nonempty object" }
        val keys = root.fieldNames().asSequence().toSet()
        if (root.has("dictionary")) return dictionary(root, keys)
        require(keys.all { it in setOf("filter", "locale", "includeReferences", "limit") } && root.has("filter")) {
            "Search requires filter and only optional locale, includeReferences, limit"
        }
        return CatalogSearchRequest(false, CatalogFilterJson().parse(root.get("filter")), locale(root), references(root), limit(root))
    }

    private fun dictionary(root: JsonNode, keys: Set<String>): CatalogSearchRequest {
        require(keys == setOf("dictionary") && root.get("dictionary").isBoolean && root.get("dictionary").booleanValue()) {
            "Dictionary request must be exactly {\"dictionary\":true}"
        }
        return CatalogSearchRequest(true, null)
    }

    private fun locale(root: JsonNode): String = root.get("locale")?.let {
        require(it.isTextual && it.textValue().matches(Regex("[A-Z]{2,8}"))) { "Expected a language code" }
        it.textValue()
    } ?: "RU"

    private fun references(root: JsonNode): Boolean = root.get("includeReferences")?.let {
        require(it.isBoolean) { "includeReferences must be boolean" }
        it.booleanValue()
    } ?: false

    private fun limit(root: JsonNode): Int = root.get("limit")?.let {
        require(it.isIntegralNumber && it.canConvertToInt() && it.intValue() in 1..100) { "limit must be an integer in 1..100" }
        it.intValue()
    } ?: 20
}

/** Counts semantic filter nodes; JSON objects/arrays have a separate parser nesting bound. */
private class CatalogFilterJson {
    private var nodes = 0

    fun parse(node: JsonNode, depth: Int = 1): CatalogFilter {
        require(depth <= 8 && ++nodes <= 64) { "Filter exceeds 8 levels or 64 nodes" }
        require(node.isObject && !node.isEmpty) { "Filter node must be a nonempty object" }
        val keys = node.fieldNames().asSequence().toSet()
        return when {
            keys == setOf("all") -> CatalogFilter.All(children(node.get("all"), depth))
            keys == setOf("any") -> CatalogFilter.AnyOf(children(node.get("any"), depth))
            keys == setOf("not") -> CatalogFilter.Not(parse(node.get("not"), depth + 1))
            keys == setOf("field", "code") -> CatalogFilter.Term(text(node, "field"), text(node, "code"))
            else -> range(node, keys)
        }
    }

    private fun children(node: JsonNode, depth: Int): List<CatalogFilter> {
        require(node.isArray && !node.isEmpty) { "all/any requires a nonempty array" }
        return node.map { parse(it, depth + 1) }
    }

    private fun range(node: JsonNode, keys: Set<String>): CatalogFilter.Range {
        require("field" in keys && keys.any { it == "min" || it == "max" } && keys.all { it in setOf("field", "min", "max") }) {
            "Filter must be all, any, not, field/code or field with min and/or max"
        }
        val min = bound(node, "min")
        val max = bound(node, "max")
        require(min == null || max == null || min <= max) { "Range min must not exceed max" }
        return CatalogFilter.Range(text(node, "field"), min, max)
    }

    private fun bound(node: JsonNode, key: String): BigDecimal? = node.get(key)?.let {
        require(it.isNumber) { "$key must be a JSON number" }
        it.decimalValue()
    }

    private fun text(node: JsonNode, key: String): String {
        val value = node.get(key)
        require(value != null && value.isTextual && value.textValue().isNotBlank()) { "$key must be a nonblank string" }
        return value.textValue()
    }
}
