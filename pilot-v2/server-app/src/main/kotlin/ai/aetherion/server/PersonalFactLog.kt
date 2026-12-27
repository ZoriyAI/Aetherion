package ai.aetherion.server

internal fun CampaignSessionV2.myDeeds() = journey?.deeds.orEmpty().filter { base.story.history[it.position].hero.seat == base.active }

internal fun CampaignSessionV2.myPurchases() = market?.purchases.orEmpty().filter { it.buyer == base.active }

/** Merge only the acting hero's records. Receipt order survives a gift, travel and a new session. */
internal class PersonalFactLog(private val game: CampaignSessionV2) {
    fun view(requested: Int?): Map<String, Any> {
        val purchases = game.myPurchases().associateBy { it.instanceId.removePrefix("item:") }
        val deeds = game.myDeeds().associateBy { it.operation }
        val total = purchases.size + deeds.size
        if (total == 0 && requested == null) return emptyMap()
        val page = requested ?: 1
        val pages = (total + HISTORY_PAGE_SIZE - 1) / HISTORY_PAGE_SIZE
        require(page in 1..pages)
        val first = (page - 1) * HISTORY_PAGE_SIZE
        val entries = game.base.receipts.asReversed().asSequence()
            .filter { it in purchases || it in deeds }
            .drop(first).take(HISTORY_PAGE_SIZE)
            .mapIndexed { index, key ->
                val number = total - first - index
                purchases[key]?.let { receipt(it, number) } ?: aid(deeds.getValue(key), number)
            }.toList()
        require(entries.size == minOf(total - first, HISTORY_PAGE_SIZE))
        return mapOf("factLog" to mapOf("page" to page, "pages" to pages, "total" to total, "entries" to entries))
    }

    private fun receipt(sale: Purchase, number: Int): Map<String, Any> {
        val site = game.district(game.sellerSite(sale))
        return mapOf(
            "kind" to "PURCHASE",
            "number" to number,
            "person" to site.resident(sale.quote.seller),
            "place" to site.place,
            "weapon" to sale.quote.weapon,
            "priceCp" to sale.quote.priceCp,
        )
    }

    private fun aid(deed: DirectAid, number: Int): Map<String, Any> {
        val site = game.district(deed.place)
        return mapOf(
            "kind" to "AID",
            "number" to number,
            "person" to site.resident(deed.recipient),
            "place" to site.place,
            "words" to game.base.story.history[deed.position].hero.words,
        )
    }
}
