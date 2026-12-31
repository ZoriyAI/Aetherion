package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode

internal const val HISTORY_PAGE_SIZE = 6

internal enum class PersonalLog(val field: String) {
    SERVICE("servicePage"),
    FACT("factPage"),
    ACTIVE("activePage"),
    CHRONICLE("chroniclePage"),
}

internal data class PersonalPageRequest(val seat: String, val expected: Long, val log: PersonalLog, val page: Int) {
    init {
        require(seat.matches(Regex("p[1-4]")) && expected >= 0 && page > 0)
    }

    fun check(base: CampaignSessionV1) {
        if (base.phase != CampaignPhase.PLAY || seat != base.active || expected != base.revision) {
            throw StorageFailure.Conflict("Stale personal history")
        }
    }

    fun forLog(requested: PersonalLog): Int? = page.takeIf { log == requested }

    companion object {
        fun parse(body: ObjectNode, gameId: String?): PersonalPageRequest? {
            val log = PersonalLog.entries.firstOrNull { body.has(it.field) } ?: return null
            require(gameId != null && body.size() == 3)
            val expected = body.path("expected")
            val page = body.path(log.field)
            require(expected.isIntegralNumber && expected.canConvertToLong())
            require(page.isIntegralNumber && page.canConvertToInt())
            return PersonalPageRequest(requireNotNull(body.path("seat").textValue()), expected.longValue(), log, page.intValue())
        }
    }
}
