package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.ByteArrayOutputStream
import java.io.InputStream

internal class CatalogMcpFrameTest {
    @Test
    fun stopsOversizedEndlessInputWithoutDrainingAndAcceptsExactBoundary() {
        var read = 0
        val endless = object : InputStream() {
            override fun read(): Int {
                read++
                return 'x'.code
            }
        }
        val output = ByteArrayOutputStream()
        CatalogMcpServer { emptyMap() }.run(endless, output)
        assertEquals(CatalogMcpServer.MAX_LINE_BYTES + 1, read)
        assertEquals(-32700, trialJson.readTree(output.toByteArray()).path("error").path("code").intValue())
        val exact = """{"jsonrpc":"2.0","id":10,"method":"ping"}""".padEnd(CatalogMcpServer.MAX_LINE_BYTES, ' ')
        val response = ByteArrayOutputStream()
        CatalogMcpServer { emptyMap() }.run(exact.byteInputStream(), response)
        assertTrue(trialJson.readTree(response.toByteArray()).has("result"))
    }

    @Test
    fun frameReaderPreservesUnterminatedBytesAndDistinguishesEmptyLineFromEndOfInput() {
        assertEquals(null, CatalogMcpServer.line(byteArrayOf().inputStream()))
        assertTrue(CatalogMcpServer.line("\n".byteInputStream())!!.isEmpty())
        assertEquals("ping", CatalogMcpServer.line("ping".byteInputStream())!!.toString(Charsets.UTF_8))
        assertEquals("ping\r", CatalogMcpServer.line("ping\r\n".byteInputStream())!!.toString(Charsets.UTF_8))
    }
}
