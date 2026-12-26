package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure

private val battleProposals = mapOf(
    BattleOrder.STRIKE to "ударить без оружия",
    BattleOrder.WEAPON to "атаковать оружием",
    BattleOrder.APPROACH to "шагнуть ближе",
    BattleOrder.RETREAT to "отступить на шаг",
    BattleOrder.DISENGAGE to "использовать Отход",
    BattleOrder.END_TURN to "завершить ход",
    BattleOrder.STAND to "встать",
    BattleOrder.CURE_SELF to "потратить действие и ячейку на лечение себя",
)

@JvmRecord
internal data class Tactic(val order: String)

internal class CampaignOrders(private val engine: CampaignBattle, private val director: StoryPort) {
    fun prepare(state: CampaignSessionV2, current: BattleOutcome, cmd: CampaignCommand): () -> CampaignSessionV2 {
        val npc = current.next == "npc"
        require(npc || current.next == cmd.seat)
        val line = if (cmd.verb == CampaignVerb.SPEAK) cmd.line() else null
        if (line?.kind == MoveKind.QUESTION) {
            require(!npc && !current.reaction)
            val visible = state.withoutPrivateAid().base.story
            val context = trialJson.readTree(visible.context(line)) as com.fasterxml.jackson.databind.node.ObjectNode
            context.set<com.fasterxml.jackson.databind.JsonNode>("battle", trialJson.valueToTree(current.view))
            context.put("opponent", state.residents.person(current.journal.opponent, state.base.story.world))
            val raw = director.propose(StoryRole.GM, context.toString())
            val answer = modelOutput { decodeStory(raw, Narration::class.java).also { require(it.kind == NarrationKind.ANSWER) } }
            return { state.copy(base = state.base.copy(answer = answer)) }
        }
        if (line != null) {
            require(!npc && !current.reaction && line.kind == MoveKind.FREE)
            val proposal = choose(state, current, line)
            return { clarify(state, proposal) }
        }
        val order = resolveOrder(state, current, cmd, npc)
        return {
            val next = engine.act(state.sheet(engine.armorTable), current.journal, order)
            apply(state, next)
        }
    }

    private fun clarify(state: CampaignSessionV2, proposal: BattleOrder?): CampaignSessionV2 {
        val action = battleProposals[proposal]
        val text = if (action == null) {
            "Уточните одно допустимое действие в бою."
        } else {
            "Вы хотите $action? Пока ничего не произошло. Выберите действие или уточните намерение."
        }
        val ask = Narration(NarrationKind.ASK, text, "")
        return state.copy(base = state.base.copy(answer = ask))
    }

    private fun resolveOrder(state: CampaignSessionV2, current: BattleOutcome, cmd: CampaignCommand, npc: Boolean): BattleOrder = when {
        npc -> {
            require(cmd.verb == CampaignVerb.NPC_STEP)
            cmd.fields()
            choose(state, current, null)
                ?: throw StorageFailure.Unavailable("NPC tactic returned UNKNOWN", IllegalStateException("UNKNOWN"))
        }
        current.reaction -> reaction(cmd)
        else -> {
            require(cmd.verb == CampaignVerb.BATTLE)
            cmd.fields("order")
            BattleOrder.valueOf(cmd.text("order"))
        }
    }

    private fun choose(state: CampaignSessionV2, current: BattleOutcome, line: HeroLine?): BattleOrder? {
        val story = state.withoutPrivateAid().base.story
        val scene = mapOf(
            "person" to state.residents.person(current.journal.opponent, story.world),
            "need" to state.residents.need(current.journal.opponent, story.world),
            "battle" to current.view,
            "current" to line,
            "recent" to story.history.takeLast(3),
        )
        val response = director.propose(StoryRole.TACTIC, trialJson.writeValueAsString(scene))
        val raw = modelOutput { decodeStory(response, Tactic::class.java).order.also { it.publicLine(40) } }
        return BattleOrder.entries.singleOrNull { it.name == raw && raw in (current.view["legal"] as List<*>) }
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
            val result = Narration(NarrationKind.SCENE, start.gm.reply, start.gm.development + " " + outcome)
            base.copy(story = base.story.copy(history = base.story.history.dropLast(1) + Exchange(start.hero, result)), answer = result)
        } else {
            base.copy(answer = null)
        }
        return state.withEncounter(answer, next)
    }
}

internal fun reaction(cmd: CampaignCommand): BattleOrder {
    require(cmd.verb == CampaignVerb.REACT)
    if (cmd.input.has("weapon")) {
        cmd.fields("accept", "weapon")
        require(cmd.input.path("accept").booleanValue() && cmd.input.path("weapon").booleanValue())
        return BattleOrder.ACCEPT_WEAPON
    }
    cmd.fields("accept")
    require(cmd.input.path("accept").isBoolean)
    return if (cmd.input.path("accept").booleanValue()) BattleOrder.ACCEPT else BattleOrder.DECLINE
}
