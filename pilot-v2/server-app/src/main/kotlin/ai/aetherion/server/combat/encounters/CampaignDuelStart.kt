package ai.aetherion.server

import ai.aetherion.rules.CombatState
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.InitiativeEntry
import ai.aetherion.rules.TurnOrder

internal fun CampaignBattleProfile.initial(
    sheet: CharacterSheet,
    actor: ActorRuntimeState,
    speed: Int,
    source: DicePort,
    hp: Int?,
): CampaignBattleFrame {
    val hero = actor.toCombatant(sheet)
    require(hero.actor.id != npc)
    val opponent = unit(hero.point, hp)
    val state =
        CombatState(
            mapOf(hero.actor.id to hero, opponent.actor.id to opponent),
            metric = DistanceMetric.TACTICAL_GRID_5FT,
            lines = duelPaths(sheet),
        ).resumeRageTurns(listOf(actor))
    val entries = listOf(hero.actor.id, npc).map { InitiativeEntry(it, dexterity(sheet, it)) }
    val initiative = TurnOrder.roll(entries, CampaignBattleArmor.apply(state, sheet), source)
    val startingSpeed = if (initiative.current == sheet.hero) CampaignBattleArmor.speed(sheet, speed) else npcSpeed
    return CampaignBattleFrame(initiative.startTurn(state, startingSpeed.toDouble(), source), initiative)
}
