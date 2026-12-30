package ai.aetherion.ai

import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.io.IOException
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicInteger

/** A provider outage is transport failure, never a malformed model proposal or a second campaign command. */
class LocalModelFailureTest {
    @Test
    fun finalProvider5xxIsIoFailureAndDoesNotPretendToBeAResponse() {
        val requests = AtomicInteger()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { exchange ->
            requests.incrementAndGet()
            exchange.requestBody.readBytes()
            exchange.sendResponseHeaders(503, -1)
            exchange.close()
        }
        server.start()
        try {
            val adapter = LocalStoryAdapter(server.address.port, "stub", null, recoveryMs = 0, measure = {})
            assertThrows(IOException::class.java) { adapter.propose(StoryRole.ARCHITECT, "{}") }
            assertEquals(1, requests.get())
        } finally {
            server.stop(0)
        }
    }
}
