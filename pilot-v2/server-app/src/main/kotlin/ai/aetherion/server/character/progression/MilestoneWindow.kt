package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole

/**
 * A shared achievement window over canonical [CampaignSessionV2] history positions, independent of each seat's HP choice.
 * [validate] keeps later evidence strictly after the first achievement, preventing the same event from funding both levels.
 */
@JvmRecord
internal data class MilestoneWindow(val pending: List<Int> = emptyList(), val evidence: Int? = null) {
    fun positions(): List<Int> = pending + listOfNotNull(evidence)

    fun validate(first: Int) {
        require(pending == pending.distinct().sorted())
        require(evidence == null || pending.isEmpty())
        require(positions().all { it > first })
    }

    /**
     * Sends only public outcomes with batch-local IDs; the selected ID is resolved back to its canonical position here.
     * Zero consumes the reviewed batch without an award. Invalid model output returns no replacement window.
     */
    fun review(game: CampaignSessionV2, director: StoryPort): MilestoneWindow {
        require(evidence == null && pending.isNotEmpty())
        val window = pending.take(8)
        val events = window.mapIndexed { index, position ->
            val public = game.base.story.history[position].gm
            mapOf("id" to index + 1, "reply" to public.reply, "development" to public.development)
        }
        val raw = director.propose(StoryRole.ADVANCEMENT, trialJson.writeValueAsString(mapOf("events" to events)))
        val selected = modelOutput {
            require(raw.length in 2..256)
            val result = trialJson.readTree(raw)
            require(result.isObject && result.size() == 1)
            val value = result.path("event")
            require(value.isIntegralNumber && value.canConvertToInt() && value.intValue() in 0..window.size)
            value.intValue()
        }
        if (selected == 0) return copy(pending = pending.drop(window.size))
        return copy(pending = emptyList(), evidence = window[selected - 1])
    }
}
