package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.TravelPace

/** A rejected clock settlement has a fixed diagnostic code and preserves the pending final vote. */
internal class TravelClockOverflow(cause: ArithmeticException) : RuntimeException(cause)

/** Whole-minute campaign clock plus the exact unspent subminute portion of completed local legs. */
@JvmRecord
internal data class TravelArrivalClock(val minute: Long, val seconds: Int)

/** [WalkChoice.durationSeconds] owns leg duration; settle its seconds with prior carry exactly once. */
internal fun CampaignSessionV2.travelClock(road: CampaignJourney, choice: WalkChoice): TravelArrivalClock {
    val seconds = Math.addExact(road.secondsCarry, choice.durationSeconds())
    val after = try {
        Math.addExact(minute, seconds / 60L)
    } catch (failure: ArithmeticException) {
        throw StorageFailure.Unavailable("Travel clock cannot advance", TravelClockOverflow(failure))
    }
    return TravelArrivalClock(after, seconds % 60)
}

/** Presentation uses the accepted world's language, never the words used to request movement. */
internal fun CampaignSessionV2.walkCancelled(): Narration {
    val reply = if (base.story.group.worldTerms?.locale == "EN") {
        "The party stayed here. Time did not change."
    } else {
        "Группа осталась на месте. Время не изменилось."
    }
    return Narration(NarrationKind.ANSWER, reply, "")
}

/** A return preserves authored place names and does not regenerate an already known location. */
internal fun CampaignSessionV2.walkReturned(): String = if (base.story.group.worldTerms?.locale == "EN") {
    "The party returned to a familiar place."
} else {
    "Группа вернулась в знакомое место."
}

/** Receipt describes this leg's exact duration, not the accumulated whole-minute clock increment. */
internal fun CampaignSessionV2.walkReceipt(place: String, choice: WalkChoice): String {
    val seconds = choice.durationSeconds()
    val name = place.take(510).trimEnd('.')
    val english = base.story.group.worldTerms?.locale == "EN"
    val pace = choice.pace.displayName(english)
    val remainder = seconds % 60
    return if (english) {
        val duration = "${seconds / 60} min" + if (remainder == 0) "." else " $remainder sec."
        "$name. The journey took $duration Pace: $pace."
    } else {
        val duration = "${seconds / 60} мин." + if (remainder == 0) "" else " $remainder сек."
        "$name. Путь занял $duration Темп — $pace."
    }
}

/** World presentation labels do not participate in speed selection or check resolution. */
private fun TravelPace.displayName(english: Boolean): String = when (this) {
    TravelPace.SLOW -> if (english) "slow" else "медленный"
    TravelPace.NORMAL -> if (english) "normal" else "обычный"
    TravelPace.FAST -> if (english) "fast" else "быстрый"
}
