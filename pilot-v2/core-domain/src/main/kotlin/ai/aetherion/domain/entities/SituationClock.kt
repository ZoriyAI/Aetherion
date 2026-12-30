package ai.aetherion.domain

/** Keys belong to an accepted world revision. They are never display text. */
@JvmInline
value class ProcessId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 128 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class FactKey(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 128 && raw.none(Char::isISOControl))
    }
}

enum class ProcessKind { SCENE, TENSION, FACTION, LONG_TERM }

enum class ProcessStatus { ACTIVE, STOPPED, COMPLETED }

enum class Disclosure { HIDDEN, SIGN_ONLY, VISIBLE }

/** Scope + source identify where this observation happened and what caused it. */
data class SituationEvidence(val turn: TurnId, val scope: EntityId, val source: EntityId, val fact: FactKey)

data class ProcessMilestone(val at: Int, val fact: FactKey)

data class ProcessResult(val process: ProcessId, val cause: TurnId, val fact: FactKey)

data class ClockReading(val value: Int, val capacity: Int, val status: ProcessStatus) {
    init {
        require(capacity > 0 && value in 0..capacity)
        require((value == capacity) == (status == ProcessStatus.COMPLETED))
    }
}
