package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignId
import ai.aetherion.rules.DicePort

/** Prepare external calls first. Only the returned transition may use live dice under the revision lock. */
internal class CampaignPlay(
    private val director: StoryPort,
    private val catalog: SqliteCatalogAdapter,
    private val dice: DicePort,
    private val engine: CampaignBattle,
    recall: EpisodeRecall?,
) {
    private val speech = CampaignSpeech(director, recall, engine.armorTable)
    private val fight = CampaignOrders(engine, director)

    fun prepare(id: CampaignId, state: CampaignSessionV2, cmd: CampaignCommand): () -> CampaignSessionV2 {
        val base = state.base
        if (base.phase != CampaignPhase.PLAY) {
            val next = if (base.phase == CampaignPhase.HANDOFF) {
                require(cmd.verb == CampaignVerb.REVEAL)
                cmd.fields()
                base.copy(phase = CampaignPhase.PLAY)
            } else {
                revise(base, cmd, director)
            }
            return { state.copy(base = next) }
        }
        val encounter = state.encounter(engine)
        if (encounter != null && !encounter.ended) return fight.prepare(state, encounter, cmd)
        if (state.rest != null) return { finishRest(state, cmd) }
        if (cmd.verb == CampaignVerb.CANCEL) {
            cmd.fields()
            require(base.pending != null)
            return { state.copy(base = base.copy(answer = null, pending = null, plan = null), activity = null) }
        }
        if (state.activity != null) return { confirm(state, cmd) }
        if (cmd.verb == CampaignVerb.SPEAK) {
            val next = speech.propose(id, state, cmd.line())
            return { next }
        }
        return { ordinary(state, cmd) }
    }

    private fun ordinary(state: CampaignSessionV2, cmd: CampaignCommand): CampaignSessionV2 {
        val base = state.base
        return when (cmd.verb) {
            CampaignVerb.PASS -> {
                cmd.fields("next")
                val next = cmd.text("next")
                require(next != base.active && base.pending == null)
                state.copy(base = base.copy(phase = CampaignPhase.HANDOFF, active = next, answer = null, lastRoll = null))
            }
            CampaignVerb.SHEET -> {
                require(base.active !in base.sheets && base.plan == null)
                val input = trialJson.treeToValue(cmd.input, CharacterSheetInput::class.java)
                val next = base.copy(sheets = base.sheets + (base.active to input))
                val runtime = ActorRuntimeState.fresh(requireNotNull(next.activeSheet(engine.armorTable)))
                state.copy(base = next, actors = state.actors + (base.active to runtime))
            }
            CampaignVerb.ROLL -> {
                cmd.fields()
                require(base.plan != null)
                state.copy(base = base.roll(catalog, dice, state.actor(), state.sheet(engine.armorTable)))
            }
            else -> throw IllegalArgumentException()
        }
    }

    private fun confirm(state: CampaignSessionV2, cmd: CampaignCommand): CampaignSessionV2 {
        require(cmd.verb == CampaignVerb.CONFIRM)
        val kind = requireNotNull(state.activity)
        val line = requireNotNull(state.base.pending)
        if (kind == ActivityKind.DUEL) {
            cmd.fields("speed")
            val speed = cmd.input.path("speed")
            require(speed.isInt && speed.intValue() in setOf(30, 35))
            val result = engine.start(state.sheet(engine.armorTable), state.actor(), speed.intValue())
            val next = state.record(line, "Начался бой без оружия.", "Противник — " + state.base.story.world.person.take(120) + ".")
            return state.copy(base = next, activity = null, battle = result.journal, actors = state.actors + (cmd.seat to result.actor))
        }
        cmd.fields()
        val rest = RestKind.valueOf(kind.name)
        val result = CampaignRest.begin(state.sheet(engine.armorTable), state.actor(), state.minute, rest)
        val window = if (rest == RestKind.SHORT) RestWindow(null, 0) else null
        val time = if (rest == RestKind.SHORT) "Прошёл час." else "Прошло восемь часов."
        val next = state.record(line, time, "Отдых завершён.")
        return state.copy(
            base = next,
            actors = state.actors + (cmd.seat to result.actor),
            activity = null,
            minute = result.minute,
            rest = window,
        )
    }

    private fun finishRest(state: CampaignSessionV2, cmd: CampaignCommand): CampaignSessionV2 {
        cmd.fields()
        if (cmd.verb == CampaignVerb.REST_FINISH) return state.copy(rest = null)
        require(cmd.verb == CampaignVerb.REST_SPEND && state.rest?.face == null)
        val result = CampaignRest.spend(state.sheet(engine.armorTable), state.actor(), state.minute, dice)
        return state.copy(actors = state.actors + (cmd.seat to result.actor), rest = RestWindow(result.face, result.healed))
    }
}
