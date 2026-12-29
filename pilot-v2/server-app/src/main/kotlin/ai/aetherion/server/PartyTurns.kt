package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.masteryAdjustedSpeed

internal class PartyTurns(
    private val sheets: Map<ActorId, CharacterSheet>,
    private val speeds: Map<ActorId, Int>,
    private val profile: CampaignBattleProfile,
) {
    fun speed(id: ActorId): Double = sheets[id]?.let {
        CampaignBattleArmor.speed(it, speeds.getValue(id)).toDouble()
    } ?: profile.npcSpeed.toDouble()

    private fun needsSave(unit: ai.aetherion.rules.Combatant) = unit.actor.hp.value == 0 && !unit.death.dead && !unit.death.stable

    fun outcome(frame: CampaignBattleFrame): EncounterResult? {
        val heroes = frame.state.fighters.filterKeys { it in sheets }.values
        val foes = frame.state.fighters.filterKeys { it !in sheets }.values
        return when {
            frame.waitingForCombatChoice() -> null
            heroes.all { it.death.dead } -> EncounterResult.HERO_DEAD
            heroes.none { it.actor.hp.value > 0 } && !heroes.any(::needsSave) -> EncounterResult.HERO_STABLE
            heroes.any(::needsSave) -> null
            foes.none { it.actor.hp.value > 0 } -> EncounterResult.NPC_DOWN
            frame.truce -> EncounterResult.TRUCE
            else -> null
        }
    }

    fun allowed(frame: CampaignBattleFrame): List<String> = buildList {
        val fighters = frame.state.fighters
        val finalFoe = fighters.count { (id, unit) -> id !in sheets && unit.actor.hp.value > 0 } == 1
        val stable = fighters.filterKeys { it in sheets }.values.all { it.actor.hp.value > 0 || it.death.stable || it.death.dead }
        if (frame.next !in sheets && fighters.getValue(frame.next).actor.hp.value > 0 && finalFoe && stable) add("TRUCE")
        add("END_TURN")
    }

    /** A reaction can drop the moving commoner before the step finishes. No further NPC decision is due. */
    fun afterInterrupt(frame: CampaignBattleFrame, dice: DicePort): CampaignBattleFrame {
        val mover = frame.order.current
        if (mover in sheets || frame.state.fighters.getValue(mover).actor.hp.value > 0) return frame
        if (frame.waitingForCombatChoice() || outcome(frame) != null) return frame
        return advance(frame, dice).copy(hit = frame.hit, damage = frame.damage, rebukeResult = frame.rebukeResult)
    }

    fun advance(frame: CampaignBattleFrame, dice: DicePort): CampaignBattleFrame {
        var order = frame.order
        repeat(order.entries.size) {
            order = order.advance()
            val id = order.current
            val unit = frame.state.fighters.getValue(id)
            val needsSave = id in sheets && needsSave(unit)
            if (unit.actor.hp.value > 0 || needsSave) {
                return CampaignBattleFrame(
                    order.startTurn(frame.state, speed(id), dice),
                    order,
                    disengaged = frame.disengaged - id,
                    deathSaveDue = needsSave,
                    willing = frame.willing,
                    bardicDice = frame.bardicDice,
                    bardicStartSeconds = frame.bardicStartSeconds,
                )
            }
        }
        error("No remaining participant in a live encounter")
    }

    fun deathSave(frame: CampaignBattleFrame, combat: CombatEngine): CampaignBattleFrame {
        val id = frame.order.current
        val trigger = Trigger(id, id, TurnId("battle-${frame.order.round}-${frame.order.index}"))
        val result = combat.apply(frame.state, trigger, Effect.DeathSave(0))
        val unit = result.fighters.getValue(id)
        val walking = (result.masteryAdjustedSpeed(id, speed(id)) - 5 * unit.exhaustionLevel).coerceAtLeast(0.0)
        val actor = if (unit.actor.hp.value > 0) unit.copy(movementLeft = walking) else unit
        return frame.copy(state = result.copy(fighters = result.fighters + (id to actor)), deathSaveDue = false)
    }
}

internal fun CampaignBattleFrame.waitingForCombatChoice() =
    pendingBardic != null || pendingSneak != null || reacting || state.awaitingConcentration != null
