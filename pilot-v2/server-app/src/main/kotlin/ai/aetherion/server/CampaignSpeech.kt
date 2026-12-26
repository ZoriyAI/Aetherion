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
        val raw = director.propose(StoryRole.GM, context)
        val proposed = modelOutput {
            decodeStory(raw, Narration::class.java).also {
                if (line.kind == MoveKind.QUESTION) require(it.kind == NarrationKind.ANSWER)
            }
        }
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
        tree.set<ObjectNode>("continuity", trialJson.valueToTree(CampaignContinuity.context(state, line)))
        if (state.battle != null) tree.put("duelClosed", true)
        tree.set<ObjectNode>("people", trialJson.valueToTree(state.residents.publicPeople(base.story.world)))
        tree.put("restMinutesElapsed", state.minute)
        return tree.toString()
    }

    private fun classify(state: CampaignSessionV2, line: HeroLine): CampaignSessionV2? {
        val allowed = available(state, line)
        if (allowed.isEmpty()) return null
        val selection = DuelSelection(state.residents, state.base.story.world, line.words)
        val candidates = allowed.filterValues { it == null || selection.canOffer(it) }
        val context = activityContext(state, line, candidates)
        val raw = director.propose(StoryRole.ACTIVITY, context)
        val offer = modelOutput { decodeStory(raw, ActivityOffer::class.java) }
        if (offer.kind == "NONE") return null
        if (offer.kind == "ASK") {
            val clarification = Narration(NarrationKind.ASK, offer.reply, "")
            return state.copy(base = state.base.respond(line, director, context, clarification))
        }
        modelOutput { require(offer.kind in allowed) }
        val target = allowed[offer.kind]
        if (target != null && !selection.matches(target)) {
            val ask = Narration(NarrationKind.ASK, "С кем именно вы хотите начать поединок?", "")
            return state.copy(base = state.base.respond(line, director, context, ask))
        }
        val activity = if (target == null) ActivityKind.valueOf(offer.kind) else ActivityKind.DUEL
        return state.copy(
            base = state.base.copy(answer = null, pending = line, lastRoll = null),
            activity = activity,
            residents = state.residents.copy(pending = target),
        )
    }

    private fun activityContext(state: CampaignSessionV2, line: HeroLine, allowed: Map<String, ResidentKey?>): String {
        val world = state.base.story.world
        return trialJson.writeValueAsString(
            buildMap<String, Any> {
                put("current", line.words)
                put("person", if (state.residents.neighbours.isEmpty()) world.person else "")
                put("activities", allowed.keys)
                if (state.residents.neighbours.isNotEmpty()) {
                    put(
                        "targets",
                        allowed.filterValues {
                            it != null
                        }.mapValues { state.residents.person(requireNotNull(it.value), world) },
                    )
                }
            },
        )
    }

    private fun available(state: CampaignSessionV2, line: HeroLine): Map<String, ResidentKey?> {
        if (line.kind != MoveKind.FREE || line.seat !in state.actors) return emptyMap()
        return buildMap {
            put("SHORT", null)
            val last = state.actor().lastLongRest
            if (last == null || state.minute - last >= 960) put("LONG", null)
            for (key in state.residents.available()) {
                put(if (state.residents.neighbours.isEmpty()) "DUEL" else "DUEL_" + key.name, key)
            }
        }
    }
}

private class DuelSelection(residents: SceneResidents, world: Setting, private val words: String) {
    private val excluded = residents.excluded(world, words)
    private val ambiguous = residents.keys().filter { residents.ambiguous(world, it) }
    private val named = residents.mentioned(world, words).filterNot { it in excluded }

    fun canOffer(key: ResidentKey) = key !in excluded && key !in ambiguous && (named.isEmpty() || key in named)

    // Excluding a person never authorizes a different opponent. Require an explicit alternative.
    fun matches(key: ResidentKey): Boolean {
        if (!canOffer(key)) return false
        if (SceneResidents.hasExclusion(words) && excluded.isEmpty()) return false
        return if (excluded.isNotEmpty()) named.singleOrNull() == key else named.size <= 1
    }
}
