package ai.aetherion.server

/** A GM can offer one existing resident's spare weapon. Only acceptance creates a purchased instance. */
@JvmRecord
internal data class SaleQuote(val seller: ResidentKey, val weapon: String, val priceCp: Long) {
    init {
        require(priceCp > 0)
    }

    fun view(state: CampaignSessionV2): Map<String, Any> = mapOf(
        "kind" to ActivityKind.BUY,
        "person" to state.residents.person(seller, state.base.story.world),
        "seller" to seller.instance,
        "weapon" to weapon,
        "priceCp" to priceCp,
    )

    fun confirm(cmd: CampaignCommand) {
        cmd.fields("seller", "weapon", "priceCp")
        require(cmd.text("seller") == seller.instance && cmd.text("weapon") == weapon)
        val cost = cmd.input.path("priceCp")
        require(cost.isIntegralNumber && cost.canConvertToLong() && cost.longValue() == priceCp)
    }
}

@JvmRecord
internal data class Purchase(val quote: SaleQuote, val buyer: String, val instanceId: String, val position: Int? = null)

@JvmRecord
internal data class CampaignMarket(
    val funds: Map<String, StartingFunds>,
    val purchases: List<Purchase>,
    val quote: SaleQuote?,
    val privateHistoryBefore: Int? = null,
) {
    fun balance(seat: String, basis: ClassBasis): Long? {
        val initial = funds[seat]?.amount(basis) ?: return null
        return purchases.filter { it.buyer == seat }.fold(initial) { cp, sale ->
            Math.subtractExact(cp, sale.quote.priceCp).also { require(it >= 0) }
        }
    }

    fun sold(state: CampaignSessionV2, seller: ResidentKey, weapon: String) =
        purchases.any { state.sellerSite(it) == state.here() && it.quote.seller == seller && it.quote.weapon == weapon }

    fun validate(state: CampaignSessionV2, weapons: CampaignWeapons) {
        require(funds.isNotEmpty() && state.actors.keys.containsAll(funds.keys))
        require(privateHistoryBefore == null || privateHistoryBefore in 0..state.base.story.history.size)
        funds.forEach { (seat, source) ->
            val sheet = state.base.sheets.getValue(seat)
            require(!source.classGold || sheet.armor == null && !sheet.shield)
            state.balance(seat)
        }
        validatePurchases(state, weapons)
        quote?.let {
            require(state.base.active in funds && it.seller in state.residents.available())
            require(it.priceCp == weapons.price(it.weapon) && !sold(state, it.seller, it.weapon))
        }
    }
    private fun validatePurchases(state: CampaignSessionV2, weapons: CampaignWeapons) {
        require(purchases.distinctBy { it.instanceId }.size == purchases.size)
        require(purchases.distinctBy { state.sellerId(it) to it.quote.weapon }.size == purchases.size)
        val positions = purchases.mapNotNull { it.position }
        require(positions.distinct().size == positions.size)
        val items = state.equipped.values + state.pack?.stowed.orEmpty()
        purchases.forEach { sale ->
            val item = requireNotNull(items.singleOrNull { it.instanceId == sale.instanceId })
            require(item.id == sale.quote.weapon && sale.buyer in funds)
            require((state.pack?.origins?.get(item.instanceId) ?: item.owner) == sale.buyer)
            require(sale.quote.seller in state.district(state.sellerSite(sale)).people.keys())
            require(sale.quote.priceCp == weapons.price(sale.quote.weapon))
            sale.position?.let { position ->
                val history = state.base.story.history
                require(position in history.indices && position !in state.journey?.deeds.orEmpty().map { it.position })
                require(history[position].hero.seat == sale.buyer && history[position].hero.kind == MoveKind.FREE)
            }
        }
    }
}

internal fun CampaignSessionV2.basisOf(seat: String) = base.story.group.heroes.single { it.seat == seat }.basis

internal fun CampaignSessionV2.confirmPurchase(cmd: CampaignCommand, weapons: CampaignWeapons): CampaignSessionV2 {
    val ledger = requireNotNull(market)
    val quote = requireNotNull(ledger.quote)
    quote.confirm(cmd)
    require(actor().canHandleGear() && cmd.seat == base.active && quote.seller in residents.available())
    require(!ledger.sold(this, quote.seller, quote.weapon) && weapons.price(quote.weapon) == quote.priceCp)
    require(requireNotNull(balance(cmd.seat)) >= quote.priceCp)
    val item = HeldWeapon(cmd.seat, "item:" + cmd.operation, quote.weapon, "STR")
    val contents = pack ?: CampaignPack()
    val purchase = Purchase(quote, cmd.seat, item.instanceId, base.story.history.size)
    val next = record(requireNotNull(base.pending), "Покупка состоялась.", "Покупатель убрал оружие в поклажу.")
    return copy(
        base = next,
        activity = null,
        pack = contents.copy(stowed = contents.stowed + item),
        journey = journey?.recordShop(item.instanceId),
        market = ledger.copy(purchases = ledger.purchases + purchase, quote = null),
    )
}

internal fun CampaignSessionV2.marketOptions(weapons: CampaignWeapons): Map<String, List<String>> {
    val ledger = market ?: return emptyMap()
    if (base.active !in ledger.funds) return emptyMap()
    return buildMap {
        for (resident in residents.available()) {
            val available = weapons.forSale().filterNot { ledger.sold(this@marketOptions, resident, it) }
            if (available.isNotEmpty()) put("BUY_" + resident.name, available)
        }
    }
}

internal fun CampaignSessionV2.offerPurchase(line: HeroLine, seller: ResidentKey, id: String, weapons: CampaignWeapons): CampaignSessionV2 {
    val ledger = requireNotNull(market)
    require(id in marketOptions(weapons)["BUY_" + seller.name].orEmpty())
    val quote = SaleQuote(seller, id, weapons.price(id))
    return copy(
        base = base.copy(answer = null, pending = line, lastRoll = null),
        activity = ActivityKind.BUY,
        market = ledger.copy(quote = quote),
    )
}
