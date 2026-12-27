package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import com.fasterxml.jackson.databind.JsonNode
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.nio.file.Path

/** Explicit operator process only. No campaign or network entry point. */
internal fun catalogMcpConsole(args: Array<String>) {
    try {
        require(args.size == 2 && RoleKnowledgeConfig.load().operatorMcp)
        val path = Path.of(args[1])
        SqliteCatalogAdapter(path, expectedCatalogHash()).use { catalog ->
            val search = catalog.discovery(path.resolveSibling("stage2-graph.sqlite"))
            CatalogMcpServer { request -> catalogSearchResult(catalog, search, request) }.run(System.`in`, System.out)
        }
    } catch (_: Exception) {
        System.err.println("Catalog MCP unavailable")
    }
}

/** Newline framed JSON-RPC with bounded reads, closed arguments and a strict lifecycle. */
internal class CatalogMcpServer(private val execute: (CatalogSearchRequest) -> Map<String, Any>) {
    private var initialized = false
    private var ready = false

    fun run(input: InputStream, output: OutputStream) {
        while (true) {
            val bytes = try {
                line(input)
            } catch (_: IllegalArgumentException) {
                write(output, error(null, -32700, "Invalid JSON"))
                return // Do not try to drain an attacker-controlled endless frame.
            } ?: return
            val response = try {
                handle(CatalogSearchJson.document(bytes))
            } catch (_: Exception) {
                error(null, -32700, "Invalid JSON")
            }
            if (response != null) write(output, response)
        }
    }

    internal fun handle(root: JsonNode): Map<String, Any?>? {
        val id = root.get("id")
        if (!validRequest(root, id)) return error(null, -32600, "Invalid request")
        val method = root.path("method").textValue()
        if (id == null) {
            notification(method, root.get("params"))
            return null
        }
        return response(id, method, root.get("params"))
    }

    private fun notification(method: String, params: JsonNode?) {
        if (method == "notifications/initialized" && initialized && emptyParams(params)) ready = true
    }

    private fun response(id: JsonNode, method: String, params: JsonNode?): Map<String, Any?> {
        return try {
            val result: Any = when (method) {
                "initialize" -> initialize(params)
                "ping" -> {
                    require(emptyParams(params))
                    emptyMap<String, Any>()
                }
                "tools/list" -> {
                    require(ready && emptyParams(params))
                    mapOf("tools" to CatalogMcpTools.definitions)
                }
                "tools/call" -> {
                    require(ready)
                    call(params)
                }
                else -> return error(id, -32601, "Method not found")
            }
            mapOf("jsonrpc" to "2.0", "id" to id, "result" to result)
        } catch (_: IllegalArgumentException) {
            error(id, -32602, "Invalid parameters")
        } catch (_: Exception) {
            error(id, -32603, "Catalog unavailable")
        }
    }

    private fun initialize(params: JsonNode?): Map<String, Any> {
        require(!initialized && params != null && params.isObject)
        require(params.path("protocolVersion").isTextual)
        require(params.path("protocolVersion").textValue().isNotBlank())
        require(params.path("capabilities").isObject && params.path("clientInfo").isObject)
        require(params.path("clientInfo").path("name").isTextual && params.path("clientInfo").path("version").isTextual)
        initialized = true
        return mapOf(
            "protocolVersion" to PROTOCOL,
            "capabilities" to mapOf("tools" to mapOf("listChanged" to false)),
            "serverInfo" to mapOf("name" to "aetherion-catalog", "version" to "1.0.0"),
        )
    }

    private fun call(params: JsonNode?): Map<String, Any> {
        require(params != null && params.isObject)
        require(params.fieldNames().asSequence().all { it in setOf("name", "arguments", "_meta") })
        require(params.path("name").isTextual)
        val arguments = params.get("arguments") ?: trialJson.createObjectNode()
        require(arguments.isObject)
        val request = when (params.path("name").textValue()) {
            "rules_lookup" -> return toolResult(trialJson.writeValueAsString(CatalogMcpTools.ruleCards(arguments)), false)
            "catalog_dictionary" -> {
                require(arguments.isEmpty)
                CatalogSearchRequest(true, null)
            }
            "catalog_search" -> searchRequest(arguments)
            else -> throw IllegalArgumentException()
        }
        val result = runCatching { execute(request) }.getOrElse { return toolResult("Catalog query failed", true) }
        return toolResult(trialJson.writeValueAsString(result), false)
    }

    private fun searchRequest(arguments: JsonNode): CatalogSearchRequest {
        require(arguments.fieldNames().asSequence().all { it in setOf("filter", "locale", "limit") })
        val parsed = CatalogSearchJson.request(arguments)
        require(!parsed.dictionary && !parsed.includeReferences && parsed.locale in setOf("RU", "EN"))
        val limit = if (arguments.has("limit")) parsed.limit else 8
        require(limit in 1..8)
        return parsed.copy(limit = limit)
    }

    companion object {
        const val PROTOCOL = "2025-11-25"
        const val MAX_LINE_BYTES = 32768
        internal fun line(input: InputStream): ByteArray? {
            val bytes = ByteArrayOutputStream()
            var next = input.read()
            while (next != -1 && next != '\n'.code) {
                require(bytes.size() < MAX_LINE_BYTES)
                bytes.write(next)
                next = input.read()
            }
            return if (next == -1 && bytes.size() == 0) null else bytes.toByteArray()
        }
    }
}

private fun validRequest(root: JsonNode, id: JsonNode?): Boolean = root.isObject &&
    root.path("jsonrpc").asText() == "2.0" &&
    root.path("method").isTextual &&
    validId(id) &&
    root.fieldNames().asSequence().all { it in setOf("jsonrpc", "id", "method", "params") }

private fun validId(id: JsonNode?) = id == null || id.isTextual || id.isIntegralNumber

private fun toolResult(text: String, failed: Boolean): Map<String, Any> =
    mapOf("content" to listOf(mapOf("type" to "text", "text" to text)), "isError" to failed)

private fun emptyParams(params: JsonNode?) = params == null || (params.isObject && params.isEmpty)
private fun write(output: OutputStream, response: Map<String, Any?>) {
    output.write(trialJson.writeValueAsBytes(response))
    output.write('\n'.code)
    output.flush()
}

private fun error(id: JsonNode?, code: Int, message: String): Map<String, Any?> =
    mapOf("jsonrpc" to "2.0", "id" to id, "error" to mapOf("code" to code, "message" to message))
