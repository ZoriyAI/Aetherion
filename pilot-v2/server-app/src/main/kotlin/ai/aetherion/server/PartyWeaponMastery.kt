package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.SaveAbility
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.applyTimedMastery

internal enum class PartyWeaponMasteryOrder(val mastery: WeaponMastery) {
    SAP(WeaponMastery.SAP),
    VEX(WeaponMastery.VEX),
    SLOW(WeaponMastery.SLOW),
    PUSH5(WeaponMastery.PUSH),
    PUSH10(WeaponMastery.PUSH),
    TOPPLE(WeaponMastery.TOPPLE),
}

/** ADR-0050; SRD 5.2.1 p90. Admission surrounds the existing rules primitives. */
internal object PartyWeaponMastery {
    /** Called only after the shared strike admission checks target, reach, path, action and side. */
    fun legal(
        frame: CampaignBattleFrame,
        sheet: CharacterSheet,
        target: ActorId,
        profile: CampaignBattleProfile,
    ): List<PartyWeaponMasteryOrder> {
        if (!commoner(frame.state, target)) return emptyList()
        val trained = profile.trainedMastery(sheet) ?: return emptyList()
        return PartyWeaponMasteryOrder.entries.filter { order ->
            order.mastery == trained &&
                when (order) {
                    PartyWeaponMasteryOrder.PUSH5, PartyWeaponMasteryOrder.PUSH10 ->
                        PartyWeaponMasteryPush.destination(frame.state, sheet.hero, target, order) != null
                    PartyWeaponMasteryOrder.TOPPLE -> frame.state.fighters.getValue(target).actor.activeConcentrations.isEmpty()
                    else -> true
                }
        }
    }

    fun reactions(frame: CampaignBattleFrame, sheet: CharacterSheet?, profile: CampaignBattleProfile): List<WeaponMastery> {
        val progress = frame.passage ?: return emptyList()
        if (frame.state.window == null || sheet?.held == null) return emptyList()
        val trained = profile.trainedMastery(sheet) ?: return emptyList()
        if (trained in setOf(WeaponMastery.SAP, WeaponMastery.VEX, WeaponMastery.SLOW)) return listOf(trained)
        if (trained != WeaponMastery.TOPPLE) return emptyList()
        return if (PartyWeaponMasteryOrder.TOPPLE in legal(frame, sheet, progress.order.mover, profile)) {
            listOf(trained)
        } else {
            emptyList()
        }
    }

    fun resolve(
        state: CombatState,
        trigger: Trigger,
        sheet: CharacterSheet,
        order: PartyWeaponMasteryOrder,
        hit: Boolean,
        combat: CombatEngine,
    ): CombatState {
        if (!hit) return state
        return when (order) {
            PartyWeaponMasteryOrder.SAP -> state.applyTimedMastery(trigger.source, trigger.target, order.mastery)
            PartyWeaponMasteryOrder.VEX, PartyWeaponMasteryOrder.SLOW ->
                if ((state.impact?.taken ?: 0) > 0) state.applyTimedMastery(trigger.source, trigger.target, order.mastery) else state
            PartyWeaponMasteryOrder.TOPPLE -> topple(state, trigger, sheet, combat)
            PartyWeaponMasteryOrder.PUSH5, PartyWeaponMasteryOrder.PUSH10 ->
                PartyWeaponMasteryPush.resolve(state, trigger, order, combat)
        }
    }

    /** Only PartyBattle's reviewed Small/Medium commoners (SRD p275), never arbitrary creature traits. */
    private fun commoner(state: CombatState, target: ActorId): Boolean {
        val unit = state.fighters.getValue(target)
        return ResidentKey.entries.any { it.instance == target.raw } && unit.form == null && unit.creature == null
    }

    private fun topple(state: CombatState, trigger: Trigger, sheet: CharacterSheet, combat: CombatEngine): CombatState {
        val ability = CheckAbility.valueOf(requireNotNull(sheet.held).ability)
        val dc = DifficultyClass(8 + sheet.proficiencyBonus + sheet.abilityModifier(ability))
        // Only the reviewed commoner is admitted: Constitution 10, save +0, no Legendary Resistance (SRD p275).
        val saved = combat.apply(state, trigger, Effect.SavingThrow(0, dc, SaveAbility.CON))
        return if (requireNotNull(saved.test).success) saved else combat.apply(saved, trigger, Effect.ApplyCondition(Condition.PRONE))
    }
}
