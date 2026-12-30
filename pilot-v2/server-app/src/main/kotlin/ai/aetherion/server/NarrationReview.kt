package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode

/** Only a closed reason crosses the repair and operator boundaries, never the rejected text. */
internal enum class NarrationIssue {
    REPLY_LIMIT,
    DEVELOPMENT_LIMIT,
    REPLY_FORMAT,
    DEVELOPMENT_FORMAT,
    MIXED_OFFER,
    HERO_ACTION,
    REPEATED_EXCHANGE,
    INVALID_PROPOSAL,
}

internal class NarrationReview(
    private val enabled: Boolean = System.getenv("AETHERION_STORY_METRICS") == "1",
    private val emit: (String) -> Unit = { System.err.println(it) },
) {
    /** Allow one correction of a malformed draft, but never let the model rewrite settled terms. */
    fun inspect(raw: String, data: ObjectNode, attempt: Int, validate: (Narration) -> NarrationIssue?): Pair<Narration?, NarrationIssue?> {
        require(attempt in 1..2)
        val decoded = try {
            modelOutput { decodeStory(raw, SceneOffer::class.java) }
        } catch (_: StorageFailure.Unavailable) {
            return null to report(attempt, NarrationIssue.INVALID_PROPOSAL)
        }
        val offer = try {
            modelOutput { pinTerms(decoded, data) }
        } catch (failure: StorageFailure.Unavailable) {
            report(attempt, NarrationIssue.INVALID_PROPOSAL)
            throw failure
        }
        val invalid = formatIssue(offer)
        if (invalid != null) return null to report(attempt, invalid)
        val answer = Narration(NarrationKind.valueOf(offer.kind), offer.reply, offer.development)
        val issue = validate(answer)
        return if (issue == null) answer to null else null to report(attempt, issue)
    }

    private fun report(attempt: Int, issue: NarrationIssue): NarrationIssue {
        if (enabled) runCatching { emit("NARRATION_REJECT attempt=$attempt reason=$issue") }
        return issue
    }

    // A reminder can vary the voice, but its terms come from the public source verbatim.
    private fun pinTerms(offer: SceneOffer, data: ObjectNode): SceneOffer {
        if (!data.path("resumeAccount").asBoolean()) return offer
        require(offer.development.isEmpty())
        if (offer.kind == "ASK") return offer
        require(offer.kind == "SCENE")
        return offer.copy(development = data.required("accountFocus").required("development").textValue())
    }

    private fun formatIssue(offer: SceneOffer): NarrationIssue? = when {
        offer.reply.length > PUBLIC_LINE_LIMIT -> NarrationIssue.REPLY_LIMIT
        !offer.reply.isPublicLine() -> NarrationIssue.REPLY_FORMAT
        offer.kind != "SCENE" -> mixedOffer(offer)
        offer.development.length > PUBLIC_LINE_LIMIT -> NarrationIssue.DEVELOPMENT_LIMIT
        !offer.development.isPublicLine() -> NarrationIssue.DEVELOPMENT_FORMAT
        else -> null
    }

    private fun mixedOffer(offer: SceneOffer) =
        if (offer.kind in setOf("ASK", "RULE") && offer.development.isEmpty()) null else NarrationIssue.MIXED_OFFER
}
