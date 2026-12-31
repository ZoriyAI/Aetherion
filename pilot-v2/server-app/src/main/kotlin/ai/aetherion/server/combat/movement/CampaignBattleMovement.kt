package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Passage
import ai.aetherion.rules.PassageEngine
import ai.aetherion.rules.PassageProgress
import ai.aetherion.rules.PassageStep
import ai.aetherion.rules.Travel

internal class CampaignBattleMovement(
    private val sheet: CharacterSheet,
    private val profile: CampaignBattleProfile,
    private val combat: CombatEngine,
) {
    private val passage = PassageEngine(combat, rebukeResponders(listOf(sheet)))

    fun move(frame: CampaignBattleFrame, order: BattleOrder): CampaignBattleFrame {
        val actor = frame.order.current
        val other = if (actor == sheet.hero) profile.npc else sheet.hero
        val destination = frame.duelDestination(other, order)
        val alternate = if (other == sheet.hero && profile.armed(sheet)) profile.weapon(sheet) else null
        val sight = frame.state.lines[other to actor] ?: profile.path
        val martial = if (other == sheet.hero) profile.martialOptions(sheet).mapKeys { it.key.name } else emptyMap()
        val offer = profile.option(sheet, other).copy(
            sight = sight,
            alternative = alternate?.copy(sight = sight),
            martialOptions = martial.mapValues { it.value.copy(sight = sight) },
        )
        val step = PassageStep(destination, false, listOf(offer))
        val route = Passage(actor, turn(frame), Travel.Walk, listOf(step), actor in frame.disengaged)
        return finish(frame, passage.begin(frame.state.copy(test = null, impact = null), route))
    }

    fun answer(frame: CampaignBattleFrame, order: BattleOrder): CampaignBattleFrame {
        require(
            order in listOf(BattleOrder.ACCEPT, BattleOrder.ACCEPT_WEAPON, BattleOrder.ACCEPT_WEAPON_2H, BattleOrder.DECLINE) ||
                order.name.startsWith("ACCEPT_ART_"),
        )
        val accept = order != BattleOrder.DECLINE
        val progress = requireNotNull(frame.passage)
        val penalized = progress.withState(CampaignBattleArmor.apply(frame.state, sheet))
        val twoHands = order == BattleOrder.ACCEPT_WEAPON_2H
        val chosen = twoHands || order == BattleOrder.ACCEPT_WEAPON
        val sneak = if (accept && chosen) frame.sneakCandidate(profile, sheet.takeIf { frame.next == it.hero }, setOf(sheet.hero)) else null
        val result = passage.answer(
            penalized,
            frame.next,
            frame.state.version,
            accept,
            chosen,
            twoHands = twoHands,
            sneak = sneak,
            martial = order.name.takeIf { it.startsWith("ACCEPT_ART_") }?.removePrefix("ACCEPT_"),
        )
        return finish(frame, result).movementHit(result, accept)
    }

    fun finishSneak(frame: CampaignBattleFrame, use: Boolean): CampaignBattleFrame {
        val progress = requireNotNull(frame.passage)
        val actor = requireNotNull(progress.pendingSneak).trigger.source
        val result = passage.finishSneak(progress, actor, frame.state.version, use)
        return finish(frame, result).movementHit(result, true)
    }

    fun concentration(frame: CampaignBattleFrame): CampaignBattleFrame {
        val trigger = requireNotNull(frame.state.awaitingConcentration)
        val actor = trigger.target
        require(actor == sheet.hero)
        val bonus = sheet.savingThrowBonus(CheckAbility.CON)
        val progress = frame.passage
        if (progress != null) return finish(frame, passage.concentration(progress, actor, frame.state.version, bonus))
        val saved = frame.copy(state = combat.concentrationSave(frame.state, actor, frame.state.version, bonus))
        return if (trigger.source == profile.npc) saved.afterHostileHit(trigger, sheet, profile.casting) else saved
    }

    private fun finish(frame: CampaignBattleFrame, progress: PassageProgress): CampaignBattleFrame {
        val state = CampaignBattleArmor.clear(progress.state, sheet)
        return frame.copy(
            state = state,
            passage = progress.withState(state).takeUnless {
                it.completed || it.stopped
            },
            hit = null,
            damage = null,
            pendingSneak = progress.sneakDecision(),
        ).checkPassageDamage(sheet, profile.casting, passage)
    }

    private fun turn(frame: CampaignBattleFrame) = TurnId("battle-${frame.order.round}-${frame.order.index}")
}

/** The menu and the passage engine must agree on the exact destination. */
internal fun CampaignBattleFrame.duelDestination(other: ActorId, order: BattleOrder): Point3 {
    require(order == BattleOrder.APPROACH || order == BattleOrder.RETREAT)
    val from = state.fighters.getValue(this.order.current).point
    val toward = state.fighters.getValue(other).point
    val direction = if (toward.x > from.x) 1 else -1
    val factor = if (order == BattleOrder.APPROACH) 1 else -1
    return from.copy(x = from.x + direction * factor * 5.0)
}
