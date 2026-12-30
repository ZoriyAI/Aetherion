package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode

/**
 * Created by the campaign console for one CREATE or EDIT. Runs inside [ArchitectGeneration]'s journal
 * and retry boundary. The direct extractor cannot call world tools. Only the full draft uses [next].
 * Retain a valid reading for the single correction to prevent a lost person becoming a new plan.
 */
internal class OpeningRosterDirector(private val extractor: StoryPort, private val next: StoryPort) : StoryPort {
    private var roster: OpeningRoster? = null

    override fun propose(role: StoryRole, publicContext: String): String {
        if (role != StoryRole.ARCHITECT) return next.propose(role, publicContext)
        val scene = trialJson.readTree(publicContext)
        if (scene !is ObjectNode || !scene.path("sceneResidents").asBoolean() || !scene.path("residentRoles").asBoolean()) {
            return next.propose(role, publicContext)
        }
        val plan = roster ?: OpeningRoster.extract(scene, extractor).also { roster = it }
        return next.propose(role, plan.constrain(scene)).also(plan::verify)
    }
}
