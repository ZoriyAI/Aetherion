package ai.aetherion.server

import java.io.ByteArrayOutputStream
import java.net.Proxy
import java.net.ProxySelector
import java.net.SocketAddress
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.ByteBuffer
import java.time.Duration
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CompletionStage
import java.util.concurrent.Flow
import java.util.concurrent.TimeUnit

internal data class KnowledgeApiResponse(
    val uri: URI,
    val status: Int,
    val contentType: String,
    val body: ByteArray,
    val contentEncoding: String? = null,
)

/** JDK transport: no system proxies, redirects, cookies, credentials or dynamic URL input. */
internal object KnowledgeApiHttp {
    const val MAX_BYTES = 1_048_576
    private val client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2))
        .followRedirects(HttpClient.Redirect.NEVER).proxy(object : ProxySelector() {
            override fun select(uri: URI): List<Proxy> = listOf(Proxy.NO_PROXY)
            override fun connectFailed(uri: URI, sa: SocketAddress, ioe: java.io.IOException) = Unit
        }).build()

    fun fetch(uri: URI): KnowledgeApiResponse {
        require(
            uri.scheme == "https" &&
                uri.host in setOf("www.dnd5eapi.co", "api.open5e.com") &&
                uri.port == -1 &&
                uri.userInfo == null &&
                uri.fragment == null,
        ) { "KNOWLEDGE_HOST" }
        val request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(3))
            .header("Accept", "application/json").header("Accept-Encoding", "identity")
            .header("User-Agent", "Aetherion-read-only-knowledge/1").GET().build()
        val pending = client.sendAsync(request, HttpResponse.BodyHandler { LimitedBody() })
        try {
            val response = pending.get(3, TimeUnit.SECONDS)
            return KnowledgeApiResponse(
                response.uri(),
                response.statusCode(),
                response.headers().firstValue("Content-Type").orElse(""),
                response.body(),
                response.headers().firstValue("Content-Encoding").orElse(null),
            )
        } finally {
            if (!pending.isDone) pending.cancel(true)
        }
    }

    private class LimitedBody : HttpResponse.BodySubscriber<ByteArray> {
        private val completed = CompletableFuture<ByteArray>()
        private val bytes = ByteArrayOutputStream()
        private var subscription: Flow.Subscription? = null
        override fun getBody(): CompletionStage<ByteArray> = completed
        override fun onSubscribe(value: Flow.Subscription) {
            subscription = value
            value.request(1)
        }
        override fun onNext(items: List<ByteBuffer>) {
            for (item in items) {
                if (bytes.size().toLong() + item.remaining() > MAX_BYTES) {
                    subscription?.cancel()
                    completed.completeExceptionally(IllegalStateException("KNOWLEDGE_BYTES"))
                    return
                }
                val part = ByteArray(item.remaining())
                item.get(part)
                bytes.write(part)
            }
            subscription?.request(1)
        }
        override fun onError(error: Throwable) {
            completed.completeExceptionally(error)
        }
        override fun onComplete() {
            completed.complete(bytes.toByteArray())
        }
    }
}
