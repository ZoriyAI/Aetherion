package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.masteryAdjustedSpeed

/** Read-only pre-spend admission for the bounded open-ground group encounter. */
internal class PartyBattleActionsLegality(
    private val sheets: Map<ActorId, CharacterSheet>,
    private val speeds: Map<ActorId, Int>,
    private val profile: CampaignBattleProfile,
) {
    fun legal(frame: CampaignBattleFrame): List<String> = buildList {
        if (pending(frame)) return@buildList
        val unit = frame.state.fighters.getValue(frame.order.current)
        if (!unit.unableToAct && (unit.resources[Resource(Pool.ACTION)]?.left ?: 0) > 0) {
            addAll(attacks(frame, unit))
            add(BattleOrder.DISENGAGE.name)
            addAll(cures(frame))
        }
        addAll(spells(frame))
        if (canStand(frame, unit)) add(BattleOrder.STAND.name)
    }

    private fun attacks(frame: CampaignBattleFrame, unit: Combatant): List<String> = buildList {
        val actor = frame.order.current
        frame.state.fighters.forEach { (target, recipient) ->
            if ((actor in sheets) != (target in sheets) && canStrike(frame, unit, recipient)) {
                add("STRIKE:${target.raw}")
                if (sheets[actor]?.held != null) add("WEAPON:${target.raw}")
                sheets[actor]?.let { sheet ->
                    addAll(PartyWeaponMastery.legal(frame, sheet, target, profile).map { "${it.name}:${target.raw}" })
                }
            }
        }
    }

    private fun spells(frame: CampaignBattleFrame): List<String> {
        val sheet = sheets[frame.order.current] ?: return emptyList()
        val enemies = frame.state.fighters.keys - sheets.keys
        return sheet.spells.flatMap { spell ->
            frame.state.fighters.keys.filter { profile.casting.available(spell, sheet, frame, it, enemies) }
                .map { "${spell.name}:${it.raw}" }
        }
    }

    private fun cures(frame: CampaignBattleFrame): List<String> {
        val sheet = sheets[frame.order.current] ?: return emptyList()
        return frame.state.fighters.keys.filter { profile.cure.available(sheet, frame, it) }.map { "CURE:${it.raw}" }
    }

    private fun pending(frame: CampaignBattleFrame): Boolean = frame.truce ||
        frame.deathSaveDue ||
        frame.passage != null ||
        frame.state.window != null ||
        frame.state.awaitingConcentration != null

    private fun canStrike(frame: CampaignBattleFrame, unit: Combatant, target: Combatant): Boolean = target.actor.hp.value > 0 &&
        !target.death.dead &&
        frame.state.metric.feet(unit.point, target.point) <= 5.0 &&
        frame.state.lines[unit.actor.id to target.actor.id]?.directPath == true &&
        unit.instancesOf(Condition.CHARMED).none { it.source == target.actor.id }

    fun standCost(frame: CampaignBattleFrame): Double {
        val actor = frame.order.current
        val base = speeds.getValue(actor)
        val walking = sheets[actor]?.let { CampaignBattleArmor.speed(it, base) } ?: base
        val unit = frame.state.fighters.getValue(actor)
        val adjusted = frame.state.masteryAdjustedSpeed(actor, walking.toDouble())
        return (adjusted - 5 * unit.exhaustionLevel).coerceAtLeast(0.0) / 2.0
    }

    private fun canStand(frame: CampaignBattleFrame, unit: Combatant): Boolean {
        val blocking = setOf(Condition.GRAPPLED, Condition.RESTRAINED, Condition.PARALYZED, Condition.UNCONSCIOUS, Condition.PETRIFIED)
        return unit.actor.hp.value > 0 &&
            Condition.PRONE in unit.conditions &&
            unit.conditions.none { it in blocking } &&
            standCost(frame) > 0 &&
            unit.movementLeft >= standCost(frame)
    }
}
