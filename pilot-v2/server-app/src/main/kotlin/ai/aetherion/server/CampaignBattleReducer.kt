package ai.aetherion.server

import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.payMovement
import ai.aetherion.rules.spendNonMagicAction

internal class CampaignBattleReducer(
    private val sheet: CharacterSheet,
    private val profile: CampaignBattleProfile,
    private val speed: Int,
    private val combat: CombatEngine,
    private val dice: DicePort,
) {
    private val motion = CampaignBattleMovement(sheet, profile, combat)
    private val view = CampaignBattleView(sheet, profile, speed)

    fun apply(frame: CampaignBattleFrame, order: BattleOrder): CampaignBattleFrame {
        val ready = frame.beforeStrikeDecision(order.name).copy(healed = null)
        return when (order) {
            BattleOrder.STRIKE, BattleOrder.WEAPON, BattleOrder.WEAPON_2H,
            BattleOrder.RECKLESS_STRIKE, BattleOrder.RECKLESS_WEAPON, BattleOrder.RECKLESS_WEAPON_2H,
            -> strike(ready, order)
            BattleOrder.CURE_SELF, BattleOrder.SECOND_WIND, BattleOrder.ACTION_SURGE, BattleOrder.RAGE, BattleOrder.EXTEND_RAGE,
            BattleOrder.CUNNING_DASH, BattleOrder.CUNNING_DISENGAGE,
            BattleOrder.PATIENT_DEFENSE, BattleOrder.PATIENT_DEFENSE_FOCUS,
            BattleOrder.STEP_OF_WIND, BattleOrder.STEP_OF_WIND_FOCUS,
            -> useFeature(ready, order)
            BattleOrder.APPROACH, BattleOrder.RETREAT, BattleOrder.STAND -> move(ready, order)
            BattleOrder.DISENGAGE -> ready.copy(state = spendAction(ready), disengaged = ready.disengaged + ready.order.current)
            BattleOrder.DASH, BattleOrder.DODGE -> ready.defend(combat, order, view.baseSpeed(ready))
            BattleOrder.END_TURN -> advance(ready)
            BattleOrder.TRUCE -> ready.copy(truce = true)
            else -> resolveOther(ready, order)
        }
    }

    private fun useFeature(frame: CampaignBattleFrame, order: BattleOrder): CampaignBattleFrame = when (order) {
        BattleOrder.RAGE, BattleOrder.EXTEND_RAGE -> frame.useRage(sheet, order)
        BattleOrder.ACTION_SURGE -> frame.actionSurge(sheet)
        BattleOrder.SECOND_WIND -> frame.secondWind(sheet, combat)
        BattleOrder.CURE_SELF -> profile.cure.perform(sheet, frame, combat)
        else -> frame.bonusMove(sheet, view.baseSpeed(frame), order)
    }

    private fun resolveOther(frame: CampaignBattleFrame, order: BattleOrder): CampaignBattleFrame = when (order) {
        BattleOrder.HELLISH_REBUKE, BattleOrder.DECLINE_REBUKE -> frame.answerRebuke(sheet, order.name, profile.casting, combat)
        in monkChoices -> frame.monkStrike(sheet, profile, combat, profile.npc, order)
        in martialReactionOrders, BattleOrder.ACCEPT, BattleOrder.ACCEPT_WEAPON, BattleOrder.ACCEPT_WEAPON_2H,
        BattleOrder.DECLINE,
        -> motion.answer(frame, order)
        BattleOrder.SNEAK_ATTACK, BattleOrder.SKIP_SNEAK -> {
            val use = order == BattleOrder.SNEAK_ATTACK
            if (requireNotNull(frame.pendingSneak).opportunity) motion.finishSneak(frame, use) else frame.finishStrike(sheet, combat, use)
        }
        BattleOrder.CONCENTRATION_SAVE -> motion.concentration(frame)
        BattleOrder.DEATH_SAVE -> deathSave(frame)
        else -> error("Expected a pending reaction or saving throw")
    }

    private fun strike(frame: CampaignBattleFrame, choice: BattleOrder): CampaignBattleFrame {
        val order = BattleOrder.valueOf(choice.name.removePrefix(RECKLESS_PREFIX))
        val attacker = frame.order.current
        val target = if (attacker == sheet.hero) profile.npc else sheet.hero
        val trigger = Trigger(attacker, target, turn(frame))
        val option = if (order == BattleOrder.STRIKE) {
            profile.option(sheet, attacker)
        } else {
            profile.weapon(sheet, order == BattleOrder.WEAPON_2H)
        }
        val paid = spendAction(frame)
        val attack = combat.apply(
            CampaignBattleArmor.apply(paid, sheet),
            trigger,
            option.meleeRoll(reckless = choice != order),
        )
        val sneak = if (order == BattleOrder.STRIKE) null else frame.sneakCandidate(profile, sheet, emptySet())
        val hit = WeaponHit(trigger, option).resolve(frame.copy(state = attack), combat, sheet, sneak)
        return if (attacker == profile.npc) hit.afterHostileHit(trigger, sheet, profile.casting) else hit
    }

    private fun spendAction(frame: CampaignBattleFrame) = combat.spendNonMagicAction(
        frame.state,
        Trigger(frame.order.current, frame.order.current, turn(frame)),
    )

    private fun advance(frame: CampaignBattleFrame): CampaignBattleFrame {
        val order = frame.order.advance()
        val walking = if (order.current == sheet.hero) CampaignBattleArmor.speed(sheet, speed) else profile.npcSpeed
        val ready = order.startTurn(frame.state, walking.toDouble(), dice)
        val unit = ready.fighters.getValue(order.current)
        return frame.copy(
            state = ready,
            order = order,
            passage = null,
            disengaged = frame.disengaged - order.current,
            deathSaveDue = unit.actor.hp.value == 0 && !unit.death.dead && !unit.death.stable,
            hit = null,
            damage = null,
        )
    }

    private fun deathSave(frame: CampaignBattleFrame): CampaignBattleFrame {
        val actor = frame.order.current
        val after = combat.apply(frame.state, Trigger(actor, actor, turn(frame)), Effect.DeathSave(0))
        val unit = after.fighters.getValue(actor)
        val walking = (CampaignBattleArmor.speed(sheet, speed) - 5 * unit.exhaustionLevel).coerceAtLeast(0)
        val recovered = unit.actor.hp.value > 0
        val ready = if (recovered) {
            after.copy(fighters = after.fighters + (actor to unit.copy(movementLeft = walking.toDouble())))
        } else {
            after
        }
        return frame.copy(state = ready, deathSaveDue = false, hit = null, damage = null)
    }

    private fun move(frame: CampaignBattleFrame, order: BattleOrder): CampaignBattleFrame {
        if (order != BattleOrder.STAND) return motion.move(frame, order)
        val actor = frame.order.current
        val cost = view.standCost(frame)
        val upright = combat.apply(frame.state, Trigger(actor, actor, turn(frame)), Effect.RemoveCondition(Condition.PRONE))
        return frame.copy(state = upright.payMovement(actor, cost), hit = null, damage = null)
    }

    private fun turn(frame: CampaignBattleFrame) = TurnId("battle-${frame.order.round}-${frame.order.index}")
}
