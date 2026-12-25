package ai.aetherion.observer

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ClockReading
import ai.aetherion.domain.Disclosure

/** Only the sign itself may be shown to a partial observer. No keys, capacity or future facts. */
sealed interface ProcessView {
    data object Sign : ProcessView
    data class Known(val reading: ClockReading) : ProcessView
}

/** A personal discovery must not upgrade the shared display or another player's view. */
class ProcessProjection(private val shared: Disclosure, discoveries: Map<ActorId, Disclosure>) {
    private val discoveries = buildMap { putAll(discoveries) }

    fun project(reading: ClockReading, observer: ActorId?): ProcessView? {
        val access = observer?.let { discoveries[it] }
        return when {
            shared == Disclosure.VISIBLE || access == Disclosure.VISIBLE -> ProcessView.Known(reading)
            shared == Disclosure.SIGN_ONLY || access == Disclosure.SIGN_ONLY -> ProcessView.Sign
            else -> null
        }
    }
}
