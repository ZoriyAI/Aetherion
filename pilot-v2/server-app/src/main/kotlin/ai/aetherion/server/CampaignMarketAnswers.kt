package ai.aetherion.server

/** A price and a completed personal purchase are different evidence. Neither establishes available stock. */
internal class CampaignMarketAnswers(private val state: CampaignSessionV2, private val engine: CampaignBattle) {
    private val seat = state.base.active
    private val purchases = state.market?.purchases.orEmpty().filter { it.buyer == seat }.groupBy { it.quote.weapon }

    fun topics(): Map<String, String> {
        if (state.market?.funds?.containsKey(seat) != true) return emptyMap()
        return buildMap {
            for (id in engine.weapons.forSale()) {
                val name = engine.weaponLabel(id)
                put("PRICE:$id", name)
                if (id in purchases) put("RECEIPT:$id", name)
            }
        }
    }

    fun answer(raw: String): Narration {
        val response = decodeStory(raw, SceneOffer::class.java)
        require(response.development.isEmpty())
        val text = if (response.kind == "ANSWER") {
            if (state.market != null && monetaryTerms(response.reply).isNotEmpty()) {
                "Уточните, о какой вещи и какой сделке вы спрашиваете."
            } else {
                response.reply
            }
        } else {
            val label = requireNotNull(topics()[response.kind])
            val id = response.kind.substringAfter(':')
            if (response.kind.startsWith("PRICE:")) {
                "$label — ${coins(engine.weapons.price(id))} по каталогу. Наличие нужно уточнить у продавца."
            } else {
                receipt(id, label)
            }
        }
        return Narration(NarrationKind.ANSWER, text, "")
    }

    private fun receipt(id: String, name: String): String {
        val entries = requireNotNull(purchases[id]).map {
            val seller = state.residents.person(it.quote.seller, state.base.story.world)
            "Продавец — ${seller.take(90)}. Уплачено ${coins(it.quote.priceCp)}."
        }
        return "Ваши покупки · $name. " + entries.joinToString(" ")
    }

    private fun coins(cp: Long) = if (cp % 100L == 0L) "$cp медных монет (${cp / 100L} зм)" else "$cp медных монет"
}
