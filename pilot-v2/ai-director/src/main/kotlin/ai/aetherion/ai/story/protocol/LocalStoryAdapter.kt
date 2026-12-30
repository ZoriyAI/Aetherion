package ai.aetherion.ai

import com.fasterxml.jackson.core.JsonProcessingException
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
        val settings = LocalStoryRequest(role, json.readTree(publicContext))
        val connection = address.openConnection(Proxy.NO_PROXY) as HttpURLConnection
        return try {
            configure(connection, settings)
            connection.outputStream.use { it.write(json.writeValueAsBytes(request(role, publicContext, settings))) }
            require(connection.responseCode == 200)
            val data = connection.inputStream.use { it.readNBytes(65537) }
            require(data.size in 1..65536)
            val response = json.readTree(data)
            usage = response.path("usage")
            content(role, settings.data, response).also { completed = true }
        } finally {
            connection.disconnect()
            val elapsed = (System.nanoTime() - started) / 1_000_000
            val sample = StoryMeasurement(role, elapsed, completed, usage.tokens("prompt_tokens"), usage.tokens("completion_tokens"))
            runCatching { measure(sample) }
        }
    }

    /** Only a completed model choice can supply raw content to the campaign parser. */
    private fun content(role: StoryRole, context: JsonNode, response: JsonNode): String {
        val choice = response.path("choices").single()
        require(choice.path("finish_reason").asText() == "stop")
        val content = requireNotNull(choice.path("message").path("content").textValue())
        verifyNegotiatedRoles(role, context, content)
        return content
    }

    /** Report a missing negotiated extension; leave malformed content and semantic validation to the server. */
    private fun verifyNegotiatedRoles(role: StoryRole, context: JsonNode, content: String) {
        if (LocalOpeningRosterStory.enabled(role, context) || !LocalResidentRolesStory.enabled(role, context)) return
        val proposed = try {
            json.readTree(content)
        } catch (_: JsonProcessingException) {
            // Return the original malformed content so the campaign parser can request regeneration.
            null
        }
        LocalResidentRolesStory.requireNegotiatedFields(role, context, proposed)
    }

    /** Apply the request's negotiated transport budget without reparsing its public context. */
    private fun configure(connection: HttpURLConnection, settings: LocalStoryRequest) {
        connection.apply {
            instanceFollowRedirects = false
            connectTimeout = 3000
            readTimeout = settings.readTimeout
            doOutput = true
            requestMethod = "POST"
            authorize(this)
            setRequestProperty("Content-Type", "application/json")
        }
    }

    private fun authorize(connection: HttpURLConnection) {
        val path = Path.of(keyFile ?: return)
        require(path.isAbsolute && Files.isRegularFile(path) && Files.size(path) in 1..4096)
        val key = Files.readString(path).trim()
        require(key.isNotEmpty() && key.all { it.code in 33..126 })
        connection.setRequestProperty("Authorization", "Bearer $key")
    }

    private fun request(role: StoryRole, context: String, settings: LocalStoryRequest): Map<String, Any> {
        val data = settings.data
        val fields = LocalStorySchema.fields(role, data)
        val properties = fields.associateWith { field -> LocalStorySchema.field(role, field, data) }
        val schema = mapOf("type" to "object", "properties" to properties, "required" to fields, "additionalProperties" to false)
        val format = mapOf("name" to role.name, "strict" to true, "schema" to schema)
        return mapOf(
            "model" to model,
            "temperature" to settings.temperature,
            "max_tokens" to settings.tokenBudget,
            "chat_template_kwargs" to mapOf("enable_thinking" to false),
            "messages" to
                listOf(
                    mapOf(
                        "role" to "system",
                        "content" to localStoryInstructions(role, fields, data),
                    ),
                    mapOf(
                        "role" to "user",
                        "content" to orderedContext(role, data, context),
                    ),
                ),
            "response_format" to mapOf("type" to "json_schema", "json_schema" to format),
        )
    }
}
