package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.Passage
import ai.aetherion.rules.PassageEngine
import ai.aetherion.rules.PassageProgress
import ai.aetherion.rules.PassageStep
import ai.aetherion.rules.Travel
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.gridStepCost

/** Trusted open-ground encounter adapter; PassageEngine owns crossing, reaction and movement costs. */
internal class PartyBattleMovement(
    private val sheets: Map<ActorId, CharacterSheet>,
    private val profile: CampaignBattleProfile,
    private val combat: CombatEngine,
) {
    private val passage = PassageEngine(combat, rebukeResponders(sheets.values))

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
            val alternate = sheet?.takeIf(profile::armed)?.let { profile.weapon(it).copy(sight = sight) }
            val martial = sheet?.let(profile::martialOptions).orEmpty().mapKeys { it.key.name }
            primary.copy(sight = sight, alternative = alternate, martialOptions = martial.mapValues { it.value.copy(sight = sight) })
        }
        val route = Passage(actor, turn(frame), Travel.Walk, listOf(PassageStep(destination, false, options)), actor in frame.disengaged)
        return finish(frame, passage.begin(frame.state.copy(test = null, impact = null), route))
    }

    fun answer(frame: CampaignBattleFrame, order: BattleOrder, mastery: WeaponMastery? = null): CampaignBattleFrame {
        val progress = requireNotNull(frame.passage)
        val reactor = frame.next
        val sheet = sheets[reactor]
        val weapon = validateAnswer(frame, order, mastery)
        val clean = frame.state.copy(test = null, impact = null)
        val scoped = if (sheet == null) clean else CampaignBattleArmor.apply(clean, sheet)
        val accept = order != BattleOrder.DECLINE
        val result = passage.answer(
            progress.withState(scoped),
            reactor,
            frame.state.version,
            accept,
            weapon,
            mastery?.takeUnless { it == WeaponMastery.TOPPLE },
            if (mastery == WeaponMastery.TOPPLE) topple(sheet) else null,
            twoHands = order == BattleOrder.ACCEPT_WEAPON_2H,
            sneak = if (accept && weapon) frame.sneakCandidate(profile, sheet, sheets.keys) else null,
            martial = order.name.takeIf { it.startsWith("ACCEPT_ART_") }?.removePrefix("ACCEPT_"),
        )
        return finish(frame, result).movementHit(result, accept)
    }

    fun finishSneak(frame: CampaignBattleFrame, use: Boolean): CampaignBattleFrame {
        val progress = requireNotNull(frame.passage)
        val pending = requireNotNull(progress.pendingSneak)
        val rider = if (pending.needsWeaponHit) topple(sheets[pending.trigger.source]) else null
        val result = passage.finishSneak(progress, pending.trigger.source, frame.state.version, use, rider)
        return finish(frame, result).movementHit(result, true)
    }

    private fun validateAnswer(frame: CampaignBattleFrame, order: BattleOrder, mastery: WeaponMastery?): Boolean {
        require(
            order in listOf(BattleOrder.ACCEPT, BattleOrder.ACCEPT_WEAPON, BattleOrder.ACCEPT_WEAPON_2H, BattleOrder.DECLINE) ||
                order.name.startsWith("ACCEPT_ART_"),
        )
        val weapon = order == BattleOrder.ACCEPT_WEAPON || order == BattleOrder.ACCEPT_WEAPON_2H
        if (order == BattleOrder.ACCEPT_WEAPON_2H) {
            val sheet = requireNotNull(sheets[frame.next])
            require(profile.versatile(sheet))
        }
        if (mastery != null) require(weapon && mastery in reactionMasteries(frame))
        return weapon
    }

    private fun topple(sheet: CharacterSheet?) = { state: CombatState, trigger: Trigger ->
        PartyWeaponMastery.resolve(state, trigger, requireNotNull(sheet), PartyWeaponMasteryOrder.TOPPLE, true, combat)
    }

    fun concentration(frame: CampaignBattleFrame): CampaignBattleFrame {
        val trigger = requireNotNull(frame.state.awaitingConcentration)
        val actor = trigger.target
        // The only admitted resident baseline has Constitution 10 and no save proficiency.
        val bonus = sheets[actor]?.savingThrowBonus(CheckAbility.CON) ?: 0
        val progress = frame.passage
        if (progress != null) return finish(frame, passage.concentration(progress, actor, frame.state.version, bonus))
        val saved = frame.copy(state = combat.concentrationSave(frame.state, actor, frame.state.version, bonus)).openNextMissileSave()
        return if (trigger.source !in sheets) saved.afterHostileHit(trigger, sheets[actor], profile.casting) else saved
    }

    private fun opposing(first: ActorId, second: ActorId) = (first in sheets) != (second in sheets)

    private fun finish(frame: CampaignBattleFrame, progress: PassageProgress): CampaignBattleFrame {
        val state = sheets.values.fold(progress.state) { current, sheet -> CampaignBattleArmor.clear(current, sheet) }
        return frame.copy(
            state = state,
            passage = progress.withState(state).takeUnless { it.completed || it.stopped },
            hit = null,
            damage = null,
            pendingSneak = progress.sneakDecision(),
        ).checkPassageDamage(sheets[progress.order.mover], profile.casting, passage)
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
