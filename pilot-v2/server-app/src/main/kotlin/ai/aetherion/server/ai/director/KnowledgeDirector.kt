package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import com.fasterxml.jackson.databind.node.ObjectNode
import java.nio.file.Path

/** Enrich the already selected actor context. Never retry a model or mutate a save here. */
internal class KnowledgeDirector(
    private val next: StoryPort,
    catalog: SqliteCatalogAdapter,
    catalogPath: Path,
    private val config: RoleKnowledgeConfig = RoleKnowledgeConfig.load(),
) : StoryPort {
    private val tools = DirectorTools(catalog, catalogPath, config)
    private val question = RuleQuestion(catalog)
    private val setting = ArchitectReferences(catalog, catalogPath)

    override fun propose(role: StoryRole, publicContext: String): String {
        val architect = role == StoryRole.ARCHITECT
        val enabled = if (architect) config.architect else config.gm
        if (!enabled || role.evidenceOnly) return next.propose(role, publicContext)
        val scene = enriched(role, publicContext) ?: return next.propose(role, publicContext)
        directAnswer(role, scene)?.let { return it }
        tools.consult(role, scene, next)
        if (role == StoryRole.GM) {
            question.resolve(scene) { next.propose(role, it) }?.let { return it }
        }
        return next.propose(role, scene.toString())
    }

    private fun directAnswer(role: StoryRole, scene: ObjectNode): String? {
        val current = scene.path("current")
        if (role != StoryRole.GM || current.path("kind").asText() != "QUESTION" || scene.has("validationError")) return null
        return ExactRule.answer(current.path("words").asText(""))?.let { trialJson.writeValueAsString(it) }
    }

    private fun focusedReview(role: StoryRole, scene: ObjectNode): Boolean = when (role) {
        StoryRole.GM -> scene.has("reviewAccounts") || scene.path("answerOnly").asBoolean()
        StoryRole.TACTIC -> scene.has("parleyVoice")
        else -> false
    }

    private fun enriched(role: StoryRole, original: String): ObjectNode? {
        val data = try {
            val scene = trialJson.readTree(original) as ObjectNode
            if (focusedReview(role, scene)) return null
            scene.set<ObjectNode>("rulesReference", trialJson.valueToTree(DirectorRules.brief(role, scene)))
            scene
        } catch (_: Exception) {
            System.err.println("KNOWLEDGE status=DISABLED reason=LOOKUP_FAILED")
            return null
        }
        if (role == StoryRole.ARCHITECT && (data.has("premise") || data.path("localPassage").asBoolean())) {
            try {
                setting.enrich(data)
            } catch (_: Exception) {
                System.err.println("KNOWLEDGE status=DISABLED reason=LOOKUP_FAILED")
            }
        }
        return data
    }
}
