package ai.aetherion.server

import com.fasterxml.jackson.core.JsonParser
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.net.URI

/** Validate public index evidence without exposing provider text or following its links. */
internal object KnowledgeApiIndex {
    private val slug = Regex("[a-z0-9][a-z0-9_-]{0,159}")
    private val edition = Regex("System Reference Document 5\\.2(?:\\.[0-9]+)?")
    private val mapper = ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)

    fun validSlug(value: String): Boolean = slug.matches(value)

    fun keys(response: KnowledgeApiResponse, uri: URI, opened: Boolean, endpoint: String): Set<String> {
        validateResponse(response, uri)
        val rows = rows(parse(response.body), opened)
        val keys = LinkedHashSet<String>()
        rows.forEach { row ->
            check(row.isObject) { "KNOWLEDGE_ROW" }
            val raw = string(row, if (opened) "key" else "index")
            val key = if (opened) openKey(row, raw) else dndKey(row, raw, endpoint)
            check(validSlug(key) && keys.add(key)) { "KNOWLEDGE_KEY" }
        }
        return keys
    }

    private fun validateResponse(response: KnowledgeApiResponse, uri: URI) {
        check(response.uri == uri && response.status == 200) { "KNOWLEDGE_HTTP" }
        check(response.contentType.substringBefore(';').trim().equals("application/json", true)) { "KNOWLEDGE_CONTENT_TYPE" }
        check(response.contentEncoding == null || response.contentEncoding.equals("identity", true)) { "KNOWLEDGE_ENCODING" }
        check(response.body.size <= KnowledgeApiHttp.MAX_BYTES) { "KNOWLEDGE_BYTES" }
    }

    private fun parse(body: ByteArray): JsonNode {
        val root = try {
            mapper.readTree(body)
        } catch (_: JsonProcessingException) {
            throw IllegalStateException("KNOWLEDGE_JSON")
        }
        check(root != null && root.isObject) { "KNOWLEDGE_OBJECT" }
        return root
    }

    private fun rows(root: JsonNode, opened: Boolean): JsonNode {
        val count = root.get("count")
        val rows = root.get("results")
        check(count != null && count.isIntegralNumber && count.canConvertToInt() && count.intValue() in 0..2000) { "KNOWLEDGE_COUNT" }
        check(rows != null && rows.isArray && rows.size() == count.intValue()) { "KNOWLEDGE_INCOMPLETE_INDEX" }
        check(rows.size() <= if (opened) 1000 else 2000) { "KNOWLEDGE_ROWS" }
        return rows
    }

    private fun openKey(row: JsonNode, raw: String): String {
        val document = row.get("document")
        check(document != null && document.isObject) { "KNOWLEDGE_DOCUMENT" }
        check(string(document, "key") == "srd-2024") { "KNOWLEDGE_DOCUMENT" }
        val game = document.get("gamesystem")
        check(game != null && game.isObject && string(game, "key") == "5e-2024") { "KNOWLEDGE_GAME_SYSTEM" }
        check(edition.matches(string(document, "name"))) { "KNOWLEDGE_EDITION" }
        check(raw.startsWith("srd-2024_")) { "KNOWLEDGE_KEY_DOCUMENT" }
        return raw.removePrefix("srd-2024_")
    }

    private fun dndKey(row: JsonNode, raw: String, endpoint: String): String {
        check(string(row, "url") == "/api/2024/$endpoint/$raw") { "KNOWLEDGE_RESOURCE" }
        return raw
    }

    private fun string(row: JsonNode, key: String): String {
        val value = row.get(key)
        check(value != null && value.isTextual) { "KNOWLEDGE_FIELD" }
        return value.textValue()
    }
}
