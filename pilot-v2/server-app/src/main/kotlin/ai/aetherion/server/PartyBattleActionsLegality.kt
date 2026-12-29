package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.Condition
import ai.aetherion.rules.canTakeNonMagicAction
import ai.aetherion.rules.walkingSpeed

/** Read-only pre-spend admission for the bounded open-ground group encounter. */
internal class PartyBattleActionsLegality(
    private val sheets: Map<ActorId, CharacterSheet>,
    speeds: Map<ActorId, Int>,
    private val profile: CampaignBattleProfile,
) {
    private val turns = PartyTurns(sheets, speeds, profile)

    fun speed(frame: CampaignBattleFrame) = turns.speed(frame.order.current)

    fun legal(frame: CampaignBattleFrame): List<String> = buildList {
        if (pending(frame)) return@buildList
        sheets[frame.order.current]?.let { sheet ->
            frame.rageOrder(sheet)?.let { add(it.name) }
            if (frame.canSecondWind(sheet)) add(BattleOrder.SECOND_WIND.name)
            if (frame.canSurge(sheet)) add(BattleOrder.ACTION_SURGE.name)
            addAll(frame.bonusMovementOrders(sheet, speed(frame)).map { it.name })
            addAll(monkStrikes(frame, sheet))
        }
        val unit = frame.state.fighters.getValue(frame.order.current)
        if (frame.state.canTakeNonMagicAction(frame.order.current)) {
            val attacks = attacks(frame, unit)
            addAll(attacks)
            if (frame.canOfferReckless(sheets[frame.order.current])) addAll(attacks.map { RECKLESS_PREFIX + it })
            add(BattleOrder.DISENGAGE.name)
            addAll(frame.defensiveOrders(speed(frame)).map { it.name })
            addAll(cures(frame))
        }
        addAll(spells(frame))
        if (canStand(frame, unit)) add(BattleOrder.STAND.name)
    }

    private fun monkStrikes(frame: CampaignBattleFrame, sheet: CharacterSheet): List<String> {
        val variants = frame.monkAttacks(sheet, profile).keys
        if (variants.isEmpty()) return emptyList()
        return (frame.state.fighters.keys - sheets.keys)
            .filter { frame.canReachForStrike(sheet.hero, it) }
            .flatMap { target -> variants.map { "${it.name}:${target.raw}" } }
    }

    private fun attacks(frame: CampaignBattleFrame, unit: Combatant): List<String> = buildList {
        val actor = frame.order.current
        frame.state.fighters.forEach { (target, recipient) ->
            if ((actor in sheets) != (target in sheets) && frame.canReachForStrike(unit.actor.id, recipient.actor.id)) {
                add("STRIKE:${target.raw}")
                sheets[actor]?.let { sheet ->
                    if (profile.armed(sheet)) add("WEAPON:${target.raw}")
                    val masteries = PartyWeaponMastery.legal(frame, sheet, target, profile)
                    addAll(masteries.map { "${it.name}:${target.raw}" })
                    if (profile.versatile(sheet)) {
                        add("WEAPON_2H:${target.raw}")
                        addAll(masteries.map { "${it.name}_2H:${target.raw}" })
                    }
                }
            }
        }
    }

    private fun spells(frame: CampaignBattleFrame): List<String> {
        val sheet = sheets[frame.order.current] ?: return emptyList()
        val enemies = frame.state.fighters.keys - sheets.keys
        val ordinary = sheet.spells.filter { it.resolution != SpellResolution.DARTS }.flatMap { spell ->
            frame.state.fighters.keys.filter { profile.casting.available(spell, sheet, frame, it, enemies) }
                .map { "${spell.name}:${it.raw}" }
        }
        return ordinary + profile.casting.missiles.orders(sheet, frame, enemies)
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

    fun standCost(frame: CampaignBattleFrame): Double = frame.state.walkingSpeed(frame.order.current, speed(frame)) / 2.0

    private fun canStand(frame: CampaignBattleFrame, unit: Combatant): Boolean {
        val blocking = setOf(Condition.GRAPPLED, Condition.RESTRAINED, Condition.PARALYZED, Condition.UNCONSCIOUS, Condition.PETRIFIED)
        return unit.actor.hp.value > 0 &&
            Condition.PRONE in unit.conditions &&
            unit.conditions.none { it in blocking } &&
            standCost(frame) > 0 &&
            unit.movementLeft >= standCost(frame)
    }
}
