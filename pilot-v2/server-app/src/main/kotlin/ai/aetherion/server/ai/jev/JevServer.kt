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
    val field = if (verb == CampaignVerb.SPEAK) "socialMode" else "parleyMode"
    val mode = if (verb in setOf(CampaignVerb.CONFIRM, CampaignVerb.SPEAK)) {
        runCatching { adviceMode(path, field) }.getOrNull()
    } else {
        null
    }
    val evaluate = jevEvaluator(path, mode, field, measurement, send)
    return jevDirector(gm, verb, mode, evaluate)
}

/**
 * Composes the existing private configuration, per-call key reread and bounded transport for every Jev consumer.
 * A null expected mode allows a scenario controlled outside the profile; the profile's enabled switch remains authoritative.
 */
internal fun jevEvaluator(
    path: String?,
    mode: String? = null,
    field: String = "",
    measurement: JevMeasurement = JevMeasurement(),
    send: (String, ByteArray) -> ByteArray = ::postDecisions,
): (ByteArray) -> ByteArray? = { request ->
    path?.takeIf { it.isNotBlank() }?.let {
        readGameKey(it, mode, field)?.let { secret ->
            measurement.transport { started ->
                boundedDecision {
                    started()
                    send(secret, request)
                }
            }
        }
    }
}

private fun jevDirector(gm: StoryPort, verb: CampaignVerb?, mode: String?, evaluate: (ByteArray) -> ByteArray?): StoryPort = when {
    verb == CampaignVerb.NPC_STEP -> JevAdvisor(gm, JevTactics, true, evaluate)
    mode !in setOf("advise", "observe") -> gm
    verb == CampaignVerb.SPEAK -> JevAdvisor(gm, JevSocial, mode == "advise", evaluate)
    verb == CampaignVerb.CONFIRM -> JevAdvisor(gm, JevParley, mode == "advise", evaluate)
    else -> gm
}

private fun adviceMode(path: String, field: String): String? {
    val data = trialJson.readTree(privateFile(path))
    return if (data.path("enabled").booleanValue()) data.path(field).textValue() else null
}

private fun readGameKey(path: String, expectedMode: String?, field: String): String? {
    val config = trialJson.readTree(privateFile(path))
    require(config.path("enabled").isBoolean)
    if (!config.path("enabled").booleanValue()) return null
    require(config.path("model").textValue() == JEV_MODEL)
    val modes = listOf("parleyMode", "socialMode")
    for (name in modes) {
        if (config.has(name)) require(config.required(name).textValue() in setOf("off", "advise", "observe"))
    }
    require(config.size() == 3 + modes.count { config.has(it) })
    if (expectedMode != null && config.path(field).textValue() != expectedMode) return null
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
