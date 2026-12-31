package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure

private val battleProposals = mapOf(
    BattleOrder.RAGE to "впасть в Ярость, потратив бонусное действие и одно применение",
    BattleOrder.EXTEND_RAGE to "продлить Ярость бонусным действием без расхода применений",
    BattleOrder.RECKLESS_STRIKE to "выбрать Безрассудную атаку и ударить без оружия",
    BattleOrder.RECKLESS_WEAPON to "выбрать Безрассудную атаку и ударить оружием",
    BattleOrder.RECKLESS_WEAPON_2H to "выбрать Безрассудную атаку и ударить оружием двумя руками",
    BattleOrder.STRIKE to "ударить без оружия",
    BattleOrder.WEAPON to "атаковать оружием",
    BattleOrder.WEAPON_2H to "атаковать оружием двумя руками",
    BattleOrder.APPROACH to "шагнуть ближе",
    BattleOrder.RETREAT to "отступить на шаг",
    BattleOrder.DISENGAGE to "использовать Отход",
    BattleOrder.DASH to "потратить действие на Рывок",
    BattleOrder.DODGE to "потратить действие на Уклонение",
    BattleOrder.END_TURN to "завершить ход",
    BattleOrder.STAND to "встать",
    BattleOrder.CURE_SELF to "потратить действие и ячейку на лечение себя",
    BattleOrder.ACTION_SURGE to "потратить одно применение Всплеска действий на дополнительное действие, кроме Магии",
    BattleOrder.SECOND_WIND to "использовать Второе дыхание, потратив бонусное действие и одно применение",
)

@JvmRecord
internal data class Tactic(val order: String)

internal class CampaignOrders(private val engine: CampaignBattle, private val director: StoryPort) {
    fun prepare(state: CampaignSessionV2, current: BattleOutcome, cmd: CampaignCommand): () -> CampaignSessionV2 {
        require(current.frame.pendingSneak == null || cmd.verb == CampaignVerb.BATTLE)
        val npc = current.next == "npc"
        require(npc || current.next == cmd.seat)
        val line = if (cmd.verb == CampaignVerb.SPEAK) cmd.line(inBattle = true) else null
        if (line != null) {
            require(!npc && !current.reaction)
            val language = cmd.battleLanguage()
            val legal = (current.view["legal"] as List<*>).filterNot { it is String && it.isFontOrder() }
            state.declaredBattleOrder(line, legal, current.journal.opponent)?.let {
                return execute(state, current, BattleOrder.valueOf(it))
            }
            val next = respond(state, current, line, language)
            return { next }
        }
        return execute(state, current, resolveOrder(state, current, cmd, npc))
    }

    private fun execute(state: CampaignSessionV2, current: BattleOutcome, order: BattleOrder): () -> CampaignSessionV2 = {
        val next = engine.act(state.sheet(engine.armorTable), current.journal, order)
        apply(state, next)
    }

    private fun respond(state: CampaignSessionV2, current: BattleOutcome, line: HeroLine, language: RuleLanguage): CampaignSessionV2 {
        if (line.kind == MoveKind.QUESTION) {
            val visible = state.withPublicHistory().base.story
            val context = trialJson.readTree(visible.context(line)) as com.fasterxml.jackson.databind.node.ObjectNode
            state.includeSessionContext(context, line)
            context.set<com.fasterxml.jackson.databind.JsonNode>("battle", trialJson.valueToTree(current.view))
            context.put("opponent", state.residents.person(current.journal.opponent, state.base.story.world))
            val raw = director.propose(StoryRole.GM, context.toString())
            val answer = modelOutput { decodeStory(raw, Narration::class.java).also { require(it.kind == NarrationKind.ANSWER) } }
            return state.copy(base = state.base.copy(answer = answer))
        }
        require(line.kind == MoveKind.FREE)
        state.handsClarification(line, language)?.let { return it }
        if (line.endTurnOnly() && BattleOrder.END_TURN.name in (current.view["legal"] as List<*>)) {
            return clarify(state, BattleOrder.END_TURN, language)
        }
        val targets = state.influenceTargets(current.frame, line, current.journal.opponent)
        val tactic = state.reviewFighterOrder(line, choose(state, current, line, targets))
        val proposal = reviewMonkStrike(line, state.reviewBonusOrder(line, tactic))
        state.sneakClarification(line, language)?.let { return it }
        if (proposal != null && proposal in targets) return state.proposeParley(proposal, line)
        return clarify(state, proposal?.let(BattleOrder::valueOf), language)
    }

    private fun clarify(state: CampaignSessionV2, proposal: BattleOrder?, language: RuleLanguage): CampaignSessionV2 {
        val action = battleProposals[proposal] ?: bonusPhrasesRu[proposal?.name]
            ?: gridStepPhrase(proposal?.name, language) ?: monkPrompt(proposal?.name, language)
        val text = if (language == RuleLanguage.EN) {
            duelClarificationEn(proposal)
        } else if (action == null) {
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
            choose(state, current, null)?.let(BattleOrder::valueOf)
                ?: throw StorageFailure.Unavailable("NPC tactic returned UNKNOWN", IllegalStateException("UNKNOWN"))
        }
        current.reaction -> reaction(cmd)
        else -> {
            require(cmd.verb == CampaignVerb.BATTLE)
            cmd.fields("order")
            BattleOrder.fromKey(cmd.text("order"))
        }
    }

    private fun choose(state: CampaignSessionV2, current: BattleOutcome, line: HeroLine?, targets: InfluenceTargets = emptyMap()): String? {
        val story = state.withPublicHistory().base.story
        val scene = mutableMapOf<String, Any?>(
            "person" to state.residents.person(current.journal.opponent, story.world),
            "need" to state.residents.need(current.journal.opponent, story.world),
            "battle" to current.view,
            "current" to line,
            "recent" to story.history.takeLast(3),
        )
        val legal = (current.view["legal"] as List<*>).filterNot { it is String && it.isFontOrder() }
        scene["battle"] = current.view + ("legal" to legal)
        if (targets.isNotEmpty()) scene["influenceTargets"] = targets
        val response = director.propose(StoryRole.TACTIC, trialJson.writeValueAsString(scene))
        val raw = modelOutput { decodeStory(response, Tactic::class.java).order.also { it.publicLine(40) } }
        return raw.takeIf { it in targets || it in legal }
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
    if (cmd.input.has("spell")) return cmd.rebukeDecision()
    if (cmd.input.has("martial")) {
        cmd.fields("accept", "martial")
        require(cmd.input.path("accept").booleanValue())
        return BattleOrder.valueOf(cmd.text("martial")).also { require(it in martialReactionOrders) }
    }
    if (cmd.input.has("weapon")) {
        require(cmd.input.path("accept").booleanValue() && cmd.input.path("weapon").booleanValue())
        if (cmd.input.has("twoHands")) {
            cmd.fields("accept", "weapon", "twoHands")
            require(cmd.input.path("twoHands").booleanValue())
            return BattleOrder.ACCEPT_WEAPON_2H
        }
        cmd.fields("accept", "weapon")
        return BattleOrder.ACCEPT_WEAPON
    }
    cmd.fields("accept")
    require(cmd.input.path("accept").isBoolean)
    return if (cmd.input.path("accept").booleanValue()) BattleOrder.ACCEPT else BattleOrder.DECLINE
}
