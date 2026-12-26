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
internal data class ActivityOffer(val kind: String, val reply: String) {
    init {
        if (kind == "ASK") reply.publicLine() else require(reply.isEmpty())
    }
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
        classify(state, line)?.let { return it }
        val context = context(id, state, line)
        val proposed = decodeStory(director.propose(StoryRole.GM, context), Narration::class.java)
        return state.copy(base = base.respond(line, director, context, proposed))
    }

    private fun context(id: CampaignId, state: CampaignSessionV2, line: HeroLine): String {
        val base = state.base
        val journal = base.story.history.dropLast(6)
        val recalled = try {
            recall?.search(id, line, journal).orEmpty().filter { it in journal }.take(2)
        } catch (_: Exception) {
            emptyList()
        }
        val tree = trialJson.readTree(base.story.context(line, recalled)) as ObjectNode
        if (state.battle != null) tree.put("duelClosed", true)
        val resident = state.residentContext()
        if (resident.isNotEmpty()) tree.set<ObjectNode>("resident", trialJson.valueToTree(resident))
        tree.put("restMinutesElapsed", state.minute)
        return tree.toString()
    }

    private fun classify(state: CampaignSessionV2, line: HeroLine): CampaignSessionV2? {
        val allowed = available(state, line)
        if (allowed.isEmpty()) return null
        val context = trialJson.writeValueAsString(
            mapOf("current" to line.words, "person" to state.base.story.world.person, "activities" to allowed.map { it.name }),
        )
        val offer = decodeStory(director.propose(StoryRole.ACTIVITY, context), ActivityOffer::class.java)
        if (offer.kind == "NONE") return null
        if (offer.kind == "ASK") {
            val clarification = Narration(NarrationKind.ASK, offer.reply, "")
            return state.copy(base = state.base.respond(line, director, context, clarification))
        }
        val activity = requireNotNull(allowed.singleOrNull { it.name == offer.kind })
        return state.copy(base = state.base.copy(answer = null, pending = line, lastRoll = null), activity = activity)
    }

    private fun available(state: CampaignSessionV2, line: HeroLine): List<ActivityKind> {
        if (line.kind != MoveKind.FREE || line.seat !in state.actors) return emptyList()
        return buildList {
            add(ActivityKind.SHORT)
            val last = state.actor().lastLongRest
            if (last == null || state.minute - last >= 960) add(ActivityKind.LONG)
            if (state.canDuel()) add(ActivityKind.DUEL)
        }
    }
}
