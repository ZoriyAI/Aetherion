package ai.aetherion.arch

import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SpecVersion
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

class ContractExamplesTest {
    private val root = Path.of(System.getProperty("aetherion.root"), "contracts")
    private val examples = ObjectMapper().readTree(Files.readString(root.resolve("protocol-examples.json")))

    @Test
    fun `a command requires identity and revision fields while negotiation does not`() {
        val factory = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012)
        val schema = Files.newInputStream(root.resolve("api-websocket-v2.schema.json")).use { factory.getSchema(it) }
        val command = examples.required("client_command_attack")
        for (field in listOf("campaignId", "actorId", "turnId", "stateVersion")) {
            val bad = command.deepCopy<ObjectNode>()
            bad.remove(field)
            assertTrue(schema.validate(bad).isNotEmpty(), "Accepted missing $field")
        }
        assertTrue(schema.validate(command.deepCopy<ObjectNode>().put("turnId", "bad")).isNotEmpty())
        val hello = ObjectMapper().readTree("""{"protocolVersion":"2.0","type":"HELLO","payload":{}}""")
        assertTrue(schema.validate(hello).isEmpty())
    }

    @Test
    fun `contract examples satisfy their actual schemas and deny unknown protocol versions`() {
        val factory = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012)
        val files = mapOf(
            "api-websocket-v2" to listOf("client_command_attack", "server_domain_event_death_save"),
            "ai-entity-recipe-v2" to listOf("valid_ai_runtime_recipe_scifi_baton"),
            "effect-ast-v2" to listOf("effect_ast_fireball"),
        )
        assertEquals(examples.size(), files.values.sumOf { it.size })
        for ((file, keys) in files) {
            val schema = Files.newInputStream(root.resolve("$file.schema.json")).use { factory.getSchema(it) }
            for (key in keys) {
                val example = examples.required(key)
                val problems = schema.validate(example)
                assertTrue(problems.isEmpty(), problems.toString())
                val version = example.fieldNames().asSequence().single { it in setOf("protocolVersion", "astVersion", "recipeVersion") }
                val invalid = example.deepCopy<ObjectNode>().put(version, "unrecognized")
                assertTrue(schema.validate(invalid).isNotEmpty(), "Unverified version accepted for $key")
            }
        }
    }
}
