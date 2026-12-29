package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ArrayNode
import com.fasterxml.jackson.databind.node.ObjectNode
import java.security.MessageDigest
import java.util.HexFormat

/** Canonical JSON order for replay snapshots without changing semantically ordered arrays. */
internal object CampaignCanonicalJson {
    private val unorderedArrayFields = setOf(
        "classSkills",
        "conditions",
        "disengaged",
        "expertise",
        "fought",
        "masteries",
        "prepared",
        "prior",
        "spells",
        "trainedWeapons",
        "willing",
    )
    private val unorderedArrayMapRoots = setOf("spells", "training")

    fun canonicalPayload(payload: String): String = trialJson.writeValueAsString(canonical(trialJson.readTree(payload)))

    fun canonicalHash(payload: String): String {
        val root = trialJson.readTree(payload)
        require(root is ObjectNode)
        return canonicalHash(root)
    }

    fun hash(root: ObjectNode): String {
        val ordered = root.objectNode().apply { setAll<ObjectNode>(root) }
        val sections = listOf(
            "rally", "party", "pack", "training", "replayGear", "spells", "tacticalPlan", "market",
            "journey", "parleys", "placeHistory", "services", "commissions", "finale", "growth", "remarks",
            "tacticalMind", "windResult", "mindResult", "parleyMind", "parleyMindRevision", "handsResult", "aftercare", "bardicDice",
            "bardicOffer", "bardicResult", "bardicGrant", "actionTerm",
        )
        for (name in sections) {
            ordered.remove(name)?.let { ordered.set<JsonNode>(name, it) }
        }
        val bytes = trialJson.writeValueAsBytes(ordered)
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))
    }

    fun matchesHash(expected: String, root: ObjectNode) = expected == hash(root) || expected == canonicalHash(root)

    fun canonical(root: JsonNode, path: List<String> = emptyList()): JsonNode = when (root) {
        is ObjectNode -> trialJson.createObjectNode().also { ordered ->
            root.fieldNames().asSequence().sorted().forEach { name ->
                ordered.set<JsonNode>(name, canonical(root.required(name), path + name))
            }
        }
        is ArrayNode -> {
            val values = root.map { canonical(it) }
            val setLike = path.lastOrNull() in unorderedArrayFields || path.firstOrNull() in unorderedArrayMapRoots
            val stable = if (setLike) values.sortedBy { trialJson.writeValueAsString(it) } else values
            trialJson.createArrayNode().also { array -> stable.forEach(array::add) }
        }
        else -> root.deepCopy<JsonNode>()
    }

    private fun canonicalHash(root: ObjectNode) = hash(canonical(root) as ObjectNode)
}
