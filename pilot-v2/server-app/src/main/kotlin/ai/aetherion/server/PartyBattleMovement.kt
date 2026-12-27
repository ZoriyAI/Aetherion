package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.Passage
import ai.aetherion.rules.PassageEngine
import ai.aetherion.rules.PassageProgress
import ai.aetherion.rules.PassageStep
import ai.aetherion.rules.Travel
import ai.aetherion.rules.gridStepCost

/** Trusted open-ground encounter adapter; PassageEngine owns crossing, reaction and movement costs. */
internal class PartyBattleMovement(
    private val sheets: Map<ActorId, CharacterSheet>,
    private val profile: CampaignBattleProfile,
    private val combat: CombatEngine,
) {
    private val passage = PassageEngine(combat)

    fun reactionMasteries(frame: CampaignBattleFrame) = PartyWeaponMastery.reactions(frame, sheets[frame.next], profile)

    fun legal(frame: CampaignBattleFrame): List<String> {
        if (!mobile(frame)) return emptyList()
        return buildList {
            frame.order.entries.map { it.actor }.filter { it != frame.order.current }.forEach { target ->
                for (order in listOf(BattleOrder.APPROACH, BattleOrder.RETREAT)) {
                    if (partyMovementDestination(frame, order, target) != null) add("${order.name}:${target.raw}")
                }
            }
        }
    }

    fun move(frame: CampaignBattleFrame, order: BattleOrder, target: ActorId): CampaignBattleFrame {
        require(mobile(frame))
        val destination = requireNotNull(partyMovementDestination(frame, order, target))
        val actor = frame.order.current
        val options = frame.order.entries.map { it.actor }.filter { it != actor && opposing(it, actor) }.map { reactor ->
            val sheet = sheets[reactor]
            val sight = frame.state.lines[reactor to actor] ?: profile.path
            val primary = if (sheet != null) {
                profile.option(sheet, reactor)
            } else {
                profile.option(sheets.values.first(), profile.npc).copy(reactor = reactor)
            }
            val alternate = sheet?.takeIf { it.held != null }?.let { profile.weapon(it).copy(sight = sight) }
            primary.copy(sight = sight, alternative = alternate)
        }
        val route = Passage(actor, turn(frame), Travel.Walk, listOf(PassageStep(destination, false, options)), actor in frame.disengaged)
        return finish(frame, passage.begin(frame.state.copy(test = null, impact = null), route))
    }

    fun answer(frame: CampaignBattleFrame, order: BattleOrder, mastery: WeaponMastery? = null): CampaignBattleFrame {
        require(order in listOf(BattleOrder.ACCEPT, BattleOrder.ACCEPT_WEAPON, BattleOrder.DECLINE))
        val progress = requireNotNull(frame.passage)
        val reactor = frame.next
        val sheet = sheets[reactor]
        if (mastery != null) {
            require(order == BattleOrder.ACCEPT_WEAPON && mastery in reactionMasteries(frame))
        }
        val clean = frame.state.copy(test = null, impact = null)
        val scoped = if (sheet == null) clean else CampaignBattleArmor.apply(clean, sheet)
        val accept = order != BattleOrder.DECLINE
        val result = passage.answer(
            progress.withState(scoped),
            reactor,
            frame.state.version,
            accept,
            order == BattleOrder.ACCEPT_WEAPON,
            mastery?.takeUnless { it == WeaponMastery.TOPPLE },
            if (mastery == WeaponMastery.TOPPLE) {
                { state, trigger ->
                    PartyWeaponMastery.resolve(state, trigger, requireNotNull(sheet), PartyWeaponMasteryOrder.TOPPLE, true, combat)
                }
            } else {
                null
            },
        )
        return finish(frame, result).copy(
            hit = if (accept) result.state.impact != null else null,
            damage = if (accept) result.state.impact?.taken ?: 0 else null,
        )
    }

    fun concentration(frame: CampaignBattleFrame): CampaignBattleFrame {
        val actor = requireNotNull(frame.state.awaitingConcentration).target
        // The only admitted resident baseline has Constitution 10 and no save proficiency.
        val bonus = sheets[actor]?.savingThrowBonus(CheckAbility.CON) ?: 0
        val progress = frame.passage
        if (progress != null) return finish(frame, passage.concentration(progress, actor, frame.state.version, bonus))
        return frame.copy(state = combat.concentrationSave(frame.state, actor, frame.state.version, bonus))
    }

    private fun mobile(frame: CampaignBattleFrame): Boolean {
        if (frame.state.metric != DistanceMetric.TACTICAL_GRID_5FT ||
            frame.state.window != null ||
            frame.state.awaitingConcentration != null ||
            frame.passage != null ||
            frame.deathSaveDue ||
            frame.truce
        ) {
            return false
        }
        val unit = frame.state.fighters.getValue(frame.order.current)
        val blocked = setOf(Condition.GRAPPLED, Condition.RESTRAINED, Condition.PARALYZED, Condition.UNCONSCIOUS, Condition.PETRIFIED)
        return unit.actor.hp.value > 0 && unit.conditions.none { it in blocked } && unit.movementLeft >= unit.gridStepCost(false).value
    }

    private fun opposing(first: ActorId, second: ActorId) = (first in sheets) != (second in sheets)

    private fun finish(frame: CampaignBattleFrame, progress: PassageProgress): CampaignBattleFrame {
        val state = sheets.values.fold(progress.state) { current, sheet -> CampaignBattleArmor.clear(current, sheet) }
        return frame.copy(
            state = state,
            passage = progress.withState(state).takeUnless { it.completed || it.stopped },
            hit = null,
            damage = null,
        )
    }

    private fun turn(frame: CampaignBattleFrame) = TurnId("battle-${frame.order.round}-${frame.order.index}")
}

internal fun partyMovementDestination(frame: CampaignBattleFrame, order: BattleOrder, target: ActorId): Point3? {
    require(order == BattleOrder.APPROACH || order == BattleOrder.RETREAT)
    val actor = frame.order.current
    if (target == actor || target !in frame.state.fighters) return null
    val unit = frame.state.fighters.getValue(actor)
    val toward = frame.state.fighters.getValue(target).point
    if (unit.point.z != toward.z) return null
    val distance = frame.state.metric.feet(unit.point, toward)
    if (order == BattleOrder.APPROACH && distance <= 5.0) return null
    val occupied = frame.state.fighters.filterKeys { it != actor }.values.map { it.point }.toSet()
    val fears = unit.instancesOf(Condition.FRIGHTENED).map { instance ->
        val origin = instance.source?.let { frame.state.fighters[it]?.point } ?: return null
        origin to frame.state.metric.feet(unit.point, origin)
    }
    return PartyBattleMovementGeometry.step(unit.point, toward, occupied, order == BattleOrder.APPROACH) { point ->
        fears.all { (origin, before) -> frame.state.metric.feet(point, origin) >= before }
    }
}
