package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.ReviewedBlueprints

/** Resolve the same eligible recipients for both the private projection and the revision-locked command. */
private class HandsWindow(val game: CampaignSessionV2, val engine: CampaignBattle) {
    val sheet = game.sheet(engine.armorTable)
    val party = game.groupEncounter(engine)?.takeIf { it.outcome == null }
    val duel = game.encounter(engine)?.takeUnless { it.ended }
    val frame = party?.frame ?: duel?.frame
    val recipients: List<String> = if (frame == null) {
        game.peacefulRecipients(sheet)
    } else {
        frame.state.fighters.keys.filter { frame.canUseHands(sheet, it) }.map {
            if (duel != null && it != sheet.hero) duel.journal.opponent.instance else it.raw
        }
    }

    fun view(): Map<String, Any> {
        val counter = requireNotNull(sheet.hands).uses(game.actor().toCombatant(sheet))
        return mapOf(
            "left" to counter.left,
            "maximum" to counter.maximum,
            "inCombat" to (frame != null),
            "targets" to recipients.map { mapOf("id" to it, "name" to game.handsName(it)) },
        )
    }

    fun perform(choice: HandsChoice, catalog: SqliteCatalogAdapter): CampaignSessionV2 {
        require(choice.target in recipients)
        val updated = when {
            party != null -> {
                val after = engine.group.act(game, party, BattleOrder.LAY_ON_HANDS.name, hands = choice)
                game.withParty(after)
            }
            duel != null -> {
                val after = engine.act(sheet, duel.journal, BattleOrder.LAY_ON_HANDS, hands = choice)
                game.withEncounter(game.base.copy(answer = null, lastRoll = null), after)
            }
            else -> {
                val combat = CombatEngine(catalog, ReviewedBlueprints { null }) { error("Lay on Hands cannot roll") }
                return game.peacefulHands(sheet, engine, combat, choice)
            }
        }
        val target = if (duel != null && choice.target != sheet.hero.raw) ActorId("npc") else ActorId(choice.target)
        val before = requireNotNull(frame).state.fighters.getValue(target).actor.hp.value
        val after = updated.actors[choice.target]?.currentHp ?: updated.residents.memories.values
            .single { it.health.instanceId == choice.target }.health.hp
        return updated.copy(handsResult = HandsReceipt(choice, after - before))
    }
}

internal fun CampaignSessionV2.handsOpen() = base.phase == CampaignPhase.PLAY &&
    finale == null &&
    base.plan == null &&
    tacticalMind == null &&
    base.active in actors &&
    betweenDecisions()

internal fun CampaignSessionV2.handsView(engine: CampaignBattle, free: Boolean): Map<String, Any> = buildMap {
    if (base.active !in actors || sheet(engine.armorTable).hands == null) return@buildMap
    handsResult?.let { put("handsResult", it.view(handsName(it.choice.target))) }
    if (!handsOpen()) return@buildMap
    val window = HandsWindow(this@handsView, engine)
    if ((free || window.frame != null) && window.recipients.isNotEmpty()) put("layOnHands", window.view())
}

internal fun CampaignSessionV2.placeHands(cmd: CampaignCommand, engine: CampaignBattle, catalog: SqliteCatalogAdapter): CampaignSessionV2 {
    require(handsOpen() && cmd.seat == base.active)
    val choice = cmd.handsChoice()
    val window = HandsWindow(this, engine)
    require(window.sheet.hands != null && (window.frame != null || freeForDecision(engine)))
    return window.perform(choice, catalog)
}
