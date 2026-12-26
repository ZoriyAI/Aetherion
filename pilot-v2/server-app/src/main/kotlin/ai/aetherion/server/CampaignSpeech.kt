package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignId
import ai.aetherion.rules.HeroArmorTable
import com.fasterxml.jackson.databind.node.ObjectNode

internal fun CampaignCommand.line(): HeroLine {
    fields("line", "confirmed")
    val line = trialJson.treeToValue(input.get("line"), HeroLine::class.java)
    require(input.path("confirmed").isBoolean && (line.kind == MoveKind.QUESTION || input.path("confirmed").booleanValue()))
    require(line.seat == seat)
    return line
}

@JvmRecord
internal data class SceneOffer(val kind: String, val reply: String, val development: String)

internal class CampaignSpeech(private val director: StoryPort, private val recall: EpisodeRecall?, private val table: HeroArmorTable) {
    fun propose(id: CampaignId, state: CampaignSessionV2, line: HeroLine): CampaignSessionV2 {
        val base = state.base
        require(base.plan == null || line.kind == MoveKind.QUESTION)
        val actor = state.actors[base.active]
        if (line.kind != MoveKind.QUESTION && actor != null) {
            require(actor.currentHp > 0 && !actor.toCombatant(state.sheet(table)).unableToAct)
        }
        val journal = base.story.history.dropLast(6)
        val recalled = try {
            recall?.search(id, line, journal).orEmpty().filter { it in journal }.take(2)
        } catch (_: Exception) {
            emptyList()
        }
        val allowed = available(state, line)
        val tree = trialJson.readTree(base.story.context(line, recalled)) as ObjectNode
        if (allowed.isNotEmpty()) tree.putArray("activities").addAll(allowed.map { trialJson.nodeFactory.textNode(it.name) })
        if (state.battle != null) tree.put("duelClosed", true)
        tree.put("restMinutesElapsed", state.minute)
        val context = tree.toString()
        val offer = decodeStory(director.propose(StoryRole.GM, context), SceneOffer::class.java)
        val activity = allowed.singleOrNull { it.name == offer.kind }
        if (activity != null) {
            // The model may propose DUEL while repeating a previous rest in its prose.
            // Preview only the player's words and the typed operation. No speculative fiction is committed.
            return state.copy(base = base.copy(answer = null, pending = line, lastRoll = null), activity = activity)
        }
        val proposed = Narration(NarrationKind.valueOf(offer.kind), offer.reply, offer.development)
        return state.copy(base = base.respond(line, director, context, proposed))
    }

    private fun available(state: CampaignSessionV2, line: HeroLine): List<ActivityKind> {
        if (line.kind != MoveKind.FREE || line.seat !in state.actors) return emptyList()
        return buildList {
            add(ActivityKind.SHORT)
            val last = state.actor().lastLongRest
            if (last == null || state.minute - last >= 960) add(ActivityKind.LONG)
            if (state.battle == null) add(ActivityKind.DUEL)
        }
    }
}
