package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure

/** Only the server chooses the decision owner. A TACTIC proposal for a human never resolves an action. */
internal class PartyOrders(private val engine: CampaignBattle, private val director: StoryPort) {
    fun prepare(game: CampaignSessionV2, current: PartyResult, cmd: CampaignCommand): () -> CampaignSessionV2 {
        if (cmd.verb == CampaignVerb.SPEAK) return speak(game, current, cmd)
        if (cmd.verb in setOf(CampaignVerb.BARDIC_INSPIRATION, CampaignVerb.BARDIC_DECISION)) {
            require(!current.npc && !current.reaction && current.frame.next.raw == cmd.seat)
            return execute(game, current, battleBardicKey(cmd))
        }
        if (current.npc) return residentTurn(game, current, cmd)
        if (current.reaction) return execute(game, current, partyReaction(cmd))
        require(cmd.verb == CampaignVerb.BATTLE)
        cmd.fields("order")
        val key = cmd.text("order").also { require(!bardicInternal(it)) }
        return execute(game, current, key)
    }

    private fun residentTurn(game: CampaignSessionV2, current: PartyResult, cmd: CampaignCommand): () -> CampaignSessionV2 {
        require(cmd.verb == CampaignVerb.NPC_STEP)
        cmd.fields()
        if (game.tacticalPlan != null && !current.reaction) return execute(game, current, "END_TURN")
        val key = choose(game, current, null)
            ?: throw StorageFailure.Unavailable("Invalid resident tactic", IllegalStateException("UNKNOWN"))
        return execute(game, current, key)
    }

    private fun speak(game: CampaignSessionV2, current: PartyResult, cmd: CampaignCommand): () -> CampaignSessionV2 {
        require(!current.npc && !current.reaction)
        require(current.frame.pendingSneak == null && current.frame.pendingBardic == null)
        val line = cmd.line(inBattle = true)
        val language = cmd.battleLanguage()
        game.declaredBattleOrder(line, current.legal.filterNot { it.isFontOrder() })?.let { return execute(game, current, it) }
        val updated = respond(game, current, line, language)
        return { updated }
    }

    private fun execute(game: CampaignSessionV2, current: PartyResult, key: String): () -> CampaignSessionV2 {
        val plan = if (current.npc) TacticalPlan.open(key, current, game.base.revision + 1) else null
        val step = plan?.step ?: key
        require(step in current.legal)
        return {
            val after = engine.group.act(game, current, step)
            game.withParty(after).copy(tacticalPlan = (plan ?: game.tacticalPlan)?.retained(after))
        }
    }

    private fun respond(game: CampaignSessionV2, current: PartyResult, line: HeroLine, language: RuleLanguage): CampaignSessionV2 {
        if (line.kind == MoveKind.QUESTION) {
            val visible = game.withPublicHistory().base.story
            val context = trialJson.readTree(visible.context(line)) as com.fasterxml.jackson.databind.node.ObjectNode
            game.includeSessionContext(context, line)
            context.set<com.fasterxml.jackson.databind.JsonNode>("battle", trialJson.valueToTree(current.view(game)))
            val response = director.propose(StoryRole.GM, context.toString())
            val answer = modelOutput { decodeStory(response, Narration::class.java).also { require(it.kind == NarrationKind.ANSWER) } }
            return game.copy(base = game.base.copy(answer = answer))
        }
        require(line.kind == MoveKind.FREE)
        game.handsClarification(line, language)?.let { return it }
        if (line.endTurnOnly() && BattleOrder.END_TURN.name in current.legal) {
            return clarifyOrder(game, language, BattleOrder.END_TURN.name)
        }
        val targets = game.influenceTargets(current.frame, line)
        val tactic = game.reviewFighterOrder(line, choose(game, current, line, targets))
        val proposal = reviewMonkStrike(line, game.reviewBonusOrder(line, tactic))
        game.sneakClarification(line, language)?.let { return it }
        if (proposal != null && proposal in targets) return game.proposeParley(proposal, line)
        return clarifyOrder(game, language, proposal)
    }

    private fun clarifyOrder(game: CampaignSessionV2, language: RuleLanguage, proposal: String?): CampaignSessionV2 {
        val name: (String) -> String? = { target ->
            game.base.story.group.heroes.find { hero -> hero.seat == target }?.character
                ?: game.residents.keys().find { resident -> resident.instance == target }
                    ?.let { resident -> game.residents.person(resident, game.base.story.world) }
        }
        val prompt = when (language) {
            RuleLanguage.EN -> "${partyPromptEn(proposal, name)} Nothing has happened yet."
            RuleLanguage.RU -> "${partyPrompt(proposal, name)} Пока ничего не произошло."
        }
        val answer = Narration(NarrationKind.ASK, prompt, "")
        return game.copy(base = game.base.copy(answer = answer))
    }

    // Keep the public encounter card unchanged. TACTIC identifies the actual acting resident.
    private fun tacticalView(game: CampaignSessionV2, current: PartyResult, person: String?, candidates: List<String>) =
        current.view(game).toMutableMap().apply {
            put("legal", candidates)
            if (current.npc) put("person", requireNotNull(person))
        }

    private fun choose(game: CampaignSessionV2, current: PartyResult, line: HeroLine?, targets: InfluenceTargets = emptyMap()): String? {
        val story = game.withPublicHistory().base.story
        val actor = game.residents.keys().singleOrNull { it.instance == current.frame.next.raw }
        val candidates = PartyTactics.candidates(current).filterNot { it.isFontOrder() }
        val person = actor?.let { game.residents.person(it, story.world) }
        val scene = mutableMapOf<String, Any?>(
            "person" to person,
            "need" to actor?.let { game.residents.need(it, story.world) },
            "battle" to tacticalView(game, current, person, candidates),
            "current" to line,
            "recent" to story.history.takeLast(3),
        )
        if (targets.isNotEmpty()) scene["influenceTargets"] = targets
        val plans = TacticalPlan.options(current, candidates)
        if (plans.isNotEmpty()) scene["planOptions"] = plans
        if (current.npc) scene["turnHistory"] = PartyTactics.history(current)
        val response = director.propose(StoryRole.TACTIC, trialJson.writeValueAsString(scene))
        val key = modelOutput { decodeStory(response, Tactic::class.java).order.also { it.publicLine() } }
        return key.takeIf { it in candidates || it in plans || it in targets }
    }
}

private fun partyReaction(cmd: CampaignCommand): String {
    if (!cmd.input.has("mastery")) return reaction(cmd).name
    require(cmd.verb == CampaignVerb.REACT)
    if (cmd.input.has("twoHands")) cmd.fields("accept", "weapon", "mastery", "twoHands") else cmd.fields("accept", "weapon", "mastery")
    require(cmd.input.path("accept").booleanValue() && cmd.input.path("weapon").booleanValue())
    val selection = cmd.text("mastery")
    require(selection in setOf("SAP", "SLOW", "VEX", "TOPPLE"))
    val twoHands = cmd.input.path("twoHands")
    require(twoHands.isMissingNode || (twoHands.isBoolean && twoHands.booleanValue()))
    if (twoHands.booleanValue()) require(selection in setOf("SAP", "TOPPLE"))
    return "ACCEPT_" + selection + if (twoHands.booleanValue()) "_2H" else ""
}

private val selfPrompts = mapOf(
    "ACTION_SURGE" to "Потратить одно применение Всплеска действий на дополнительное действие, кроме Магии?",
    "RAGE" to "Впасть в Ярость, потратив бонусное действие и одно применение?",
    "EXTEND_RAGE" to "Продлить Ярость бонусным действием без расхода применений?",
    "SECOND_WIND" to "Использовать Второе дыхание, потратив бонусное действие и одно применение?",
    "DISENGAGE" to "Использовать Отход и потратить действие?",
    "DASH" to "Использовать Рывок и потратить действие?",
    "DODGE" to "Использовать Уклонение и потратить действие?",
    "STAND" to "Встать, потратив часть перемещения?",
    "END_TURN" to "Завершить ход?",
    "END_ELDRITCH_BLAST" to "Не использовать оставшиеся лучи Потустороннего разряда?",
)

private val targetActions = mapOf(
    "WEAPON" to "Атака оружием",
    "WEAPON_2H" to "Атака оружием двумя руками",
    "STRIKE" to "Безоружный удар",
    "RETREAT" to "Шаг от цели",
    "APPROACH" to "Шаг к цели",
    "HEALING_WORD" to "Лечащее слово с расходом бонусного действия и ячейки",
    "RAY_OF_FROST" to "Луч холода с расходом действия без ячейки",
    "SHOCKING_GRASP" to "Электрошок с расходом действия без ячейки",
    "FIRE_BOLT" to "Огненный снаряд с расходом действия без ячейки",
    "ELDRITCH_BLAST" to "Потусторонний разряд с расходом действия без ячейки",
    "POISON_SPRAY" to "Ядовитые брызги с расходом действия без ячейки",
    "SACRED_FLAME" to "Священное пламя с расходом действия без ячейки, спасбросок Ловкости",
    "CURE" to "Лечение ран с расходом действия и ячейки",
    "SAP" to "Атака с ослаблением",
    "SLOW" to "Атака с замедлением",
    "VEX" to "Атака с досаждением",
    "TOPPLE" to "Атака с опрокидыванием",
    "PUSH5" to "Атака с отталкиванием на 5 футов",
    "PUSH10" to "Атака с отталкиванием на 10 футов",
    "SAP_2H" to "Атака двумя руками с ослаблением",
    "TOPPLE_2H" to "Атака двумя руками с опрокидыванием",
    "PUSH5_2H" to "Атака двумя руками с отталкиванием на 5 футов",
    "PUSH10_2H" to "Атака двумя руками с отталкиванием на 10 футов",
)

internal fun partyPrompt(key: String?, targetName: (String) -> String?): String {
    val ask = "Уточните действие и цель."
    if (key == null) return ask
    attackHelpPrompt(key, targetName, RuleLanguage.RU)?.let { return it }
    stabilizationPrompt(key, targetName, RuleLanguage.RU)?.let { return it }
    if (CampaignSpell.byOrder(key.substringBefore(':'))?.resolution is DartVolley) {
        return missilePrompt(key, targetName, RuleLanguage.RU)
            ?: ask
    }
    healingSlotPrompt(key, targetName, RuleLanguage.RU)?.let { return it }
    selfOrderPrompt(key)?.let { return it }
    bonusPhrasesRu[key]?.let { return it.replaceFirstChar(Char::uppercase) + "?" }
    return aimedPartyPrompt(key, targetName, ask)
}

private fun selfOrderPrompt(key: String) = selfPrompts[key] ?: partyMovePhrase(key, RuleLanguage.RU)?.let { "Вы хотите $it?" }

private fun aimedPartyPrompt(key: String, targetName: (String) -> String?, ask: String): String {
    val kind = key.substringBefore(':')
    val action = targetActions[kind.removePrefix(RECKLESS_PREFIX)]
        ?: monkPrompt(kind, RuleLanguage.RU)?.replaceFirstChar(Char::uppercase) ?: return ask
    val id = key.substringAfter(':', "").takeIf { it.isNotBlank() } ?: return ask
    val name = targetName(id)?.takeIf { it.isNotBlank() } ?: return ask
    val risk = if (kind.startsWith(RECKLESS_PREFIX)) "Безрассудная атака. " else ""
    return "$risk$action. Цель — $name?"
}
