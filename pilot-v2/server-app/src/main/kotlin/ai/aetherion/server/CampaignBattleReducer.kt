package ai.aetherion.server

import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger

internal class CampaignBattleReducer(
    private val sheet: CharacterSheet,
    private val profile: CampaignBattleProfile,
    private val speed: Int,
    private val combat: CombatEngine,
    private val dice: DicePort,
) {
    private val motion = CampaignBattleMovement(sheet, profile, combat)

    fun apply(frame: CampaignBattleFrame, order: BattleOrder): CampaignBattleFrame {
        val ready = frame.copy(healed = null)
        return when (order) {
            BattleOrder.STRIKE, BattleOrder.WEAPON -> strike(ready, order)
            BattleOrder.CURE_SELF -> profile.cure.perform(sheet, ready, combat)
            BattleOrder.APPROACH, BattleOrder.RETREAT -> motion.move(ready, order)
            BattleOrder.DISENGAGE -> ready.copy(state = spendAction(ready), disengaged = ready.disengaged + ready.order.current)
            BattleOrder.STAND -> stand(ready)
            BattleOrder.END_TURN -> advance(ready)
            BattleOrder.TRUCE -> ready.copy(truce = true)
            else -> resolvePending(ready, order)
        }
    }

    private fun resolvePending(frame: CampaignBattleFrame, order: BattleOrder): CampaignBattleFrame = when (order) {
        BattleOrder.ACCEPT, BattleOrder.ACCEPT_WEAPON, BattleOrder.DECLINE -> motion.answer(frame, order)
        BattleOrder.CONCENTRATION_SAVE -> motion.concentration(frame)
        BattleOrder.DEATH_SAVE -> deathSave(frame)
        else -> error("Expected a pending reaction or saving throw")
    }

    private fun strike(frame: CampaignBattleFrame, order: BattleOrder): CampaignBattleFrame {
        val attacker = frame.order.current
        val target = if (attacker == sheet.hero) profile.npc else sheet.hero
        val trigger = Trigger(attacker, target, turn(frame))
        val option = if (order == BattleOrder.WEAPON) profile.weapon(sheet) else profile.option(sheet, attacker)
        val paid = spendAction(frame)
        val attack = combat.apply(
            CampaignBattleArmor.apply(paid, sheet),
            trigger,
            Effect.AttackRoll(option.attackBonus, option.sight),
        )
        val hit = requireNotNull(attack.test).success
        val damage = Effect.DealDamage(option.strike, option.damageBonus, DamageBasis.ATTACK)
        val after = combat.apply(attack, trigger, damage)
        return frame.copy(state = CampaignBattleArmor.clear(after, sheet), hit = hit, damage = after.impact?.taken ?: 0)
    }

    private fun spendAction(frame: CampaignBattleFrame) = combat.apply(
        frame.state,
        Trigger(frame.order.current, frame.order.current, turn(frame)),
        Effect.SpendResource(Resource(Pool.ACTION)),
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

    private fun stand(frame: CampaignBattleFrame): CampaignBattleFrame {
        val actor = frame.order.current
        val unit = frame.state.fighters.getValue(actor)
        val cost = CampaignBattleView(sheet, profile, speed).standCost(frame)
        val upright = combat.apply(frame.state, Trigger(actor, actor, turn(frame)), Effect.RemoveCondition(Condition.PRONE))
        val paid = upright.fighters.getValue(actor).copy(movementLeft = unit.movementLeft - cost)
        return frame.copy(state = upright.copy(fighters = upright.fighters + (actor to paid)), hit = null, damage = null)
    }

    private fun turn(frame: CampaignBattleFrame) = TurnId("battle-${frame.order.round}-${frame.order.index}")
}
