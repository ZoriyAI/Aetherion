package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Skill
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.helpStabilize

/** Supplies earned sheet modifiers; [helpStabilize] alone owns the check, action cost and health change. */
internal fun CampaignBattleFrame.stabilize(sheet: CharacterSheet, combat: CombatEngine, target: ActorId): CampaignBattleFrame {
    val skills = sheet.skills()
    return copy(
        state = combat.helpStabilize(
            state,
            Trigger(order.current, target, TurnId("battle-${order.round}-${order.index}")),
            skills.bonus(Skill.MEDICINE, CheckAbility.WIS),
            skills.modifiers(Skill.MEDICINE, CheckAbility.WIS) + sheet.championCheckModifiers(Skill.MEDICINE, CheckAbility.WIS),
        ),
    )
}
