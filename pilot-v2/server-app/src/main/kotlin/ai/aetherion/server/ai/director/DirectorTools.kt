package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import java.nio.file.Path

/** Model picks a key. Only this server constructs requests. No recursive planner or tool access in regeneration. */
internal class DirectorTools(
    catalog: SqliteCatalogAdapter,
    catalogPath: Path,
    private val config: RoleKnowledgeConfig,
    private val external: (String, String, List<String>) -> List<String> = KnowledgeApi()::lookup,
) {
    private val client = KnowledgeMcpClient(catalog, catalogPath)

    fun consult(role: StoryRole, scene: ObjectNode, next: StoryPort) {
        if (!enabled(role) || scene.has("validationError")) return
        val menu = ToolMenu(scene, config, role)
        if (menu.options.isEmpty()) return
        val request = try {
            val raw = next.propose(role, menu.query(scene))
            decodeStory(raw, ToolSelection::class.java).request
        } catch (_: Exception) {
            ""
        }
        val choice = menu.options[request]
        val result = when {
            request == "SKIP" -> observation("SKIP", "SKIPPED")
            choice == null -> observation("NONE", "INVALID")
            else -> retrieve(choice)
        }
        scene.set<ObjectNode>("toolObservation", result)
        if (System.getenv("AETHERION_STORY_METRICS") == "1") {
            System.err.println("KNOWLEDGE_TOOL role=$role tool=" + result["tool"].asText() + " status=" + result["status"].asText())
        }
    }

    private fun enabled(role: StoryRole): Boolean = when (role) {
        StoryRole.ARCHITECT -> config.architect && config.architectTools
        StoryRole.GM -> config.gm && config.gmTools
        else -> false
    }

    private fun retrieve(choice: ToolChoice): ObjectNode = try {
        val data = when (choice.tool) {
            "LOCAL_IDEAS" -> ArchitectIdeas.suggest(ArchitectIdeas.Focus.valueOf(choice.domain), choice.arguments.textValue())
            "MCP_RULES" -> client.lookup("rules_lookup", choice.arguments)
            "MCP_CATALOG" -> catalog(choice.arguments)
            else -> candidates(choice)
        }
        observation(choice.tool, if (data == null) "UNKNOWN" else "OK").also {
            if (data != null) it.set<ObjectNode>("result", data)
        }
    } catch (_: Exception) {
        observation(choice.tool, "UNAVAILABLE")
    }

    private fun catalog(args: JsonNode): JsonNode? {
        val records = client.lookup("catalog_search", args)
        val labels = records.required("matches").map { row ->
            require(row.required("admission").asText() == "ACCEPTED")
            mapOf("id" to row.required("id").asText(), "name" to row.required("name").asText().substringBefore(" ("))
        }
        if (labels.isEmpty()) return null
        return trialJson.valueToTree(mapOf("matches" to labels, "total" to records.required("total").intValue()))
    }

    private fun candidates(choice: ToolChoice): JsonNode? {
        val ids = choice.arguments.map { it.textValue() }
        val known = external(choice.tool, choice.domain, ids)
        val confirmed = ids.filter { it in known }
        if (confirmed.isEmpty()) return null
        return trialJson.valueToTree(mapOf("identityCandidatesOnly" to confirmed, "authority" to "LOCAL_ONLY"))
    }

    private fun observation(tool: String, status: String) =
        trialJson.createObjectNode().put("tool", tool).put("status", status).put("usage", "ADVISORY")
}

@JvmRecord
internal data class ToolSelection(val request: String)
