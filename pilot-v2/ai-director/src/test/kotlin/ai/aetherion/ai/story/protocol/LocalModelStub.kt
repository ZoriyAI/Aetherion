package ai.aetherion.ai

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList

/** An isolated loopback provider fixture; retained request evidence never reaches production diagnostics. */
internal class LocalModelStub(requestedPort: Int = 0) : AutoCloseable {
    data class Request(val method: String, val path: String, val authorization: String?, val body: ByteArray)
    val requests = CopyOnWriteArrayList<Request>()
    var respond: (HttpExchange) -> Unit = { reply(it, 200, if (it.requestMethod == "GET") MODELS else COMPLETION) }
    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", requestedPort), 0)
    val port: Int get() = server.address.port

    init {
        server.createContext("/") { exchange ->
            requests +=
                Request(
                    exchange.requestMethod,
                    exchange.requestURI.path,
                    exchange.requestHeaders.getFirst("Authorization"),
                    exchange.requestBody.readBytes(),
                )
            respond(exchange)
        }
        server.start()
    }

    fun reply(exchange: HttpExchange, status: Int, body: String) {
        val bytes = body.toByteArray()
        exchange.sendResponseHeaders(status, bytes.size.toLong())
        exchange.responseBody.use { it.write(bytes) }
        exchange.close()
    }

    override fun close() = server.stop(0)

    companion object {
        const val MODELS = """{"data":[{"id":"stub"}]}"""
        val COMPLETION = """{"choices":[{"finish_reason":"stop","message":{"content":"private-reply"}}],
            "usage":{"prompt_tokens":8,"completion_tokens":2}}"""
    }
}
