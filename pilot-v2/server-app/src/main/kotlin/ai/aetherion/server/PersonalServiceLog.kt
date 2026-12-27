package ai.aetherion.server

private data class NumberedHire(val number: Int, val worker: Worker)

private data class Record(val hire: NumberedHire, val work: WorkOrder? = null, val status: WorkStatus? = null) {
    val running get() = status == WorkStatus.RUNNING
    val revision get() = work?.revision ?: hire.worker.contract.revision

    fun view(game: CampaignSessionV2) = buildMap<String, Any> {
        val entry = hire.worker.entry
        val site = game.district(entry.place)
        put("number", hire.number)
        put("person", entry.terms.person)
        put("work", entry.terms.work)
        put("place", site.place)
        if (work == null) {
            put("kind", "HIRE")
            put("minute", hire.worker.contract.minute)
            put("priceCp", entry.terms.rate.cp)
            put("remainingMinutes", hire.worker.contract.remaining(game.minute))
        } else {
            put("kind", "WORK")
            put("minute", work.minute)
            put("beneficiary", site.resident(work.task.recipient))
            put("minutes", work.task.minutes)
            put("status", requireNotNull(status))
            put("remainingMinutes", (work.due() - game.minute).coerceAtLeast(0))
        }
    }
}

/** Filter first. Neither document numbers nor counts depend on another player's ledger. */
internal class PersonalServiceLog(private val game: CampaignSessionV2) {
    private val contracts = game.providers().filterValues { it.entry.client == game.base.active }
        .entries.mapIndexed { index, (key, worker) -> key to NumberedHire(index + 1, worker) }.toMap()
    private val jobs = game.commissions?.orders.orEmpty().mapNotNull { order ->
        val hire = contracts[order.task.hire] ?: return@mapNotNull null
        Record(hire, order, game.commissions?.results?.get(order.key())?.status ?: WorkStatus.RUNNING)
    }

    private val active = contracts.values.filter { it.worker.contract.remaining(game.minute) > 0L }

    fun view(request: PersonalPageRequest?): Map<String, Any> = buildMap {
        val sorted = (contracts.values.map { Record(it) } + jobs).sortedWith(
            compareByDescending<Record> { it.running }
                .thenBy { if (it.running) it.work?.due() else null }
                .thenBy { if (it.running) it.revision else -it.revision },
        )
        page(sorted, request?.forLog(PersonalLog.SERVICE))?.let {
            put("serviceLog", it + ("running" to jobs.count { job -> job.running }))
        }
        page(active.map { Record(it) }, request?.forLog(PersonalLog.ACTIVE))?.let { put("activeLog", it) }
    }

    private fun page(rows: List<Record>, requested: Int?): Map<String, Any>? {
        if (rows.isEmpty() && requested == null) return null
        val page = requested ?: 1
        val pages = (rows.size + HISTORY_PAGE_SIZE - 1) / HISTORY_PAGE_SIZE
        require(page in 1..pages)
        val first = (page - 1) * HISTORY_PAGE_SIZE
        val entries = rows.subList(first, minOf(first + HISTORY_PAGE_SIZE, rows.size)).map { it.view(game) }
        return mapOf("total" to rows.size, "page" to page, "pages" to pages, "entries" to entries)
    }

    fun answer(line: HeroLine, work: Boolean): String {
        val normalized = SceneResidents.normalizeName(line.words)
        val named = contracts.values.filter { it.worker.entry.terms.mentionedIn(normalized) }
        val records = if (work) jobs else contracts.values.map { Record(it) }
        val matches = if (named.isEmpty()) records else records.filter { it.hire in named }
        val only = matches.singleOrNull()
        if (SceneResidents.hasExclusion(normalized)) return clarify(work)
        if (only != null) {
            val hire = only.hire.worker
            return if (only.work == null) hire.summary(game.minute) else game.workDetail(only.work, hire.entry).answer()
        }
        return if (!work && named.isEmpty()) activeContracts() else clarify(work)
    }

    private fun clarify(work: Boolean): String {
        val count = if (work) {
            "Ваших поручений — ${jobs.size}, в работе — ${jobs.count {
                it.running
            }}."
        } else {
            "Ваших договоров — ${contracts.size}."
        }
        return "$count Уточните исполнителя или откройте личные записи."
    }

    private fun activeContracts(): String {
        val count = "Ваших договоров — ${contracts.size}. Действующих — ${active.size}."
        if (active.isEmpty()) return count
        val entries = active.take(HISTORY_PAGE_SIZE).joinToString(", ") { "№${it.number} — ${it.worker.entry.terms.person}" }
        val rest = active.size - HISTORY_PAGE_SIZE
        val more = if (rest > 0) " Ещё $rest в разделе «Действующие договоры»." else ""
        return "$count $entries.$more"
    }
}
