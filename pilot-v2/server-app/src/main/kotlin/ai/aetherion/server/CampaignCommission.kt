package ai.aetherion.server

internal val workDurations = setOf(1, 10, 30, 60)

internal enum class WorkStatus { RUNNING, DONE, INTERRUPTED }

@JvmRecord
internal data class WorkOffer(val hire: String, val recipient: ResidentKey, val minutes: Int) {
    init {
        require(minutes in workDurations)
    }

    fun view(game: CampaignSessionV2): Map<String, Any> {
        val contact = game.providers().getValue(hire).entry
        return mapOf(
            "kind" to ActivityKind.WORK,
            "hire" to hire,
            "person" to contact.terms.person,
            "work" to contact.terms.work,
            "recipient" to recipient.instance,
            "beneficiary" to game.district().resident(recipient),
            "words" to requireNotNull(game.base.pending).words,
            "minutes" to minutes,
        )
    }

    fun check(game: CampaignSessionV2) {
        val provider = game.availableWorkers().getValue(hire)
        require(provider.contract.remaining(game.minute) >= minutes)
        require(recipient in game.recipients())
    }
}

@JvmRecord
internal data class WorkOrder(val operation: String, val revision: Long, val task: WorkOffer, val minute: Long) {
    fun key() = "work:$operation"
    fun due() = Math.addExact(minute, task.minutes.toLong())
}

@JvmRecord
internal data class WorkResult(val revision: Long, val status: WorkStatus) {
    init {
        require(status != WorkStatus.RUNNING)
    }
}

@JvmRecord
internal data class CommissionBook(
    val pending: WorkOffer? = null,
    val orders: List<WorkOrder> = emptyList(),
    val results: Map<String, WorkResult> = emptyMap(),
) {
    fun clearOffer() = if (orders.isEmpty()) null else copy(pending = null)

    fun validate(game: CampaignSessionV2) {
        require(orders.isNotEmpty() || pending != null)
        require(orders.map { it.key() }.toSet().containsAll(results.keys))
        val contracts = game.providers()
        val previous = mutableMapOf<String, WorkOrder>()
        var lastRevision = 0L
        var start = 0L
        for (order in orders) {
            val provider = contracts.getValue(order.task.hire)
            require(order.revision in (maxOf(lastRevision, provider.contract.revision) + 1)..game.base.revision)
            require(order.operation == game.base.receipts[order.revision.toInt() - 1])
            require(order.minute in maxOf(start, provider.contract.minute)..game.minute)
            require(order.task.minutes <= provider.contract.remaining(order.minute))
            require(order.task.recipient in game.district(provider.entry.place).people.keys())
            previous.put(order.task.hire, order)?.let { earlier ->
                require(earlier.due() <= order.minute && results.getValue(earlier.key()).revision < order.revision)
            }
            checkResult(order, game)
            lastRevision = order.revision
            start = order.minute
        }
        pending?.check(game)
    }

    private fun checkResult(order: WorkOrder, game: CampaignSessionV2) {
        val result = results[order.key()]
        require((result != null) == (order.due() <= game.minute))
        if (result != null) require(result.revision in (order.revision + 1)..game.base.revision)
    }
}

internal data class Worker(val contract: Hire, val entry: ServiceContact)

internal fun CampaignSessionV2.providers(): Map<String, Worker> {
    val book = services ?: return emptyMap()
    return book.contracts.associate { "hire:" + it.operation to Worker(it, book.contacts.getValue(it.contact)) }
}

internal fun CampaignSessionV2.recipients() = residents.available().filterNot { residents.ambiguous(base.story.world, it) }

internal fun CampaignSessionV2.availableWorkers(): Map<String, Worker> {
    val work = commissions
    val busy = work?.orders.orEmpty().filterNot { it.key() in work?.results.orEmpty() }.map { it.task.hire }.toSet()
    return providers().filter { (id, worker) ->
        worker.entry.client == base.active && worker.entry.place == here() && worker.contract.remaining(minute) > 0 && id !in busy
    }
}

internal fun CampaignSessionV2.confirmWork(cmd: CampaignCommand): CampaignSessionV2 {
    cmd.fields("hire", "recipient", "minutes")
    val book = requireNotNull(commissions)
    val task = requireNotNull(book.pending)
    val choice = cmd.input.path("minutes")
    require(choice.isIntegralNumber && choice.canConvertToInt() && choice.intValue() == task.minutes)
    require(cmd.text("hire") == task.hire && cmd.text("recipient") == task.recipient.instance)
    require(cmd.seat == base.active && actor().canHandleGear())
    task.check(this)
    val order = WorkOrder(cmd.operation, cmd.expected + 1, task, minute)
    return copy(
        commissions = book.copy(pending = null, orders = book.orders + order),
        activity = null,
        base = base.copy(pending = null, lastRoll = null, answer = null),
    )
}

/** Only a real time crossing in a committing transition can create a result, even when the client is away. */
internal fun CampaignSessionV2.settleWork(revision: Long): CampaignSessionV2 {
    val book = commissions ?: return this
    val due = book.orders.filter { it.key() !in book.results && it.due() <= minute }
    if (due.isEmpty()) return this
    val workers = providers()
    val results = due.associate { order ->
        val site = district(workers.getValue(order.task.hire).entry.place)
        val received = order.task.recipient in site.people.available()
        order.key() to WorkResult(revision, if (received) WorkStatus.DONE else WorkStatus.INTERRUPTED)
    }
    return copy(commissions = book.copy(results = book.results + results))
}
