package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.ByteArrayOutputStream

internal class CatalogMcpServerTest {
    private val term = """{"field":"domain","code":"domain:weapon"}"""
    private val initialize = """{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25",""" +
        """"capabilities":{},"clientInfo":{"name":"test","version":"1"}}}"""
    private val initialized = """{"jsonrpc":"2.0","method":"notifications/initialized"}"""

    @Test
    fun handshakeListsReadOnlyToolsAndCallsSharedTypedRequest() {
        val requests = mutableListOf<CatalogSearchRequest>()
        val server = CatalogMcpServer {
            requests.add(it)
            mapOf("total" to 0, "matches" to emptyList<Any>())
        }
        val lines = run(
            server,
            initialize,
            initialized,
            rpc("tools/list"),
            call("catalog_dictionary", "{}"),
            call("catalog_search", """{"filter":$term,"locale":"EN"}"""),
            rpc("ping"),
        )
        assertEquals(5, lines.size)
        assertEquals("2025-11-25", lines[0].path("result").path("protocolVersion").asText())
        val tools = lines[1].path("result").path("tools")
        assertEquals(setOf("catalog_dictionary", "catalog_search", "rules_lookup"), tools.map { it.path("name").asText() }.toSet())
        assertTrue(tools.all { it.path("annotations").path("readOnlyHint").booleanValue() })
        assertEquals(2, requests.size)
        assertTrue(requests[0].dictionary)
        assertEquals("EN", requests[1].locale)
        assertEquals(8, requests[1].limit)
        assertFalse(requests[1].includeReferences)
    }

    @Test
    fun offersSupportedProtocolWhenClientRequestsAnotherVersion() {
        val lines = run(
            CatalogMcpServer { emptyMap() },
            initialize.replace("2025-11-25", "2024-11-05"),
            initialized,
            rpc("tools/list"),
        )
        assertEquals(2, lines.size)
        assertEquals(CatalogMcpServer.PROTOCOL, lines[0].path("result").path("protocolVersion").asText())
        val tools = lines[1].required("result").required("tools")
        assertEquals(setOf("catalog_dictionary", "catalog_search", "rules_lookup"), tools.map { it.required("name").asText() }.toSet())
    }

    @Test
    fun rejectsMalformedProtocolVersionsWithoutAdvancingInitialization() {
        val invalid = listOf("null", "123", "{}", "\"\"", "\" \"")
        val lines = run(
            CatalogMcpServer { emptyMap() },
            *invalid.map { initialize.replace("\"2025-11-25\"", it) }.toTypedArray(),
            initialize,
        )
        assertTrue(lines.dropLast(1).all { it.path("error").path("code").intValue() == -32602 })
        assertTrue(lines.last().has("result"))
    }

    @Test
    fun refusesUnknownArgumentsLifecycleViolationsAndNonTypedQueries() {
        var calls = 0
        val server = CatalogMcpServer {
            calls++
            emptyMap()
        }
        val invalid = listOf(
            """{"filter":$term,"includeReferences":false}""", """{"filter":$term,"limit":9}""",
            """{"filter":$term,"limit":0}""", """{"filter":$term,"locale":"FR"}""",
            """{"filter":$term,"locale":null}""", """{"query":"sword"}""",
            """{"sql":"select *"}""", """{"filter":{"field":"domain","code":"domain:weapon","extra":true}}""",
            """{"filter":$term,"campaign":"secret"}""", """{"filter":null}""",
        )
        val lines = run(
            server, rpc("tools/list"), initialize, rpc("tools/list"), initialized,
            *invalid.map { call("catalog_search", it) }.toTypedArray(), call("catalog_dictionary", """{"path":"private"}"""),
            call("campaign_read", "{}"), rpc("unknown"),
        )
        assertEquals(0, calls)
        assertEquals(-32602, lines[0].path("error").path("code").intValue())
        assertEquals(-32602, lines[2].path("error").path("code").intValue())
        assertTrue(lines.drop(3).dropLast(1).all { it.path("error").path("code").intValue() == -32602 })
        assertEquals(-32601, lines.last().path("error").path("code").intValue())
    }

    @Test
    fun parseFailuresNeverExposeLocalErrorsAndNotificationsNeverExecuteTools() {
        val server = CatalogMcpServer { error("secret /local/path campaign-data") }
        val lines = run(
            server,
            "{",
            "[]",
            """{"jsonrpc":"2.0","id":2,"id":3,"method":"ping"}""",
            initialize,
            initialized,
            call("catalog_search", """{"filter":$term}"""),
            """{"jsonrpc":"2.0","method":"tools/call","params":{"name":"catalog_dictionary","arguments":{}}}""",
        )
        assertEquals(5, lines.size)
        assertEquals(-32700, lines[0].path("error").path("code").intValue())
        assertEquals(-32600, lines[1].path("error").path("code").intValue())
        assertEquals(-32700, lines[2].path("error").path("code").intValue())
        assertTrue(lines.last().path("result").path("isError").booleanValue())
        assertFalse(lines.toString().contains("secret"))
        assertFalse(lines.toString().contains("/local/path"))
    }

    private fun rpc(method: String) = """{"jsonrpc":"2.0","id":10,"method":"$method"}"""
    private fun call(name: String, args: String) =
        """{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"$name","arguments":$args}}"""
    private fun run(server: CatalogMcpServer, vararg input: String): List<com.fasterxml.jackson.databind.JsonNode> {
        val output = ByteArrayOutputStream()
        server.run((input.joinToString("\n") + "\n").byteInputStream(), output)
        return output.toString(Charsets.UTF_8).lineSequence().filter { it.isNotEmpty() }.map { trialJson.readTree(it) }.toList()
    }
}
