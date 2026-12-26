package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure

/** Only the server chooses the decision owner. A TACTIC proposal for a human never resolves an action. */
internal class PartyOrders(private val engine: CampaignBattle, private val director: StoryPort) {
    fun prepare(game: CampaignSessionV2, current: PartyResult, cmd: CampaignCommand): () -> CampaignSessionV2 {
        if (cmd.verb == CampaignVerb.SPEAK) {
            require(!current.npc && !current.reaction)
            val answer = respond(game, current, cmd.line())
            return { game.copy(base = game.base.copy(answer = answer)) }
        }
        val key = when {
            current.npc -> {
                require(cmd.verb == CampaignVerb.NPC_STEP)
                cmd.fields()
                choose(game, current, null)
                    ?: throw StorageFailure.Unavailable("Invalid resident tactic", IllegalStateException("UNKNOWN"))
            }
            current.reaction -> partyReaction(cmd)
            else -> {
                require(cmd.verb == CampaignVerb.BATTLE)
                cmd.fields("order")
                cmd.text("order")
            }
        }
        require(key in current.legal)
        return { game.withParty(engine.group.act(game, current, key)) }
    }

    private fun respond(game: CampaignSessionV2, current: PartyResult, line: HeroLine): Narration {
        if (line.kind == MoveKind.QUESTION) {
            val context = trialJson.readTree(game.base.story.context(line)) as com.fasterxml.jackson.databind.node.ObjectNode
            context.set<com.fasterxml.jackson.databind.JsonNode>("battle", trialJson.valueToTree(current.view(game)))
            val response = director.propose(StoryRole.GM, context.toString())
            return modelOutput { decodeStory(response, Narration::class.java).also { require(it.kind == NarrationKind.ANSWER) } }
        }
        require(line.kind == MoveKind.FREE)
        val proposal = choose(game, current, line)
        val prompt = proposal?.let { describe(game, it) } ?: "Уточните действие и цель."
        return Narration(NarrationKind.ASK, "$prompt Пока ничего не произошло.", "")
    }

    private fun targetName(game: CampaignSessionV2, target: String) = game.base.story.group.heroes.find { it.seat == target }?.character
        ?: game.residents.keys().find { it.instance == target }?.let { game.residents.person(it, game.base.story.world) }

    private fun describe(game: CampaignSessionV2, key: String): String {
        val target = key.substringAfter(':', "")
        val name = targetName(game, target)
        val action = when (key.substringBefore(':')) {
            "CURE" -> "Лечение ран с расходом действия и ячейки"
            "WEAPON" -> "Атака оружием"
            "SAP", "SLOW", "VEX", "TOPPLE", "PUSH5", "PUSH10" -> "Атака с мастерством оружия"
            "STRIKE" -> "Безоружный удар"
            "RETREAT" -> "Шаг от цели"
            "APPROACH" -> "Шаг к цели"
            else -> return "Подтвердите действие или уточните намерение."
        }
        return "$action. Цель — ${requireNotNull(name)}?"
    }

    private fun choose(game: CampaignSessionV2, current: PartyResult, line: HeroLine?): String? {
        val story = game.base.story
        val actor = game.residents.keys().singleOrNull { it.instance == current.frame.next.raw }
        val scene = mutableMapOf<String, Any?>(
            "person" to actor?.let { game.residents.person(it, story.world) },
            "need" to actor?.let { game.residents.need(it, story.world) },
            "battle" to current.view(game),
            "current" to line,
            "recent" to story.history.takeLast(3),
        )
        if (current.npc) scene["turnHistory"] = PartyTactics.history(current)
        val response = director.propose(StoryRole.TACTIC, trialJson.writeValueAsString(scene))
        val key = modelOutput { decodeStory(response, Tactic::class.java).order.also { it.publicLine(40) } }
        return key.takeIf { it in current.legal }
    }
}

private fun partyReaction(cmd: CampaignCommand): String {
    if (!cmd.input.has("mastery")) return reaction(cmd).name
    require(cmd.verb == CampaignVerb.REACT)
    cmd.fields("accept", "weapon", "mastery")
    require(cmd.input.path("accept").booleanValue() && cmd.input.path("weapon").booleanValue())
    val selection = cmd.text("mastery")
    require(selection in setOf("SAP", "SLOW", "VEX"))
    return "ACCEPT_" + selection
}
