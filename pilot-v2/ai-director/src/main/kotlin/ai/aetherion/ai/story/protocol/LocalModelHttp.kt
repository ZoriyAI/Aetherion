package ai.aetherion.ai

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InterruptedIOException
import java.net.ProxySelector
import java.net.SocketTimeoutException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.concurrent.CancellationException
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** Status evidence is separate from proposal parsing, and contains no provider body, key or endpoint. */
internal class LocalModelStatus(val status: Int) : IOException("Local model HTTP failure")

/**
 * JDK HTTP adapter shared across roles: literal loopback, no proxy/redirect, bounded bytes and whole-body deadline.
 * Async cancellation releases an unfinished exchange. POST is non-idempotent and has no application retry here.
 */
internal object LocalModelHttp {
    private val client = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
        .proxy(ProxySelector.of(null)).connectTimeout(Duration.ofSeconds(3)).version(HttpClient.Version.HTTP_1_1).build()

    fun exchange(address: URI, payload: ByteArray?, authorization: String?, timeout: Int, onDispatch: () -> Unit = {}): ByteArray {
        val request = request(address, payload, authorization, timeout)
        val pending = client.sendAsync(request, boundedBody())
        return try {
            onDispatch()
            pending.get(timeout.toLong(), TimeUnit.MILLISECONDS).body()
        } catch (failure: InterruptedException) {
            pending.cancel(true)
            Thread.currentThread().interrupt()
            throw InterruptedIOException("Local model operation cancelled").also { it.initCause(failure) }
        } catch (_: CancellationException) {
            throw InterruptedIOException("Local model operation cancelled")
        } catch (_: TimeoutException) {
            pending.cancel(true)
            throw SocketTimeoutException("Local model deadline exhausted")
        } catch (failure: ExecutionException) {
            throw exchangeFailure(failure)
        } finally {
            if (!pending.isDone) pending.cancel(true)
        }
    }

    private fun request(address: URI, payload: ByteArray?, authorization: String?, timeout: Int): HttpRequest {
        checkAddress(address)
        checkModelCancellation()
        val request = HttpRequest.newBuilder(address).timeout(Duration.ofMillis(timeout.toLong()))
        authorization?.let { request.header("Authorization", it) }
        if (payload == null) {
            request.GET()
        } else {
            request.header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofByteArray(payload))
        }
        return request.build()
    }

    private fun checkAddress(address: URI) {
        require(address.scheme == "http" && address.host == "127.0.0.1" && address.port in 1..65535)
        require(address.userInfo == null && address.query == null && address.fragment == null)
        require(address.path in setOf("/v1/chat/completions", "/v1/models"))
    }

    private fun boundedBody() = HttpResponse.BodyHandler<ByteArray> { response ->
        val status = response.statusCode()
        if (status in 500..599) throw LocalModelStatus(status)
        require(status == 200) { "Local model HTTP status rejected" }
        val output = ByteArrayOutputStream()
        val consumer = HttpResponse.BodySubscribers.ofByteArrayConsumer { chunk ->
            chunk.ifPresent { bytes ->
                require(bytes.size <= 65536 - output.size()) { "Local model response exceeds limit" }
                output.write(bytes)
            }
        }
        HttpResponse.BodySubscribers.mapping(consumer) { output.toByteArray() }
    }

    private fun exchangeFailure(failure: ExecutionException): Exception {
        val causes = generateSequence(failure.cause) { it.cause }.take(8).toList()
        return causes.filterIsInstance<LocalModelStatus>().firstOrNull()
            ?: causes.filterIsInstance<IllegalArgumentException>().firstOrNull()
            ?: (failure.cause as? Exception ?: IOException("Local model exchange failed", failure))
    }
}
