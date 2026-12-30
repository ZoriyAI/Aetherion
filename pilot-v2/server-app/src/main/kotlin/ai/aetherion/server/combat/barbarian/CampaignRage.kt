package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.BarbarianRage
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.HeroArmorCategory
import ai.aetherion.rules.MasteryTurn
import ai.aetherion.rules.Pool
import ai.aetherion.rules.RageState
import ai.aetherion.rules.TimedMasteries

internal val CharacterSheet.rageFeature: BarbarianRage?
    get() = if (basis == ClassBasis.BARBARIAN) BarbarianRage(level) else null

internal val CharacterSheet.heavyArmor: Boolean
    get() = armor?.category == HeroArmorCategory.HEAVY

internal fun CampaignBattleFrame.rageOrder(sheet: CharacterSheet): BattleOrder? {
    if (!canIssueRageOrder(sheet.hero)) return null
    val feature = sheet.rageFeature ?: return null
    return when {
        feature.canStart(state, sheet.hero, sheet.heavyArmor) -> BattleOrder.RAGE
        feature.canExtend(state, sheet.hero) -> BattleOrder.EXTEND_RAGE
        else -> null
    }
}

private fun CampaignBattleFrame.canIssueRageOrder(hero: ActorId): Boolean =
    !truce && !deathSaveDue && passage == null && order.current == hero && next == hero

internal fun CampaignBattleFrame.useRage(sheet: CharacterSheet, choice: BattleOrder): CampaignBattleFrame {
    require(rageOrder(sheet) == choice)
    val feature = requireNotNull(sheet.rageFeature)
    val changed = when (choice) {
        BattleOrder.RAGE -> feature.start(state, sheet.hero, sheet.heavyArmor)
        BattleOrder.EXTEND_RAGE -> feature.extend(state, sheet.hero)
        else -> error("Unexpected Rage order")
    }
    return copy(state = changed, hit = null, damage = null, healed = null, spellSave = null)
}

/** Ordinals, never wall-clock time. A pause, reaction or phone handoff cannot tick this clock. */
@JvmRecord
internal data class RuntimeRage(val started: Int, val current: Int, val expires: Int) {
    init {
        require(current in started..expires && expires.toLong() - current <= 1L)
        require(current.toLong() - started < 100L)
        effect()
    }
    fun effect() = RageState(MasteryTurn(started), MasteryTurn(expires))
}

internal fun ActorRuntimeState.withRageCounter(sheet: CharacterSheet): ActorRuntimeState {
    val feature = sheet.rageFeature ?: return this
    if (resources.any { it.pool == Pool.RAGE }) return this
    return copy(resources = resources + RuntimePool(Pool.RAGE, feature.maximum, feature.maximum))
}

internal fun ActorRuntimeState.afterCombatStep(frame: CampaignBattleFrame): ActorRuntimeState {
    val id = ActorId(hero)
    return update(frame.state.fighters.getValue(id), frame.state.timedMasteries.turnsStarted[id]?.value)
}

/** Keep the same ten-minute ceiling when entering initiative from an ongoing scene. */
internal fun CombatState.resumeRageTurns(actors: List<ActorRuntimeState>): CombatState {
    val started = actors.mapNotNull { actor ->
        actor.rageClock?.let {
            // If the next scene turn is already open, startTurn must enter that turn exactly once.
            ActorId(actor.hero) to MasteryTurn(minOf(it.current, it.expires - 1))
        }
    }.toMap()
    return if (started.isEmpty()) this else copy(timedMasteries = TimedMasteries(turnsStarted = started))
}
