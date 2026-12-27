package ai.aetherion.server

private const val NEWS_WINDOW = 72L * 60

@JvmRecord
internal data class PastAccount(val witness: ResidentKey, val hours: Int, val account: String) {
    init {
        require(hours in 1..72)
        account.publicLine(220)
    }
}

internal enum class ReportSource { BEFORE, RETURN }

@JvmRecord
internal data class PlaceReport(
    val operation: String,
    val revision: Long,
    val place: String,
    val witness: ResidentKey,
    val minute: Long,
    val source: ReportSource,
    val account: String,
    val opportunity: String,
) {
    init {
        account.publicLine(220)
        if (source == ReportSource.BEFORE) require(opportunity.isEmpty()) else opportunity.publicLine(160)
    }

    fun key() = "report:$operation"

    fun image() = mapOf("place" to place, "minute" to minute, "source" to source, "account" to account, "opportunity" to opportunity)
}

@JvmRecord
internal data class Hearing(
    val operation: String,
    val revision: Long,
    val witness: ResidentKey,
    val place: String,
    val reports: List<String>,
)

/** Prehistory stays private even when it is older than the bounded question window. */
@JvmRecord
internal data class PlaceHistory(
    val draft: PastAccount? = null,
    val previous: List<PastAccount?> = emptyList(),
    val departingDraft: PastAccount? = null,
    val departed: Map<String, Long> = emptyMap(),
    val reports: List<PlaceReport> = emptyList(),
    val hearings: List<Hearing> = emptyList(),
) {
    fun establish(place: String, now: Long, fact: PastAccount?, cmd: CampaignCommand): PlaceHistory {
        val canonical = copy(draft = null, previous = emptyList(), departingDraft = null)
        if (fact == null) return canonical
        val recent = PlaceReport(
            cmd.operation,
            cmd.expected + 1,
            place,
            fact.witness,
            now - fact.hours * 60L,
            ReportSource.BEFORE,
            fact.account,
            "",
        )
        return canonical.copy(reports = reports + recent)
    }

    fun publicChange(place: String) = reports.lastOrNull { it.place == place && it.source == ReportSource.RETURN }

    fun known(place: String, witness: ResidentKey, now: Long) =
        reports.filter { it.place == place && it.witness == witness && it.minute in (now - NEWS_WINDOW)..now }.takeLast(2)

    fun validate(game: CampaignSessionV2) {
        val base = game.base
        require(previous.size == base.previous.size)
        if (base.phase == CampaignPhase.DRAFT) {
            validateDraft(game)
            return
        }
        require(base.phase != CampaignPhase.REJECTED && draft == null)
        departingDraft?.let { require(it.witness in requireNotNull(game.journey?.walk?.draft).people.keys()) }
        require(departed.all { (id, at) -> id in game.journey?.away.orEmpty() && at in 0..game.minute })
        validateReports(game)
        validateHearings(game)
    }

    private fun validateDraft(game: CampaignSessionV2) {
        require(reports.isEmpty() && hearings.isEmpty() && departed.isEmpty() && departingDraft == null)
        draft?.let { require(it.witness in game.residents.keys()) }
        previous.forEachIndexed { index, prior ->
            if (prior != null) require(prior.witness.ordinal <= game.residents.previous[index].size)
        }
    }

    private fun validateReports(game: CampaignSessionV2) {
        require(reports.zipWithNext().all { (a, b) -> a.revision < b.revision })
        val established = mutableSetOf<String>()
        reports.forEach { report ->
            require(game.matchesReceipt(report.operation, report.revision))
            require(report.witness in game.district(report.place).people.keys())
            require(report.minute in -NEWS_WINDOW..game.minute)
            if (report.source == ReportSource.BEFORE) require(established.add(report.place))
            if (report.source == ReportSource.RETURN) require(report.minute >= 0)
        }
    }

    private fun validateHearings(game: CampaignSessionV2) {
        val known = reports.associateBy { it.key() }
        require(hearings.zipWithNext().all { (a, b) -> a.revision < b.revision })
        hearings.forEach { hearing ->
            require(game.matchesReceipt(hearing.operation, hearing.revision))
            require(hearing.witness in game.district(hearing.place).people.keys())
            require(hearing.reports.size <= 2 && hearing.reports.distinct() == hearing.reports)
            for (key in hearing.reports) {
                val report = requireNotNull(known[key])
                require(report.witness == hearing.witness && report.place == hearing.place && report.revision < hearing.revision)
            }
        }
    }
}

private fun CampaignSessionV2.matchesReceipt(operation: String, revision: Long) =
    revision in 1..base.revision && base.receipts[revision.toInt() - 1] == operation
