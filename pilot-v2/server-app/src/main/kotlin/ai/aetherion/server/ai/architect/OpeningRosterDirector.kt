package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode

/**
 * Optional per-call validation capability for the Architect's unsaved proposal. The caller supplies
 * its existing pure parser with the original company, never a persistence callback. Implementations
 * may check a rejected candidate before preparing a narrow repair; they must not retain the callback.
 */
internal fun interface CampaignDraftCandidatePort {
    fun proposeCandidate(publicContext: String, validateCandidate: (String) -> Unit): String
}

/**
 * Created by the campaign console for one CREATE or EDIT. Runs inside [ArchitectGeneration]'s journal
 * and its existing two-attempt boundary. [OpeningRoster] owns cast and anchor validation; this adapter
 * retains one rejected proposal only for the correction, never as an accepted campaign fact.
 * The full campaign parser still validates the resulting prose and all unchanged proposed facts.
 */
internal class OpeningRosterDirector(private val extractor: StoryPort, private val next: StoryPort) :
    StoryPort,
    CampaignDraftCandidatePort {
    private var roster: OpeningRoster? = null
    private var rejectedOpening: ObjectNode? = null

    override fun propose(role: StoryRole, publicContext: String): String {
        if (role != StoryRole.ARCHITECT) return next.propose(role, publicContext)
        return proposeCandidate(publicContext) { }
    }

    /** Only the caller of this invocation may supply complete validation of the current company. */
    override fun proposeCandidate(publicContext: String, validateCandidate: (String) -> Unit): String {
        val scene = trialJson.readTree(publicContext)
        if (scene !is ObjectNode || !scene.path("sceneResidents").asBoolean() || !scene.path("residentRoles").asBoolean()) {
            clear()
            return next.propose(StoryRole.ARCHITECT, publicContext)
        }
        val correction = scene.has("validationError")
        if (!correction) clear()
        val previous = rejectedOpening.takeIf { scene.path("validationError").asText() == "OPENING_ANCHOR_MISSING" }
        rejectedOpening = null
        // Only locally retained evidence may activate repair; caller annotations are not authority.
        scene.remove("openingAnchorRepair")
        return generate(scene, previous, correction, validateCandidate)
    }

    /** Own the terminal cleanup while the outer Architect retains the existing retry count. */
    private fun generate(scene: ObjectNode, previous: ObjectNode?, correction: Boolean, validateCandidate: (String) -> Unit): String {
        try {
            val plan = roster ?: OpeningRoster.extract(scene, extractor).also { roster = it }
            if (previous != null) plan.anchorRepair(scene, previous)
            val raw = next.propose(StoryRole.ARCHITECT, plan.constrain(scene))
            verify(plan, raw, previous, correction, validateCandidate)
            return raw
        } catch (invalid: InvalidCampaignDraft) {
            // Preserve the extraction for the one correction, including roster faults.
            throw invalid
        } catch (failure: Exception) {
            clear()
            throw failure
        } finally {
            if (correction) clear()
        }
    }

    /** Retain only a first anchor failure; a correction cannot establish another repair cycle. */
    private fun verify(plan: OpeningRoster, raw: String, previous: ObjectNode?, correction: Boolean, validateCandidate: (String) -> Unit) {
        try {
            plan.verify(raw)
            if (previous != null) verifyUnchanged(previous, objectDraft(raw))
        } catch (invalid: InvalidCampaignDraft) {
            if (!correction && invalid.reason == "OPENING_ANCHOR_MISSING") {
                // Freeze only an otherwise valid proposal. A second fault uses the ordinary full retry.
                validateCandidate(raw)
                rejectedOpening = objectDraft(raw)
            }
            throw invalid
        }
    }

    /** Non-object JSON is an invalid regenerable proposal, never a runtime cast failure. */
    private fun objectDraft(raw: String): ObjectNode =
        trialJson.readTree(raw) as? ObjectNode ?: throw InvalidCampaignDraft("OBJECT_REQUIRED")

    /** A corrected opening may change only its two visible scene fields, never add or remove other facts. */
    private fun verifyUnchanged(previous: ObjectNode, corrected: ObjectNode) {
        val before = previous.deepCopy().without<ObjectNode>(listOf("place", "opening"))
        val after = corrected.deepCopy().without<ObjectNode>(listOf("place", "opening"))
        draftRequirement(before == after, "OPENING_REPAIR_CHANGED_FACTS")
    }

    /** Fresh requests and terminal correction paths must not inherit another invocation's extraction. */
    private fun clear() {
        roster = null
        rejectedOpening = null
    }
}
