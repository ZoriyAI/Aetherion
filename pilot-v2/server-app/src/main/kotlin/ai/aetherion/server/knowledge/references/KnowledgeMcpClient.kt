package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import com.fasterxml.jackson.databind.JsonNode
import java.io.ByteArrayOutputStream
import java.nio.file.Path

/** An isolated local MCP session per lookup; the server owns argument and catalog validation. */
internal class KnowledgeMcpClient(private val catalog: SqliteCatalogAdapter, private val catalogPath: Path) {
    fun lookup(tool: String, arguments: JsonNode): JsonNode {
        require(tool in setOf("catalog_search", "rules_lookup")) { "Unsupported knowledge tool" }
        require(arguments.isObject) { "Knowledge arguments must be an object" }
        val server = CatalogMcpServer { request ->
            catalogSearchResult(catalog, catalog.discovery(catalogPath.resolveSibling("stage2-graph.sqlite")), request)
        }
        initialize(server)
        verifyReadOnlyTool(server, tool)
        val result = exchange(server, 3, "tools/call", mapOf("name" to tool, "arguments" to arguments))
        require(result.path("isError").isBoolean && !result.path("isError").booleanValue()) { "Knowledge query failed" }
        val content = result.path("content")
        require(
            content.isArray &&
                content.size() == 1 &&
                content[0].path("type").asText() == "text" &&
                content[0].path("text").isTextual,
        ) { "Invalid MCP tool result" }
        return CatalogSearchJson.document(content[0].path("text").textValue().toByteArray(Charsets.UTF_8))
    }

    private fun initialize(server: CatalogMcpServer) {
        val initialized = exchange(
            server,
            1,
            "initialize",
            mapOf(
                "protocolVersion" to CatalogMcpServer.PROTOCOL,
                "capabilities" to emptyMap<String, Any>(),
                "clientInfo" to mapOf("name" to "aetherion-knowledge", "version" to "1.0.0"),
            ),
        )
        require(initialized.path("protocolVersion").asText() == CatalogMcpServer.PROTOCOL) { "Unsupported MCP protocol" }
        require(initialized.path("capabilities").path("tools").isObject) { "MCP tools unavailable" }
        val notification = frame(mapOf("jsonrpc" to "2.0", "method" to "notifications/initialized"))
        val notificationOutput = ByteArrayOutputStream()
        server.run(notification.inputStream(), notificationOutput)
        require(notificationOutput.size() == 0) { "Unexpected MCP notification response" }
    }

    private fun verifyReadOnlyTool(server: CatalogMcpServer, tool: String) {
        val definitions = exchange(server, 2, "tools/list", emptyMap<String, Any>()).path("tools")
        require(definitions.isArray) { "Invalid MCP tool list" }
        val selected = definitions.filter { it.path("name").asText() == tool }
        require(
            selected.size == 1 &&
                selected.single().path("annotations").path("readOnlyHint").isBoolean &&
                selected.single().path("annotations").path("readOnlyHint").booleanValue(),
        ) { "MCP tool is not read-only" }
    }

    private fun exchange(server: CatalogMcpServer, id: Int, method: String, params: Map<String, Any>): JsonNode {
        val output = ByteArrayOutputStream()
        server.run(frame(mapOf("jsonrpc" to "2.0", "id" to id, "method" to method, "params" to params)).inputStream(), output)
        val lines = output.toString(Charsets.UTF_8).lineSequence().filter { it.isNotEmpty() }.toList()
        require(lines.size == 1) { "Invalid MCP response count" }
        val response = CatalogSearchJson.document(lines.single().toByteArray(Charsets.UTF_8))
        require(
            response.isObject &&
                response.path("jsonrpc").asText() == "2.0" &&
                response.path("id").isIntegralNumber &&
                response.path("id").canConvertToInt() &&
                response.path("id").intValue() == id,
        ) { "MCP response identity mismatch" }
        require(!response.has("error") && response.path("result").isObject) { "MCP request rejected" }
        return response.required("result")
    }

    private fun frame(request: Map<String, Any>): ByteArray {
        val bytes = trialJson.writeValueAsBytes(request)
        require(bytes.size <= CatalogMcpServer.MAX_LINE_BYTES) { "Knowledge request too large" }
        return bytes + byteArrayOf('\n'.code.toByte())
    }
}
