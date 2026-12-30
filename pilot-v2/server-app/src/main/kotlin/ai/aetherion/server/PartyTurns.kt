package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.skipSpellTurn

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
        var state = frame.state
        repeat(order.entries.size) {
            order = order.advance()
            val id = order.current
            val unit = state.fighters.getValue(id)
            val needsSave = id in sheets && needsSave(unit)
            if (unit.actor.hp.value > 0 || needsSave) {
                return CampaignBattleFrame(
                    order.startTurn(state, speed(id), dice),
                    order,
                    disengaged = frame.disengaged - id,
                    deathSaveDue = needsSave,
                    willing = frame.willing,
                    bardicDice = frame.bardicDice,
                    bardicStartSeconds = frame.bardicStartSeconds,
                )
            }
            state = state.skipSpellTurn(id)
        }
        error("No remaining participant in a live encounter")
    }

    /** Delegates the save and tracked movement reconciliation to the shared [resolveDeathSave] adapter. */
    fun deathSave(frame: CampaignBattleFrame, combat: CombatEngine): CampaignBattleFrame = frame.resolveDeathSave(combat)
}

internal fun CampaignBattleFrame.waitingForCombatChoice() =
    pendingBardic != null || pendingSneak != null || pendingBeams != null || reacting || state.awaitingConcentration != null
