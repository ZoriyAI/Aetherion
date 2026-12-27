package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import java.net.Proxy
import java.net.URI
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermission
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

internal const val JEV_MODEL = "typesafe/jev-1.16"

internal fun campaignDirector(
    gm: StoryPort,
    verb: CampaignVerb?,
    path: String? = System.getenv("AETHERION_JEV_CONFIG"),
    send: (String, ByteArray) -> ByteArray = ::postDecisions,
): StoryPort = campaignDirector(gm, verb, path, JevMeasurement(), send)

internal fun campaignDirector(
    gm: StoryPort,
    verb: CampaignVerb?,
    path: String?,
    measurement: JevMeasurement,
    send: (String, ByteArray) -> ByteArray = ::postDecisions,
): StoryPort {
    if (path.isNullOrBlank()) return gm
    val mode = if (verb == CampaignVerb.CONFIRM) runCatching { parleyMode(path) }.getOrNull() else null
    val evaluate = { request: ByteArray ->
        readGameKey(path, mode)?.let { secret ->
            measurement.transport { started ->
                boundedDecision {
                    started()
                    send(secret, request)
                }
            }
        }
    }
    return when (verb) {
        CampaignVerb.NPC_STEP -> JevTactics(gm, evaluate)
        CampaignVerb.CONFIRM -> when (mode) {
            "advise", "observe" -> JevParley(gm, mode == "advise", evaluate)
            else -> gm
        }
        else -> gm
    }
}

private fun parleyMode(path: String): String? {
    val data = trialJson.readTree(privateFile(path))
    return if (data.path("enabled").booleanValue()) data.path("parleyMode").textValue() else null
}

private fun readGameKey(path: String, expectedMode: String?): String? {
    val config = trialJson.readTree(privateFile(path))
    require(config.path("enabled").isBoolean)
    if (!config.path("enabled").booleanValue()) return null
    require(config.path("model").textValue() == JEV_MODEL)
    val mode = if (config.has("parleyMode")) config.required("parleyMode").textValue() else "off"
    require(config.size() == (if (config.has("parleyMode")) 4 else 3) && mode in setOf("off", "advise", "observe"))
    if (expectedMode != null && mode != expectedMode) return null
    val key = privateFile(requireNotNull(config.path("keyFile").textValue())).trim()
    require(key.matches(Regex("sk-or-v1-[A-Za-z0-9_-]{45,}")))
    return key
}

private fun privateFile(path: String): String {
    val file = Path.of(path)
    require(file.isAbsolute && Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS))
    val permissions = Files.getPosixFilePermissions(file, LinkOption.NOFOLLOW_LINKS)
    require(permissions.all { it == PosixFilePermission.OWNER_READ || it == PosixFilePermission.OWNER_WRITE })
    val bytes = Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS).use { it.readNBytes(4097) }
    require(bytes.size in 1..4096)
    return bytes.toString(Charsets.UTF_8)
}

// Cover DNS, TLS and slow streams in addition to socket timeouts. The optional advice must not stall a turn.
private fun boundedDecision(call: () -> ByteArray): ByteArray {
    val task = FutureTask(call)
    Thread(task, "jev-decision").apply { isDaemon = true }.start()
    return try {
        task.get(4, TimeUnit.SECONDS)
    } finally {
        task.cancel(true)
    }
}

private fun postDecisions(secret: String, body: ByteArray): ByteArray {
    val address = URI.create("https://openrouter.ai/api/v1/decisions").toURL()
    val connection = address.openConnection(Proxy.NO_PROXY) as HttpsURLConnection
    return try {
        connection.apply {
            instanceFollowRedirects = false
            connectTimeout = 2000
            readTimeout = 2500
            doOutput = true
            requestMethod = "POST"
            setFixedLengthStreamingMode(body.size)
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Authorization", "Bearer $secret")
        }
        connection.outputStream.use { it.write(body) }
        require(connection.responseCode == 200)
        val bytes = connection.inputStream.use { it.readNBytes(32769) }
        require(bytes.size in 1..32768)
        bytes
    } finally {
        connection.disconnect()
    }
}
