package ai.aetherion.server

private const val DAY_MINUTES = 1440L

/** SRD 5.2.1 p.102 minimum day wages. FAVOR is unpaid help, not a book tariff. */
internal enum class WorkRate(val cp: Long) { SKILLED(200), UNTRAINED(20), FAVOR(0) }

@JvmRecord
internal data class ServiceTerms(val person: String, val work: String, val asset: String, val rate: WorkRate) {
    init {
        person.publicLine(60)
        work.publicLine(120)
        require(asset.isEmpty() || rate != WorkRate.UNTRAINED)
        if (asset.isNotEmpty()) asset.publicLine(80)
    }

    fun mentionedIn(normalized: String): Boolean {
        val name = Regex.escape(SceneResidents.normalizeName(person))
        return Regex("(?<![\\p{L}\\p{N}_])$name(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE).containsMatchIn(normalized)
    }

    fun describe(): String {
        val tool = if (asset.isEmpty()) "" else " В собственности исполнителя — $asset."
        val cost = if (rate == WorkRate.FAVOR) "Без оплаты." else "Плата за сутки — " + rate.cp + " медных."
        return "$person — $work.$tool $cost"
    }
}

@JvmRecord
internal data class ServiceContact(
    val operation: String,
    val revision: Long,
    val client: String,
    val place: String,
    val witness: ResidentKey,
    val terms: ServiceTerms,
) {
    fun key() = "service:$operation"

    fun image() = mapOf(
        "client" to "hero:$client",
        "person" to terms.person,
        "work" to terms.work,
        "asset" to terms.asset,
        "rate" to terms.rate,
    )

    fun view(state: CampaignSessionV2): Map<String, Any> = mapOf(
        "kind" to ActivityKind.HIRE,
        "contact" to key(),
        "witness" to state.district(place).resident(witness),
        "person" to terms.person,
        "work" to terms.work,
        "asset" to terms.asset,
        "rate" to terms.rate,
        "priceCp" to terms.rate.cp,
    )

    fun affordable(state: CampaignSessionV2) = terms.rate.cp == 0L || (state.balance(client) ?: 0) >= terms.rate.cp
}

@JvmRecord
internal data class Hire(val operation: String, val revision: Long, val contact: String, val minute: Long) {
    fun remaining(now: Long) = (DAY_MINUTES - (now - minute)).coerceAtLeast(0)
}

internal fun Worker.summary(now: Long): String {
    val remaining = contract.remaining(now)
    val status = if (remaining == 0L) "Срок истёк." else "Осталось $remaining мин."
    return entry.terms.describe() + " По договору оплачено " + entry.terms.rate.cp + " медных. " + status
}

/** Only an immediate, identical request by the same seat may reopen the terms. No text duplication. */
@JvmRecord
internal data class DeclinedTerms(val contact: String, val cancelledBy: String, val requestDigest: String)

@JvmRecord
internal data class ServiceBook(
    val contacts: Map<String, ServiceContact> = emptyMap(),
    val contracts: List<Hire> = emptyList(),
    val pending: String? = null,
    val declined: DeclinedTerms? = null,
) {
    fun cancel(base: CampaignSessionV1, cmd: CampaignCommand): ServiceBook {
        val previous = pending?.let { DeclinedTerms(it, cmd.operation, base.lastDigest) }
        return copy(pending = null, declined = previous)
    }

    fun previous(base: CampaignSessionV1, cmd: CampaignCommand): String? {
        val prior = declined ?: return null
        if (prior.cancelledBy != base.receipts.last() || base.revision < 2) return null
        val original = cmd.copy(operation = base.receipts[base.receipts.lastIndex - 1], expected = base.revision - 2)
        return prior.contact.takeIf { original.digest() == prior.requestDigest }
    }

    fun quote() = contacts.getValue(requireNotNull(pending))

    fun active(key: String, now: Long) = contracts.lastOrNull { it.contact == key }?.remaining(now)?.let { it > 0 } == true

    fun spent(seat: String): Long = contracts.sumOf {
        val entry = contacts.getValue(it.contact)
        if (entry.client == seat) entry.terms.rate.cp else 0L
    }

    fun personal(seat: String) = contracts.filter { contacts.getValue(it.contact).client == seat }

    fun receipt(seat: String, now: Long): Map<String, Any> {
        val hire = personal(seat).lastOrNull() ?: return emptyMap()
        val terms = contacts.getValue(hire.contact).terms
        return mapOf(
            "lastHire" to mapOf(
                "person" to terms.person,
                "work" to terms.work,
                "priceCp" to terms.rate.cp,
                "remainingMinutes" to hire.remaining(now),
            ),
        )
    }

    fun validate(game: CampaignSessionV2) {
        require(contacts.isNotEmpty() && game.base.phase in setOf(CampaignPhase.PLAY, CampaignPhase.HANDOFF))
        contacts.forEach { (id, entry) ->
            require(id == entry.key() && entry.client in game.actors)
            require(entry.witness in game.district(entry.place).people.keys())
            require(game.receipt(entry.revision) == entry.operation)
        }
        validateContracts(game)
        validateOffer(game)
    }

    private fun validateOffer(game: CampaignSessionV2) {
        declined?.let {
            require(it.contact in contacts && it.cancelledBy in game.base.receipts && it.requestDigest.length == 64)
        }
        if (pending != null) {
            val entry = quote()
            require(entry.place == game.here() && entry.client == game.base.active && entry.witness in game.residents.available())
            require(!active(pending, game.minute) && entry.affordable(game))
        }
    }

    private fun validateContracts(game: CampaignSessionV2) {
        val previous = mutableMapOf<String, Hire>()
        var last = 0L
        var minute = 0L
        contracts.forEach {
            val entry = contacts.getValue(it.contact)
            require(it.revision > maxOf(last, entry.revision) && game.receipt(it.revision) == it.operation)
            require(it.minute in minute..game.minute && entry.affordableAfterDebit(game))
            require((previous.put(it.contact, it)?.remaining(it.minute) ?: 0) == 0L)
            last = it.revision
            minute = it.minute
        }
    }

    private fun ServiceContact.affordableAfterDebit(game: CampaignSessionV2) =
        terms.rate == WorkRate.FAVOR || client in game.market?.funds.orEmpty()

    private fun CampaignSessionV2.receipt(revision: Long): String {
        require(revision in 1..base.revision)
        return base.receipts[revision.toInt() - 1]
    }
}

internal fun CampaignSessionV2.balance(seat: String) = market?.balance(seat, basisOf(seat))?.let {
    Math.subtractExact(it, services?.spent(seat) ?: 0L).also { remaining -> require(remaining >= 0) }
}

internal fun CampaignSessionV2.confirmHire(cmd: CampaignCommand): CampaignSessionV2 {
    cmd.fields("contact", "priceCp")
    val book = requireNotNull(services)
    val entry = book.quote()
    val price = cmd.input.path("priceCp")
    require(cmd.text("contact") == entry.key() && cmd.seat == entry.client && cmd.seat == base.active)
    require(price.isIntegralNumber && price.canConvertToLong() && price.longValue() == entry.terms.rate.cp)
    require(actor().canHandleGear() && entry.affordable(this) && !book.active(entry.key(), minute))
    val hire = Hire(cmd.operation, cmd.expected + 1, entry.key(), minute)
    val next = book.copy(contracts = book.contracts + hire, pending = null)
    val answer = Narration(NarrationKind.ANSWER, Worker(hire, entry).summary(minute), "")
    return copy(base = base.copy(answer = answer, pending = null, lastRoll = null), activity = null, services = next)
}
