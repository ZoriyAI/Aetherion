package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode

internal enum class DraftStatus { REQUESTED, REGENERATE, EXHAUSTED, UNAVAILABLE, VALIDATED }

internal fun interface DraftAudit {
    fun record(attempt: Int, status: DraftStatus, reason: String?)

    companion object {
        val NONE = DraftAudit { _, _, _ -> }
    }
}

internal class ArchitectGeneration(private val director: StoryPort, private val audit: DraftAudit) {
    fun propose(group: Company, context: ObjectNode): CampaignSessionV2 = validated(context) { parseCampaignDraft(group, it) }

    fun <T> validated(context: ObjectNode, parse: (String) -> T): T {
        val first = try {
            return attempt(1, context, parse)
        } catch (invalid: InvalidCampaignDraft) {
            audit.record(1, DraftStatus.REGENERATE, invalid.reason)
            invalid.reason
        }
        val corrected = context.deepCopy().put("validationError", first)
        return try {
            attempt(2, corrected, parse)
        } catch (invalid: InvalidCampaignDraft) {
            audit.record(2, DraftStatus.EXHAUSTED, invalid.reason)
            throw StorageFailure.Unavailable("Invalid Architect proposal after regeneration", invalid)
        }
    }

    private fun <T> attempt(number: Int, context: ObjectNode, parse: (String) -> T): T {
        audit.record(number, DraftStatus.REQUESTED, null)
        val raw = try {
            director.propose(StoryRole.ARCHITECT, context.toString())
        } catch (failure: ai.aetherion.ai.MissingResidentRoles) {
            throw InvalidCampaignDraft("MISSING_RESIDENT_ROLES", failure)
        } catch (failure: StorageFailure.Unavailable) {
            audit.record(number, DraftStatus.UNAVAILABLE, "MODEL_UNAVAILABLE")
            throw failure
        }
        val draft = parse(raw)
        audit.record(number, DraftStatus.VALIDATED, null)
        return draft
    }
}
