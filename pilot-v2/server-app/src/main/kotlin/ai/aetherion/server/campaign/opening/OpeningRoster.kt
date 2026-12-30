package ai.aetherion.server

import ai.aetherion.ai.ResidentRoleFields
import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** One explicitly requested person. Two residents with the same occupation still occupy two slots. */
@JvmRecord
private data class RequestedResident(val name: String?, val role: String?)

/** A quote is an origin check, not proof that a model correctly interpreted the players' words. */
@JvmRecord
private data class RosterReading(
    val explicitCount: Int?,
    val countText: String?,
    val residents: List<RequestedResident?>?,
    val openingAnchors: List<String>?,
)

/**
 * Immutable constraints for one opening proposal, before names and goals become campaign facts.
 * [ResidentRoleFields] owns slot correspondence. [SceneResidents] owns the accepted people and their identities.
 * A missing field in the constraint map is open to invention. An empty field is deliberately unoccupied.
 */
internal class OpeningRoster private constructor(
    private val size: Int?,
    private val fixed: Map<String, String>,
    private val anchors: OpeningAnchors,
) {
    fun constrain(scene: ObjectNode): String {
        if (fixed.isNotEmpty() || size != null) {
            if (size != null) scene.put("openingRosterSize", size)
            scene.set<ObjectNode>("openingRoster", trialJson.valueToTree(fixed))
        }
        anchors.constrain(scene)
        return scene.toString()
    }

    /** Input-only correction of this rejected opening; the ordinary full output schema remains intact. */
    fun anchorRepair(scene: ObjectNode, previous: ObjectNode) {
        val repair = scene.putObject("openingAnchorRepair")
        repair.set<JsonNode>("missingAnchors", trialJson.valueToTree(anchors.missing(previous)))
        repair.set<ObjectNode>("draft", previous.deepCopy())
    }

    /** Reject a provider that ignored its decoding constraints. Never repair prose by swapping names afterwards. */
    fun verify(raw: String) {
        if (size == null && fixed.isEmpty() && anchors.isEmpty) return
        val draft = try {
            trialJson.readTree(raw)
        } catch (invalid: JsonProcessingException) {
            throw InvalidCampaignDraft("MALFORMED_JSON", invalid)
        }
        val occupied = ResidentRoleFields.slots.map { !draft.path(it.person).textValue().isNullOrBlank() }
        val rightCount = size == null || occupied == List(occupied.size) { it < size }
        val matches = rightCount && fixed.all { (key, value) -> draft.path(key).textValue() == value }
        draftRequirement(matches, "OPENING_ROSTER_MISMATCH")
        anchors.verify(draft)
    }

    companion object {
        private const val INVALID = "INVALID_OPENING_ROSTER"
        private val slots = ResidentRoleFields.slots

        /** The extractor receives only the premise, player names, locale and public names/roles being edited. */
        fun extract(scene: ObjectNode, extractor: StoryPort): OpeningRoster {
            val query = trialJson.createObjectNode().put("openingRosterQuery", true).put("premise", scene.required("premise").textValue())
            val heroes = scene.required("heroes").map { it.required("character").textValue() }
            query.set<JsonNode>("heroNames", trialJson.valueToTree(heroes))
            scene.at("/worldTerms/locale").textValue()?.let { query.put("locale", it) }
            if (scene.has("editingDraft")) {
                val people = query.putArray("existingPeople")
                scene.at("/editingDraft/people").forEach {
                    people.addObject().put("person", it.path("person").textValue()).put("role", it.path("role").textValue())
                }
            } else {
                query.put("openingAnchorsQuery", true)
            }
            val raw = extractor.propose(StoryRole.ARCHITECT, query.toString())
            return parse(raw, query)
        }

        private fun parse(raw: String, query: ObjectNode): OpeningRoster {
            draftRequirement(raw.length in 2..4096, INVALID)
            val (keep, reading) = decode(raw, query.has("existingPeople"))
            val anchors = OpeningAnchors(reading.openingAnchors.orEmpty(), query.path("premise").asText())
            val people = reading.residents ?: throw InvalidCampaignDraft(INVALID)
            val count = reading.explicitCount
            val quote = reading.countText
            if (count == null && people.isEmpty()) {
                draftRequirement(quote == null, INVALID)
                if (!keep) return OpeningRoster(null, emptyMap(), anchors)
                val prior = query.path("existingPeople").map {
                    RequestedResident(it.path("person").textValue(), it.path("role").textValue())
                }
                return OpeningRoster(prior.size, fields(prior, query), anchors)
            }
            draftRequirement(!keep && people.size in 1..slots.size, INVALID)
            draftRequirement(if (count == null) people.all { it?.name != null } else people.size == count, INVALID)
            draftRequirement(quote != null && quote.isPublicLine(300) && quote in query.path("premise").asText(), INVALID)
            return OpeningRoster(count, fields(people, query, count != null), anchors)
        }

        private fun decode(raw: String, editing: Boolean): Pair<Boolean, RosterReading> = try {
            val tree = trialJson.readTree(raw) as? ObjectNode ?: throw InvalidCampaignDraft(INVALID)
            val keep = tree.remove("keepExisting")
            draftRequirement(if (editing) keep?.isBoolean == true else keep == null, INVALID)
            draftRequirement(tree.path("countText").let { it.isNull || it.isTextual }, INVALID)
            draftRequirement(tree.path("residents").all { row -> row.all { it.isNull || it.isTextual } }, INVALID)
            OpeningAnchors.prepareReading(tree, editing)
            (keep?.booleanValue() ?: false) to trialJson.treeToValue(tree, RosterReading::class.java)
        } catch (invalid: JsonProcessingException) {
            throw InvalidCampaignDraft(INVALID, invalid)
        }

        private fun fields(people: List<RequestedResident?>, query: ObjectNode, exact: Boolean = true) = buildMap {
            val names = mutableSetOf<String>()
            slots.forEachIndexed { index, slot ->
                if (index >= people.size) {
                    if (!exact) return@forEachIndexed
                    put(slot.person, "")
                    put(slot.role, "")
                    put(slot.person.removeSuffix("Person") + "Need", "")
                } else {
                    val person = people[index] ?: throw InvalidCampaignDraft(INVALID)
                    person.name?.let {
                        val key = SceneResidents.normalizeName(it).lowercase()
                        draftRequirement(it.isPublicLine(SceneResidents.NAME_LIMIT) && names.add(key) && supportedName(it, query), INVALID)
                        put(slot.person, it)
                    }
                    person.role?.let {
                        draftRequirement(it.isPublicLine(ResidentRoleFields.LIMIT), INVALID)
                        put(slot.role, it)
                    }
                }
            }
        }

        private fun supportedName(name: String, query: ObjectNode): Boolean {
            val premise = SceneResidents.normalizeName(query.path("premise").asText())
            val known = query.path("existingPeople").any { it.path("person").asText() == name }
            val stated = known || SceneResidents.mentionsName(premise, name)
            val normalized = SceneResidents.normalizeName(name)
            return stated && query.path("heroNames").none { SceneResidents.normalizeName(it.asText()).equals(normalized, true) }
        }
    }
}
