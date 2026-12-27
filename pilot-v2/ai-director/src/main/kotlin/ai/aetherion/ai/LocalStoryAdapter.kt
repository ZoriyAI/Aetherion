package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URI
import java.nio.file.Files
import java.nio.file.Path

/** Loopback only. Do not forward the group's words to proxies, redirects, logs or model tools. */
class LocalStoryAdapter(
    port: Int = System.getenv("AETHERION_AI_PORT")?.toInt() ?: 8080,
    private val model: String = System.getenv("AETHERION_AI_MODEL") ?: "qwen4-local",
    private val keyFile: String? = System.getenv("AETHERION_AI_KEY_FILE"),
    private val measure: (StoryMeasurement) -> Unit = ::reportStoryMeasurement,
) : StoryPort {
    private val json = ObjectMapper()
    private val address = URI.create("http://127.0.0.1:$port/v1/chat/completions").toURL()
    init {
        require(port in 1..65535 && model.isNotBlank())
    }

    override fun propose(role: StoryRole, publicContext: String): String {
        val started = System.nanoTime()
        var usage: JsonNode? = null
        var completed = false
        val connection = address.openConnection(Proxy.NO_PROXY) as HttpURLConnection
        return try {
            connection.apply {
                instanceFollowRedirects = false
                connectTimeout = 3000
                readTimeout = 240000
                doOutput = true
                requestMethod = "POST"
                authorize(this)
                setRequestProperty("Content-Type", "application/json")
            }
            connection.outputStream.use { it.write(json.writeValueAsBytes(request(role, publicContext))) }
            require(connection.responseCode == 200)
            val data = connection.inputStream.use { it.readNBytes(65537) }
            require(data.size in 1..65536)
            val response = json.readTree(data)
            usage = response.path("usage")
            val choice = response.path("choices").single()
            require(choice.path("finish_reason").asText() == "stop")
            requireNotNull(choice.path("message").path("content").textValue()).also { completed = true }
        } finally {
            connection.disconnect()
            val elapsed = (System.nanoTime() - started) / 1_000_000
            val sample = StoryMeasurement(role, elapsed, completed, usage.tokens("prompt_tokens"), usage.tokens("completion_tokens"))
            runCatching { measure(sample) }
        }
    }

    private fun authorize(connection: HttpURLConnection) {
        val path = Path.of(keyFile ?: return)
        require(path.isAbsolute && Files.isRegularFile(path) && Files.size(path) in 1..4096)
        val key = Files.readString(path).trim()
        require(key.isNotEmpty() && key.all { it.code in 33..126 })
        connection.setRequestProperty("Authorization", "Bearer $key")
    }

    private fun request(role: StoryRole, context: String): Map<String, Any> {
        val data = json.readTree(context)
        val fields = LocalStorySchema.fields(role, data)
        val properties = fields.associateWith { field -> LocalStorySchema.field(role, field, data) }
        val schema = mapOf("type" to "object", "properties" to properties, "required" to fields, "additionalProperties" to false)
        val format = mapOf("name" to role.name, "strict" to true, "schema" to schema)
        return mapOf(
            "model" to model,
            "temperature" to 0.35,
            "max_tokens" to LocalStorySchema.tokenLimit(role, data),
            "chat_template_kwargs" to mapOf("enable_thinking" to false),
            "messages" to
                listOf(
                    mapOf(
                        "role" to "system",
                        "content" to (
                            LocalWorkStory.instruction(role, data) ?: LocalServiceStory.instruction(role, fields, data)
                                ?: LocalInfluenceStory.instruction(role, data) ?: LocalJourneyStory.instruction(role, fields, data)
                            ),
                    ),
                    mapOf(
                        "role" to "user",
                        "content" to context,
                    ),
                ),
            "response_format" to mapOf("type" to "json_schema", "json_schema" to format),
        )
    }
}
