package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole

@JvmRecord
internal data class Tactic(val order: BattleOrder)

internal class CampaignOrders(private val engine: CampaignBattle, private val director: StoryPort) {
    fun prepare(state: CampaignSessionV2, current: BattleOutcome, cmd: CampaignCommand): () -> CampaignSessionV2 {
        val npc = current.next == "npc"
        require(npc || current.next == cmd.seat)
        val line = if (cmd.verb == CampaignVerb.SPEAK) cmd.line() else null
        if (line?.kind == MoveKind.QUESTION) {
            require(!npc && !current.reaction)
            val context = trialJson.readTree(state.base.story.context(line)) as com.fasterxml.jackson.databind.node.ObjectNode
            context.set<com.fasterxml.jackson.databind.JsonNode>("battle", trialJson.valueToTree(current.view))
            val answer = decodeStory(director.propose(StoryRole.GM, context.toString()), Narration::class.java)
            require(answer.kind == NarrationKind.ANSWER)
            return { state.copy(base = state.base.copy(answer = answer)) }
        }
        val order = when {
            npc -> {
                require(cmd.verb == CampaignVerb.NPC_STEP)
                cmd.fields()
                choose(state, current, null)
            }
            current.reaction -> reaction(cmd)
            line != null -> {
                require(line.kind == MoveKind.FREE)
                choose(state, current, line)
            }
            else -> {
                require(cmd.verb == CampaignVerb.BATTLE)
                cmd.fields("order")
                BattleOrder.valueOf(cmd.text("order"))
            }
        }
        return {
            val next = engine.act(state.sheet(engine.armorTable), current.journal, order)
            apply(state, next)
        }
    }

    private fun reaction(cmd: CampaignCommand): BattleOrder {
        require(cmd.verb == CampaignVerb.REACT)
        cmd.fields("accept")
        require(cmd.input.path("accept").isBoolean)
        return if (cmd.input.path("accept").booleanValue()) BattleOrder.ACCEPT else BattleOrder.DECLINE
    }

    private fun choose(state: CampaignSessionV2, current: BattleOutcome, line: HeroLine?): BattleOrder {
        val story = state.base.story
        val scene = mapOf(
            "person" to story.world.person,
            "need" to story.world.need,
            "battle" to current.view,
            "current" to line,
            "recent" to story.history.takeLast(3),
        )
        val response = director.propose(StoryRole.TACTIC, trialJson.writeValueAsString(scene))
        return decodeStory(response, Tactic::class.java).order
    }

    private fun apply(state: CampaignSessionV2, next: BattleOutcome): CampaignSessionV2 {
        val base = state.base
        val answer = if (next.ended) {
            val outcome = when (next.view["outcome"]) {
                "HERO_DEAD" -> "Герой погиб."
                "HERO_STABLE" -> "Герой без сознания, его состояние стабильно."
                "NPC_DOWN" -> "Житель повержен."
                "TRUCE" -> "Житель прекратил бой."
                else -> error("Unknown outcome")
            }
            val start = base.story.history.last()
            val result = Narration(NarrationKind.SCENE, start.gm.reply, outcome)
            base.copy(story = base.story.copy(history = base.story.history.dropLast(1) + Exchange(start.hero, result)), answer = result)
        } else {
            base.copy(answer = null)
        }
        return state.copy(base = answer, battle = next.journal, actors = state.actors + (base.active to next.actor))
    }
}
