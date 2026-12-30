package ai.aetherion.server

import ai.aetherion.domain.DieSides
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.rules.LongRestProfile
import ai.aetherion.rules.ShortRest

/** Supplies typed feature rules and pact recovery to the shared rest policy, including interrupted long rests. */
internal object CampaignRestRecovery {
    fun shortRest(sheet: CharacterSheet, actor: ActorRuntimeState, rest: ShortRest): ActorRuntimeState =
        actor.update(rest.recoverFeatures(actor.toCombatant(sheet), profile(sheet, actor)))

    fun profile(sheet: CharacterSheet, actor: ActorRuntimeState): LongRestProfile {
        actor.toCombatant(sheet)
        return LongRestProfile(
            sheet.scores.constitution,
            sheet.maximumHp,
            List(sheet.level.value) { sheet.hitDie },
            actor.availableHitDice.map(::DieSides),
            actor.slots.filter { it.shortRestRecovery > 0 }
                .associate { SpellCircle(it.circle) to SlotCount(it.shortRestRecovery) },
            bardicInspiration = sheet.bardic,
        )
    }
}
