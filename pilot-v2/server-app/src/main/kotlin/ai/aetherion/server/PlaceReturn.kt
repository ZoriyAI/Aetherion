package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.node.ObjectNode

internal fun parsePast(node: ObjectNode, cast: SceneResidents): PlaceHistory? {
    if (pastFields.none { node.has(it) }) return null
    draftRequirement(pastFields.all { node.has(it) }, "INCOMPLETE_PAST")
    if (pastFields.all { node.path(it).textValue().isEmpty() }) return PlaceHistory()
    val witness = cast.keys().singleOrNull { it.name == node.path("pastWitness").textValue() }
        ?: throw InvalidCampaignDraft("PAST_WITNESS")
    val hours = (1..72).singleOrNull { it.toString() == node.path("pastHours").textValue() }
        ?: throw InvalidCampaignDraft("PAST_HOURS")
    draftText(node, "pastAccount", 220)
    distinctPast(node)
    return PlaceHistory(draft = PastAccount(witness, hours, node.path("pastAccount").textValue()))
}

/** The proposal describes a visible change caused by a present resident. It cannot decide anyone's next move. */
internal class PlaceReturn(private val director: StoryPort, private val audit: DraftAudit) {
    fun observe(old: CampaignSessionV2, next: CampaignSessionV2, cmd: CampaignCommand): CampaignSessionV2 {
        val track = next.placeHistory ?: return next
        if (old.here() == next.here()) return next
        val locations = (track.departed - next.here()) + (old.here() to old.minute)
        val arrived = track.copy(departed = locations)
        if (old.journey?.walk?.draft != null) {
            return next.copy(placeHistory = arrived.establish(next.here(), next.minute, track.departingDraft, cmd))
        }
        val left = track.departed[next.here()] ?: return next.copy(placeHistory = arrived)
        val report = visit(next, next.minute - left, cmd) ?: return next.copy(placeHistory = arrived)
        val story = next.base.story
        val entry = story.history.last()
        val answer = entry.gm.copy(development = report.account + " " + report.opportunity)
        val changed = story.copy(history = story.history.dropLast(1) + entry.copy(gm = answer))
        return next.copy(
            base = next.base.copy(story = changed, answer = answer),
            placeHistory = arrived.copy(reports = arrived.reports + report),
        )
    }

    private fun visit(next: CampaignSessionV2, elapsed: Long, cmd: CampaignCommand): PlaceReport? {
        val site = next.district()
        val people = site.people.available()
        if (elapsed <= 0 || people.isEmpty()) return null
        val world = next.base.story.world
        val prior = next.placeHistory?.publicChange(next.here())
        val witnesses = people.associate { key ->
            val witness = mapOf("person" to site.resident(key), "need" to site.people.need(key, world))
            key.name to (witness + site.people.identity(key, next.here()))
        }
        val context = trialJson.createObjectNode().put("placeReturn", true).put("place", site.place)
            .put("opening", site.opening).put("elapsedMinutes", elapsed).put("priorChange", prior?.account.orEmpty())
        next.settleWork(cmd.expected + 1).includeHelp(context)
        context.set<ObjectNode>("returnResidents", trialJson.valueToTree(witnesses))
        return ArchitectGeneration(director, audit).validated(context) { raw ->
            val node = decode(raw)
            val name = node.path("witness").textValue()
            if (name == "NONE") {
                draftRequirement(
                    node.path("change").textValue().isEmpty() && node.path("opportunity").textValue().isEmpty(),
                    "EMPTY_RETURN",
                )
                null
            } else {
                val resident = people.singleOrNull { it.name == name } ?: throw InvalidCampaignDraft("RETURN_WITNESS")
                draftText(node, "change", 220)
                draftText(node, "opportunity", 160)
                val change = node.path("change").textValue()
                val lead = node.path("opportunity").textValue()
                draftRequirement(change != lead && change != prior?.account && change != site.opening, "REPEATED_CHANGE")
                PlaceReport(cmd.operation, cmd.expected + 1, next.here(), resident, next.minute, ReportSource.RETURN, change, lead)
            }
        }
    }

    private fun decode(raw: String): ObjectNode {
        draftRequirement(raw.length in 2..4096, "DOCUMENT_SIZE")
        val node = try {
            trialJson.readTree(raw) as? ObjectNode ?: throw InvalidCampaignDraft("OBJECT_REQUIRED")
        } catch (failure: JsonProcessingException) {
            throw InvalidCampaignDraft("MALFORMED_JSON", failure)
        }
        draftRequirement(node.fieldNames().asSequence().toSet() == setOf("witness", "change", "opportunity"), "RETURN_FIELDS")
        draftRequirement(node.all { it.isTextual && monetaryTerms(it.textValue()).isEmpty() }, "INVALID_RETURN")
        return node
    }
}
