package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ArrayNode
import com.fasterxml.jackson.databind.node.ObjectNode
private val recentOptional = listOf(
    "pendingAddress",
    "recovery",
    "sessionContext",
    "seatReplies",
    "tacticalMind", "windResult", "mindResult", "parleyMind", "parleyMindRevision", "handsResult", "aftercare", "rageReceipt",
    "bardicOffer", "bardicResult", "bardicGrant", "actionTerm", "remarks", "growth", "finale", "services",
    "commissions", "placeHistory", "parleys", "journey", "market", "tacticalPlan",
)
private val nullableSections = recentOptional + listOf("pack", "replayGear", "party", "rally")
private val postPackFields = recentOptional - "tacticalPlan" + listOf("spells", "bardicDice")

/** Private replay codec. An array edit keeps the unchanged prefix and replaces only its tail. */
internal object CampaignDelta {
    fun encode(before: CampaignSessionV2?, after: CampaignSessionV2): String {
        val start = CampaignCanonicalJson.canonical(campaignTree(before)) as ObjectNode
        val end = CampaignCanonicalJson.canonical(campaignTree(after)) as ObjectNode
        val delta = trialJson.createObjectNode().put(
            "format",
            1,
        ).put("from", CampaignCanonicalJson.hash(start)).put("to", CampaignCanonicalJson.hash(end))
        delta.put("worldMinute", after.minute)
        changes(start, end, emptyList(), delta.putArray("edits"))
        return delta.toString()
    }

    fun verifyHead(delta: String, state: CampaignSessionV2) {
        val entry = trialJson.readTree(delta)
        val tree = campaignTree(state)
        if (!matchesHash(entry.required("to").textValue(), tree) || !matchesTime(entry, state.minute)) {
            throw StorageFailure.Integrity("History and snapshot disagree")
        }
    }

    // Preserve the historical actor shape. A missing inactive clock is also the exact form in the event trail.
    fun encodeCurrent(state: CampaignSessionV2): String = snapshotTree(state).toString()

    fun decodeCurrent(payload: String): CampaignSessionV2 {
        val tree = trialJson.readValue(payload, ObjectNode::class.java)
        require(tree.has("rally") && tree.has("party"))
        if (listOf("pack", "replayGear", "training").none { tree.has(it) }) {
            require(postPackFields.none { tree.has(it) })
            return decodeHistory(tree)
        }
        for (name in recentOptional) {
            if (!tree.has(name)) tree.putNull(name)
        }
        if (!tree.has("bardicDice")) tree.putObject("bardicDice")
        if (!tree.has("spells")) tree.putObject("spells")
        return restoreCampaign(tree)
    }

    fun decodeHistory(tree: ObjectNode): CampaignSessionV2 {
        val complete = tree.deepCopy()
        for (name in nullableSections) {
            if (!complete.has(name)) complete.putNull(name)
        }
        if (!complete.has("bardicDice")) complete.putObject("bardicDice")
        if (!complete.has("spells")) complete.putObject("spells")
        if (!complete.has("training")) complete.putObject("training")
        return restoreCampaign(complete)
    }

    /** Complete optional historical fields only in the input copy used by the strict record decoder. */
    private fun restoreCampaign(complete: ObjectNode): CampaignSessionV2 {
        val party = complete.path("party")
        if (party is ObjectNode && !party.has("revisedDamageFrom")) party.putNull("revisedDamageFrom")
        complete.firstHitFields(encode = false)
        complete.completeRestWindow()
        complete.levelGainFields()
        complete.residentRoleFields(encode = false)
        complete.influenceFields(encode = false)
        complete.purchasePositions(encode = false)
        complete.sheetNames(encode = false)
        complete.rageClocks(encode = false)
        return trialJson.treeToValue(CampaignCanonicalJson.canonical(complete), CampaignSessionV2::class.java)
    }

    private fun changes(old: ObjectNode, new: ObjectNode, path: List<String>, edits: ArrayNode) {
        (old.fieldNames().asSequence() + new.fieldNames().asSequence()).distinct().forEach { name ->
            val left = old.get(name)
            val right = new.get(name)
            val at = path + name
            when {
                left == right -> Unit
                left is ObjectNode && right is ObjectNode -> changes(left, right, at, edits)
                left is ArrayNode && right is ArrayNode -> tail(left, right, edit(edits, at))
                right == null -> edit(edits, at).put("absent", true)
                else -> edit(edits, at).set<JsonNode>("value", right)
            }
        }
    }

    private fun edit(edits: ArrayNode, path: List<String>): ObjectNode =
        edits.addObject().also { it.set<JsonNode>("path", trialJson.valueToTree(path)) }

    private fun tail(old: ArrayNode, new: ArrayNode, edit: ObjectNode) {
        val limit = minOf(old.size(), new.size())
        val length = (0 until limit).firstOrNull { old[it] != new[it] } ?: limit
        val suffix = edit.put("keep", length).putArray("tail")
        for (index in length until new.size()) suffix.add(new[index])
    }

    fun apply(root: ObjectNode, encoded: String) {
        val delta = trialJson.readTree(encoded)
        require(delta.required("format").intValue() == 1)
        val from = delta.required("from").textValue()
        if (from != CampaignCanonicalJson.hash(root)) {
            val canonical = CampaignCanonicalJson.canonical(root) as ObjectNode
            require(from == CampaignCanonicalJson.hash(canonical))
            replaceWith(root, canonical)
        }
        val edits = delta.required("edits")
        require(edits.isArray)
        edits.forEach { replayEdit(root, it) }
        require(matchesHash(delta.required("to").textValue(), root))
        require(matchesTime(delta, root.required("minute").longValue()))
    }

    private fun matchesHash(expected: String, root: ObjectNode) = CampaignCanonicalJson.matchesHash(expected, root)

    private fun replaceWith(target: ObjectNode, source: ObjectNode) {
        target.removeAll()
        target.setAll<ObjectNode>(source)
    }

    private fun replayEdit(root: ObjectNode, edit: JsonNode) {
        val path = edit.required("path").map { requireNotNull(it.textValue()) }
        val parent = path.dropLast(1).fold(root) { node, key -> node.required(key) as ObjectNode }
        val name = path.last()
        when {
            edit.has("keep") -> {
                val array = parent.required(name) as ArrayNode
                val length = edit.required("keep").intValue()
                require(length in 0..array.size())
                while (array.size() > length) array.remove(array.size() - 1)
                array.addAll(edit.required("tail") as ArrayNode)
            }
            edit.path("absent").booleanValue() -> requireNotNull(parent.remove(name))
            else -> parent.set<JsonNode>(name, edit.required("value"))
        }
    }
}

private fun snapshotTree(state: CampaignSessionV2): ObjectNode = trialJson.valueToTree<ObjectNode>(state).apply {
    // The strict JVM record codec needs explicit null, but existing stored snapshots omit this key.
    if (state.pendingAddress == null) remove("pendingAddress")
    if (state.recovery == null) remove("recovery")
    if (state.sessionContext == null) remove("sessionContext")
    if (state.seatReplies == null) remove("seatReplies")
    // Keep old snapshots hash-identical. A first post-upgrade decision supplies a real index.
    val party = path("party")
    if (party is ObjectNode && party.path("revisedDamageFrom").isNull) party.remove("revisedDamageFrom")
    firstHitFields(encode = true)
    rageClocks(encode = true)
    residentRoleFields(encode = true)
}

// Optional fields added in v5 are absent from v4 history hashes. Keep the strict snapshot codec.
private fun campaignTree(state: CampaignSessionV2?): ObjectNode {
    if (state == null) return trialJson.createObjectNode()
    val tree = snapshotTree(state)
    nullableSections.forEach {
        if (tree.path(it).isNull) tree.remove(it)
    }
    if (state.bardicDice.isEmpty()) tree.remove("bardicDice")
    if (state.training.isEmpty()) tree.remove("training")
    if (state.spells.isEmpty()) tree.remove("spells")
    tree.influenceFields(encode = true)
    tree.purchasePositions(encode = true)
    tree.sheetNames(encode = true)
    return tree
}

private fun matchesTime(delta: JsonNode, minute: Long): Boolean {
    val value = delta.path("worldMinute")
    return value.isIntegralNumber && value.canConvertToLong() && value.longValue() == minute
}

// Older advancement receipts predate the feature marker. Decode them without
// changing their recorded skill bonuses or their canonical history hashes.
private fun ObjectNode.levelGainFields() {
    val growth = path("growth") as? ObjectNode ?: return
    for (name in listOf("priorSkills", "thirdWindow", "fourthWindow", "fifthWindow")) {
        if (!growth.has(name)) growth.putNull(name)
    }
    for (gains in listOf(growth.path("gains"), growth.path("priorSkills"))) {
        if (!gains.isObject) continue
        gains.forEach { it.completeLevelGain() }
    }
}

private fun JsonNode.completeLevelGain() {
    require(this is ObjectNode)
    if (!has("jackOfAllTrades")) putNull("jackOfAllTrades")
    if (!has("bardExpertise")) putNull("bardExpertise")
    if (!has("scholar")) putNull("scholar")
}

private fun ObjectNode.completeRestWindow() {
    val rest = path("rest") as? ObjectNode ?: return
    if (!rest.has("long")) rest.putNull("long")
}

/** Preserve old snapshot/hash bytes while completing only missing private replay fields for strict decoding. */
private fun ObjectNode.firstHitFields(encode: Boolean) {
    for (name in listOf("battle", "party")) {
        val journal = path(name) as? ObjectNode ?: continue
        if (encode && journal.path("firstHitFrom").isNull) journal.remove("firstHitFrom")
        if (!encode && !journal.has("firstHitFrom")) journal.putNull("firstHitFrom")
    }
}
