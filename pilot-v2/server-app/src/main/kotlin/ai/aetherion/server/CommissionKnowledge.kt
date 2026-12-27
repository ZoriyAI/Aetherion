package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode

internal data class PersonalWork(
    val person: String,
    val beneficiary: String,
    val work: String,
    val status: WorkStatus,
    val remainingMinutes: Long,
) {
    fun answer(): String {
        val detail = when (status) {
            WorkStatus.RUNNING -> "До окончания — $remainingMinutes мин."
            WorkStatus.DONE -> "Работа выполнена, помощь получена."
            WorkStatus.INTERRUPTED -> "Работа прервалась. Получатель недоступен."
        }
        return "$person — $work. Получатель — ${beneficiary.take(240)}. $detail"
    }
}

internal fun CampaignSessionV2.personalWork(): PersonalWork? {
    val book = commissions ?: return null
    val workers = providers()
    val order = book.orders.lastOrNull { workers.getValue(it.task.hire).entry.client == base.active } ?: return null
    val provider = workers.getValue(order.task.hire).entry
    return workDetail(order, provider)
}

internal fun CampaignSessionV2.workDetail(order: WorkOrder, provider: ServiceContact): PersonalWork {
    val status = commissions?.results?.get(order.key())?.status ?: WorkStatus.RUNNING
    val name = district(provider.place).resident(order.task.recipient)
    return PersonalWork(provider.terms.person, name, provider.terms.work, status, (order.due() - minute).coerceAtLeast(0))
}

internal fun CampaignSessionV2.workReceipt(): Map<String, Any> = personalWork()?.let {
    mapOf(
        "lastWork" to mapOf(
            "person" to it.person,
            "beneficiary" to it.beneficiary,
            "work" to it.work,
            "status" to it.status,
            "remainingMinutes" to it.remainingMinutes,
        ),
    )
}.orEmpty()

/** Keep only the latest receipt per resident at this site. There is no link to a speaker or provider in this projection. */
internal fun CampaignSessionV2.receivedHelp(): Map<ResidentKey, Long> {
    val book = commissions ?: return emptyMap()
    val workers = providers()
    val latest = mutableMapOf<ResidentKey, Long>()
    for (order in book.orders) {
        if (book.results[order.key()]?.status != WorkStatus.DONE) continue
        if (workers.getValue(order.task.hire).entry.place != here()) continue
        val key = order.task.recipient
        latest[key] = maxOf(latest[key] ?: 0, order.due())
    }
    return latest
}

internal fun CampaignSessionV2.includeHelp(tree: ObjectNode) {
    val known = receivedHelp()
    if (known.isEmpty()) return
    val facts = tree.putArray("localServices")
    val site = district()
    known.forEach { (key, time) -> facts.addObject().put("person", site.resident(key)).put("minute", time) }
}
