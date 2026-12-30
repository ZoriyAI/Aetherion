package ai.aetherion.server

import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Pool
import ai.aetherion.rules.SecondWind
import ai.aetherion.rules.Trigger

/** The class grant is resolved once on the server, independently of character and metaclass names. */
internal val CharacterSheet.wind: SecondWind?
    get() = if (basis == ClassBasis.FIGHTER) SecondWind(level) else null

internal fun CampaignBattleFrame.canSecondWind(sheet: CharacterSheet): Boolean {
    if (truce || deathSaveDue || passage != null || state.window != null || state.awaitingConcentration != null) return false
    if (order.current != sheet.hero || next != sheet.hero) return false
    return sheet.wind?.canHeal(state.fighters.getValue(sheet.hero), inCombat = true) == true
}

internal fun CampaignBattleFrame.secondWind(sheet: CharacterSheet, combat: CombatEngine): CampaignBattleFrame {
    require(canSecondWind(sheet))
    val trigger = Trigger(sheet.hero, sheet.hero, TurnId("battle-${order.round}-${order.index}"))
    val result = requireNotNull(sheet.wind).heal(combat, state, trigger, inCombat = true)
    return copy(state = result.state, hit = null, damage = null, healed = result.healed, spellSave = null)
}

internal fun ActorRuntimeState.withWindCounter(sheet: CharacterSheet): ActorRuntimeState {
    val feature = sheet.wind ?: return this
    if (resources.any { it.pool == Pool.SECOND_WIND }) return this
    return copy(resources = resources + RuntimePool(Pool.SECOND_WIND, feature.maximum, feature.maximum))
}

@JvmRecord
internal data class WindResult(val face: Int, val healed: Int) {
    init {
        require(face in 1..10 && healed >= 0)
    }
}

internal fun CampaignSessionV2.restoringBreath(cmd: CampaignCommand, engine: CampaignBattle, combat: CombatEngine): CampaignSessionV2 {
    cmd.fields()
    require(base.phase == CampaignPhase.PLAY && base.active in actors && finale == null && freeForDecision(engine))
    val sheet = sheet(engine.armorTable)
    val actor = actor()
    val situation = CombatState(mapOf(sheet.hero to actor.toCombatant(sheet)))
    val trigger = Trigger(sheet.hero, sheet.hero, TurnId("wind-${base.revision}"))
    val result = requireNotNull(sheet.wind).heal(combat, situation, trigger, inCombat = false)
    val updated = actor.update(result.state.fighters.getValue(sheet.hero))
    return copy(
        actors = actors + (base.active to updated),
        windResult = WindResult(result.face, result.healed),
    )
}

internal fun CampaignSessionV2.windView(engine: CampaignBattle, free: Boolean): Map<String, Any?> = buildMap {
    if (base.active !in actors) return@buildMap
    val sheet = sheet(engine.armorTable)
    val feature = sheet.wind ?: return@buildMap
    if (free && feature.canHeal(actor().toCombatant(sheet), inCombat = false)) put("canSecondWind", true)
    windResult?.let { put("windResult", mapOf("face" to it.face, "healed" to it.healed)) }
    mindResult?.let { put("mindResult", mapOf("face" to it.face, "spent" to it.spent)) }
    tacticalMind?.let { put("tacticalMind", mapOf("roll" to it.roll, "dice" to it.dice, "total" to it.total)) }
}
