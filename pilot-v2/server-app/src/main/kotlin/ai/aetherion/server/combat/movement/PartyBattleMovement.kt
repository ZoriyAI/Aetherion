package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.Passage
import ai.aetherion.rules.PassageEngine
import ai.aetherion.rules.PassageProgress
import ai.aetherion.rules.PassageStep
import ai.aetherion.rules.Travel
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.allowsWillingDirection
import ai.aetherion.rules.canPayGridStep

/** Trusted open-ground encounter adapter; PassageEngine owns crossing, reaction and movement costs. */
internal class PartyBattleMovement(
    private val sheets: Map<ActorId, CharacterSheet>,
    private val profile: CampaignBattleProfile,
    private val combat: CombatEngine,
) {
    private val responses = PartyPassageResponses(sheets, profile)
    private val passage = PassageEngine(combat, rebukeResponders(sheets.values))

    fun reactionMasteries(frame: CampaignBattleFrame) = PartyWeaponMastery.reactions(frame, sheets[frame.next], profile)

    /** Targeted movement stays available to residents; free grid-neighbor choices belong only to party heroes. */
    fun legal(frame: CampaignBattleFrame): List<String> {
        if (!gridMobile(frame)) return emptyList()
        return buildList {
            if (frame.order.current in sheets) {
                addAll(frame.gridDestinations().keys)
                addAll(frame.crossings(sheets.keys).keys)
            }
            frame.order.entries.map { it.actor }.filter { it != frame.order.current }.forEach { target ->
                for (order in listOf(BattleOrder.APPROACH, BattleOrder.RETREAT)) {
                    if (partyMovementDestination(frame, order, target) != null) add("${order.name}:${target.raw}")
                }
            }
        }
    }

    /** Existing target-relative movement shares the same passage executor as the human-selected grid step. */
    fun move(frame: CampaignBattleFrame, order: BattleOrder, target: ActorId): CampaignBattleFrame {
        require(gridMobile(frame))
        val destination = requireNotNull(partyMovementDestination(frame, order, target))
        return traverse(frame, destination)
    }

    /** A human-selected grid neighbor uses the same passage and reaction queue as targeted movement. */
    fun step(frame: CampaignBattleFrame, order: BattleOrder): CampaignBattleFrame {
        require(gridMobile(frame) && frame.order.current in sheets && order.name in gridOrderKeys)
        return traverse(frame, requireNotNull(frame.gridDestinations()[order.name]))
    }

    fun options(frame: CampaignBattleFrame) = responses.options(frame)

    fun cross(frame: CampaignBattleFrame, key: String): CampaignBattleFrame {
        val route = requireNotNull(frame.crossings(sheets.keys)[key])
        return traverse(frame, route.middle, route.end)
    }

    private fun traverse(frame: CampaignBattleFrame, vararg destinations: Point3): CampaignBattleFrame {
        val actor = frame.order.current
        val route = Passage(
            actor,
            turn(frame),
            Travel.Walk,
            destinations.map { PassageStep(it, false, options(frame)) },
            actor in frame.disengaged,
        )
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
    if (order == BattleOrder.APPROACH && frame.state.metric.within(unit.point, toward, Feet(5))) return null
    val occupied = frame.state.fighters.filterKeys { it != actor }.values.map { it.point }.toSet()
    return PartyBattleMovementGeometry.step(unit.point, toward, occupied, order == BattleOrder.APPROACH) { from, to ->
        frame.state.allowsWillingDirection(actor, from, to)
    }
}

/** Shared campaign suspension and movement-budget gate; grid admission and party execution consume it. */
internal fun gridMobile(frame: CampaignBattleFrame): Boolean {
    if (frame.state.metric != DistanceMetric.TACTICAL_GRID_5FT ||
        frame.waitingForCombatChoice() ||
        frame.passage != null ||
        frame.deathSaveDue ||
        frame.truce
    ) {
        return false
    }
    val unit = frame.state.fighters.getValue(frame.order.current)
    return unit.canPayGridStep(false)
}

/** Resolve only a server-listed direction or a target-relative order. */
internal fun PartyBattleMovement.executeMove(frame: CampaignBattleFrame, key: String): CampaignBattleFrame {
    if (key in crossingKeys) return cross(frame, key)
    val order = BattleOrder.valueOf(key.substringBefore(':'))
    return if (key in gridOrderKeys) step(frame, order) else move(frame, order, ActorId(key.substringAfter(':')))
}

/** Bind the opposing side's sight, weapon and martial alternatives in initiative order. */
private class PartyPassageResponses(private val sheets: Map<ActorId, CharacterSheet>, private val profile: CampaignBattleProfile) {
    /** Shared by actual passage and public step projection; preview never rolls or creates a combat engine. */
    fun options(frame: CampaignBattleFrame): List<MeleeOption> {
        val actor = frame.order.current
        return frame.order.entries.map { it.actor }.filter { it != actor && opposing(it, actor) }.map { reactor ->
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
    }

    private fun opposing(first: ActorId, second: ActorId) = (first in sheets) != (second in sheets)
}
