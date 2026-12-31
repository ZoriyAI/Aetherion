package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.canAttack
import ai.aetherion.rules.canHelpAttack
import ai.aetherion.rules.canHelpStabilize
import ai.aetherion.rules.canTakeNonMagicAction

/** Read-only pre-spend admission for the bounded open-ground group encounter. */
internal class PartyBattleActionsLegality(
    private val sheets: Map<ActorId, CharacterSheet>,
    speeds: Map<ActorId, Int>,
    private val profile: CampaignBattleProfile,
) {
    private val turns = PartyTurns(sheets, speeds, profile)

    fun speed(frame: CampaignBattleFrame) = turns.speed(frame.order.current)

    /** Attack continuation admits only attacks; Help, spells, cures and defensive actions retain their own admission. */
    fun legal(frame: CampaignBattleFrame): List<String> = buildList {
        if (pending(frame)) return@buildList
        sheets[frame.order.current]?.let { addAll(featureOrders(frame, it)) }
        val unit = frame.state.fighters.getValue(frame.order.current)
        if (frame.state.canAttack(frame.order.current)) {
            val attacks = attacks(frame, unit)
            addAll(attacks)
            if (frame.canOfferReckless(sheets[frame.order.current])) addAll(attacks.map { RECKLESS_PREFIX + it })
        }
        if (frame.state.canTakeNonMagicAction(frame.order.current)) {
            add(BattleOrder.DISENGAGE.name)
            addAll(frame.defensiveOrders(speed(frame)).map { it.name })
            addAll(cures(frame))
        }
        addAll(attackHelp(frame))
        addAll(stabilization(frame))
        addAll(spells(frame))
        if (frame.canStand(speed(frame))) add(BattleOrder.STAND.name)
    }

    /** The trusted encounter side supplies identities; the rules core owns every Help admission check. */
    private fun attackHelp(frame: CampaignBattleFrame): List<String> {
        val helper = frame.order.current
        val side = frame.attackHelpSide(sheets.keys)
        return frame.state.fighters.keys.filter { frame.state.canHelpAttack(helper, it, side) }
            .map { "HELP_ATTACK:${it.raw}" }
    }

    /** Only the trusted party side is offered; the shared core validates contact, dying status and action admission. */
    private fun stabilization(frame: CampaignBattleFrame): List<String> {
        val helper = frame.order.current
        if (helper !in sheets) return emptyList()
        return sheets.keys.filter { frame.state.canHelpStabilize(helper, it) }.map { "HELP_STABILIZE:${it.raw}" }
    }

    /** Feature and Bonus Action choices are independent of the remaining attacks in a paid Attack action. */
    private fun featureOrders(frame: CampaignBattleFrame, sheet: CharacterSheet): List<String> = buildList {
        addAll(frame.fontOrders(sheet))
        frame.rageOrder(sheet)?.let { add(it.name) }
        if (frame.canSecondWind(sheet)) add(BattleOrder.SECOND_WIND.name)
        if (frame.canSurge(sheet)) add(BattleOrder.ACTION_SURGE.name)
        addAll(frame.bonusMovementOrders(sheet, speed(frame)).map { it.name })
        addAll(monkStrikes(frame, sheet))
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
        return profile.casting.orders(sheet, frame, enemies)
    }

    private fun cures(frame: CampaignBattleFrame): List<String> {
        val sheet = sheets[frame.order.current] ?: return emptyList()
        return profile.cure.orders(sheet, frame)
    }

    private fun pending(frame: CampaignBattleFrame): Boolean = frame.truce ||
        frame.deathSaveDue ||
        frame.passage != null ||
        frame.state.window != null ||
        frame.state.awaitingConcentration != null

    fun standCost(frame: CampaignBattleFrame): Double = frame.standingCost(speed(frame))
}
