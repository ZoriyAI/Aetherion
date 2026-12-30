package ai.aetherion.server

/** A price and a completed personal purchase are different evidence. Neither establishes available stock. */
internal class CampaignMarketAnswers(private val state: CampaignSessionV2, private val engine: CampaignBattle) {
    private val purchases = state.myPurchases().groupBy { it.quote.weapon }

    fun topics(): Map<String, String> {
        if (state.market?.funds?.containsKey(state.base.active) != true) return emptyMap()
        return buildMap {
            for (id in engine.weapons.forSale()) {
                val name = engine.weaponLabel(id)
                put("PRICE:$id", name)
                if (id in purchases) put("RECEIPT:$id", name)
            }
        }
    }

    fun answer(response: SceneOffer, line: HeroLine): Narration {
        require(response.development.isEmpty())
        val memory = AidMemory(state, engine, line).answer(response.kind)
        val text = if (memory != null) {
            memory
        } else if (response.kind == "ANSWER") {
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
        val purchasesOfKind = requireNotNull(purchases[id])
        val entries = purchasesOfKind.map {
            val district = state.district(state.sellerSite(it))
            val seller = district.resident(it.quote.seller)
            "${district.place.take(48)}. Продавец — ${seller.take(60)}. Уплачено ${coins(it.quote.priceCp)}."
        }
        val details = "Ваши покупки · $name. " + entries.joinToString(" ")
        return if (details.length <= 600) {
            details
        } else {
            "$name. Покупок — ${entries.size}. Все продавцы и суммы в разделе «Мои покупки и помощь»."
        }
    }

    private fun coins(cp: Long) = if (cp % 100L == 0L) "$cp медных монет (${cp / 100L} зм)" else "$cp медных монет"
}
