package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode

internal data class ServicePageRequest(val seat: String, val expected: Long, val page: Int) {
    init {
        require(seat.matches(Regex("p[1-4]")) && expected >= 0 && page > 0)
    }

    fun check(base: CampaignSessionV1) {
        if (base.phase != CampaignPhase.PLAY || seat != base.active || expected != base.revision) {
            throw StorageFailure.Conflict("Stale personal history")
        }
    }

    companion object {
        fun parse(body: ObjectNode, gameId: String?): ServicePageRequest? {
            if (!body.has("servicePage")) return null
            require(gameId != null && body.size() == 3)
            val expected = body.path("expected")
            val page = body.path("servicePage")
            require(expected.isIntegralNumber && expected.canConvertToLong())
            require(page.isIntegralNumber && page.canConvertToInt())
            return ServicePageRequest(requireNotNull(body.path("seat").textValue()), expected.longValue(), page.intValue())
        }
    }
}

private const val PAGE_SIZE = 6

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

    fun view(requested: Int?): Map<String, Any> {
        val total = contracts.size + jobs.size
        if (total == 0 && requested == null) return emptyMap()
        val page = requested ?: 1
        val pages = (total + PAGE_SIZE - 1) / PAGE_SIZE
        require(page in 1..pages)
        val sorted = (contracts.values.map { Record(it) } + jobs).sortedWith(
            compareByDescending<Record> { it.running }
                .thenBy { if (it.running) it.work?.due() else null }
                .thenBy { if (it.running) it.revision else -it.revision },
        )
        val first = (page - 1) * PAGE_SIZE
        val entries = sorted.subList(first, minOf(first + PAGE_SIZE, total)).map { it.view(game) }
        val log = mapOf("total" to total, "running" to jobs.count { it.running }, "page" to page, "pages" to pages, "entries" to entries)
        return mapOf("serviceLog" to log)
    }

    fun answer(line: HeroLine, work: Boolean): String {
        val normalized = SceneResidents.normalizeName(line.words)
        val named = contracts.values.filter { it.worker.entry.terms.mentionedIn(normalized) }
        val records = if (work) jobs else contracts.values.map { Record(it) }
        val matches = if (named.isEmpty()) records else records.filter { it.hire in named }
        val only = matches.singleOrNull()
        if (only != null && !SceneResidents.hasExclusion(normalized)) {
            val hire = only.hire.worker
            return if (only.work == null) hire.summary(game.minute) else game.workDetail(only.work, hire.entry).answer()
        }
        val count = if (work) {
            "Ваших поручений — ${jobs.size}, в работе — ${jobs.count {
                it.running
            }}."
        } else {
            "Ваших договоров — ${contracts.size}."
        }
        return "$count Уточните исполнителя или откройте личные записи."
    }
}
