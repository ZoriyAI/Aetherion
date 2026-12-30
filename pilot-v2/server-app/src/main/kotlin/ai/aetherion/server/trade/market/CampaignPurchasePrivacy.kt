package ai.aetherion.server

import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignTransaction
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** Restore only missing legacy purchase identities. Public projections never inspect narration text. */
internal object CampaignPurchasePrivacy {
    fun restore(storage: CampaignTransaction, id: CampaignId, game: CampaignSessionV2): CampaignSessionV2 {
        val ledger = game.market ?: return game
        if (ledger.purchases.none { it.position == null } || ledger.privateHistoryBefore != null) return game
        val revisions = game.base.receipts.withIndex().associate { it.value to it.index + 1L }
        val purchases = ledger.purchases.map { sale ->
            if (sale.position != null) {
                sale
            } else {
                val operation = sale.instanceId.removePrefix("item:")
                val revision = revisions[operation]
                val event = revision?.let { storage.history(id, it - 1, it).singleOrNull() }
                val position = event?.takeIf {
                    it.operation == operation && it.verb == CampaignVerb.CONFIRM.name && it.seat == sale.buyer
                }?.let { position(it.delta, sale, game) }
                sale.copy(position = position)
            }
        }
        val limit = game.base.story.history.size.takeIf { purchases.any { it.position == null } }
        return game.copy(market = ledger.copy(purchases = purchases, privateHistoryBefore = limit))
    }

    private fun position(delta: String, sale: Purchase, game: CampaignSessionV2): Int? {
        val (position, evidence) = historyTail(delta) ?: return null
        val entry = game.base.story.history.getOrNull(position) ?: return null
        if (entry.hero.seat != sale.buyer || entry.hero.kind != MoveKind.FREE) return null
        if (trialJson.valueToTree<JsonNode>(entry) != evidence) return null
        return position
    }

    private fun historyTail(delta: String): Pair<Int, JsonNode>? {
        val edits = trialJson.readTree(delta).path("edits")
        val edit = edits.singleOrNull { change ->
            change.path("path").map { it.textValue() } == listOf("base", "story", "history")
        } ?: return null
        val keep = edit.path("keep")
        val tail = edit.path("tail")
        if (!keep.isIntegralNumber || !keep.canConvertToInt() || !tail.isArray || tail.size() != 1) return null
        return keep.intValue() to tail.single()
    }
}

/** Missing legacy positions stay unknown; null must not change pre-ADR-0076 history hashes. */
internal fun ObjectNode.purchasePositions(encode: Boolean) {
    val market = get("market") as? ObjectNode ?: return
    market.optionalPurchaseField("privateHistoryBefore", encode)
    market.path("purchases").forEach { (it as ObjectNode).optionalPurchaseField("position", encode) }
}

private fun ObjectNode.optionalPurchaseField(name: String, encode: Boolean) {
    if (encode) {
        if (path(name).isNull) remove(name)
    } else if (!has(name)) {
        putNull(name)
    }
}

/** The same public history boundary protects the phone, narrator and older episode recall. */
internal fun CampaignSessionV2.withPublicHistory(omitRemarks: Boolean = false): CampaignSessionV2 {
    val hidden = if (omitRemarks) privateStoryPositions() + remarks.orEmpty().map { it.position } else privateStoryPositions()
    if (hidden.isEmpty()) return this
    val story = base.story.copy(history = base.story.history.filterIndexed { index, _ -> index !in hidden })
    return copy(base = base.copy(story = story))
}

private fun CampaignSessionV2.privateAidPositions() = journey?.deeds.orEmpty().map { it.position }.toSet()

/** Legacy purchases have no exact position: never guess their source from narration or player words. */
internal fun CampaignSessionV2.privateStoryPositions(): Set<Int> {
    val purchases = market?.purchases.orEmpty()
    val unresolved = purchases.filter { it.position == null }.map { it.buyer }.toSet()
    val known = privateAidPositions() + purchases.mapNotNull { it.position }
    if (unresolved.isEmpty()) return known
    val before = market?.privateHistoryBefore ?: base.story.history.size
    return known + (0 until before).filter {
        val line = base.story.history[it].hero
        line.kind == MoveKind.FREE && line.seat in unresolved
    }
}
