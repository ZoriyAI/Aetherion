package ai.aetherion.server

import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.modifier
import ai.aetherion.rules.BardicDie
import ai.aetherion.rules.BardicInspiration
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import ai.aetherion.rules.TestResult
import ai.aetherion.rules.Trigger

/** Play and rest use the current level. Advancement previews the same feature at the next level. */
internal fun CharacterSheet.bardicAt(at: CharacterLevel, values: AbilityScores = scores): BardicInspiration? =
    if (basis == ClassBasis.BARD) BardicInspiration(at, values.charisma.modifier()) else null

internal val CharacterSheet.bardic: BardicInspiration?
    get() = bardicAt(level)

/** The campaign clock has minute resolution. Expirations are stored in world seconds. */
private fun Long.worldSeconds() = Math.multiplyExact(this, 60L)

@JvmRecord
internal data class StoredBardicDie(val source: String, val sides: Int, val expiresAt: Long) {
    fun die(recipient: String) = BardicDie(ActorId(source), ActorId(recipient), DieSides(sides), expiresAt)
    init {
        require(source.matches(Regex("p[1-4]")) && sides in setOf(6, 8, 10, 12) && expiresAt >= 3600)
    }
}

@JvmRecord
internal data class BardicOffer(val check: TacticalMindWindow, val mindFace: Int?) {
    init {
        require(mindFace == null || mindFace in 1..10)
    }
}

@JvmRecord
internal data class BardicGrantReceipt(val target: String, val sides: Int, val expiresAt: Long) {
    init {
        require(target.matches(Regex("p[1-4]")) && sides in setOf(6, 8, 10, 12) && expiresAt >= 3600)
    }
}

@JvmRecord
internal data class BardicResult(val face: Int, val sides: Int, val success: Boolean, val mindFace: Int?) {
    init {
        require(sides in setOf(6, 8, 10, 12) && face in 1..sides)
        require(mindFace == null || mindFace in 1..10)
    }
}

internal fun ActorRuntimeState.withBardicCounter(sheet: CharacterSheet): ActorRuntimeState {
    val feature = sheet.bardic ?: return this
    if (resources.any { it.pool == Pool.BARDIC_INSPIRATION }) return this
    return copy(resources = resources + RuntimePool(Pool.BARDIC_INSPIRATION, feature.maximum, feature.maximum))
}

/** Travel moves the whole party. A player must confirm the remaining unmodelled range and senses. */
private fun CampaignSessionV2.bardicTargets(engine: CampaignBattle): List<String> {
    if (base.active !in actors || !freeForDecision(engine)) return emptyList()
    val sheet = sheet(engine.armorTable)
    val feature = sheet.bardic ?: return emptyList()
    val source = actor().toCombatant(sheet)
    if (source.unableToAct || source.death.dead || feature.uses(source).left == 0) return emptyList()
    return actors.filter { (seat, actor) -> seat != base.active && !actor.death.dead }.keys.toList()
}

internal fun CampaignSessionV2.bardicView(engine: CampaignBattle, free: Boolean): Map<String, Any> = buildMap {
    if (base.active !in actors) return@buildMap
    availableBardic()?.let { put("bardicDie", mapOf("sides" to it.sides, "expiresAt" to it.expiresAt)) }
    bardicGrant?.let { put("bardicGrant", mapOf("target" to it.target, "sides" to it.sides, "expiresAt" to it.expiresAt)) }
    putAll(fontView(engine, free))
    val targets = if (free) bardicTargets(engine) else emptyList()
    if (targets.isNotEmpty()) {
        put(
            "canBardicTargets",
            targets.map { seat ->
                mapOf("id" to seat, "name" to base.story.group.heroes.single { it.seat == seat }.character)
            },
        )
    }
    bardicOffer?.let {
        put(
            "bardicOffer",
            mapOf(
                "sides" to requireNotNull(bardicDice[base.active]).sides,
                "roll" to it.check.roll,
                "total" to Math.addExact(it.check.total, it.mindFace ?: 0),
                "dice" to (it.check.dice + listOfNotNull(it.mindFace)),
            ),
        )
    }
    bardicResult?.let { put("bardicResult", mapOf("face" to it.face, "success" to it.success)) }
}

internal fun CampaignSessionV2.grantBardic(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    cmd.fields("target", "perceivableAndWithin60Feet")
    require(cmd.verb == CampaignVerb.BARDIC_INSPIRATION && cmd.seat == base.active)
    val confirmed = cmd.input.path("perceivableAndWithin60Feet")
    require(confirmed.isBoolean && confirmed.booleanValue())
    val target = cmd.text("target")
    require(target in bardicTargets(engine))
    val sheet = sheet(engine.armorTable)
    val feature = requireNotNull(sheet.bardic)
    val funded = actor().withBardicCounter(sheet)
    val stock = funded.resources.single { it.pool == Pool.BARDIC_INSPIRATION }
    require(stock.left > 0)
    val paid = funded.copy(resources = funded.resources.map { if (it == stock) it.copy(left = it.left - 1) else it })
    val die = StoredBardicDie(base.active, feature.sides.value, Math.addExact(minute.worldSeconds(), 3600L))
    return copy(
        actors = actors + (base.active to paid),
        bardicDice = bardicDice + (target to die),
        bardicGrant = BardicGrantReceipt(target, die.sides, die.expiresAt),
        base = base.copy(answer = null, lastRoll = null),
    )
}

private fun CampaignSessionV2.availableBardic(): StoredBardicDie? =
    bardicDice[base.active]?.takeIf { it.die(base.active).availableTo(ActorId(base.active), minute.worldSeconds()) }

/** Tactical Mind is offered first when available. Preserve its unsuccessful face without spending its use. */
internal fun CampaignSessionV2.settleOrOfferBardic(check: TacticalMindWindow, mindFace: Int? = null): CampaignSessionV2 {
    val total = Math.addExact(check.total, mindFace ?: 0)
    val success = total >= requireNotNull(base.plan).dc
    if (!success && availableBardic() != null) {
        return copy(base = base.copy(answer = null, lastRoll = null), tacticalMind = null, bardicOffer = BardicOffer(check, mindFace))
    }
    val resolved = CharacterCheckResult(check.roll, total, success, check.dice + listOfNotNull(mindFace))
    return copy(base = base.resolveCheck(resolved), tacticalMind = null, mindResult = mindFace?.let { MindResult(it, success) })
}

internal fun CampaignSessionV2.decideBardic(cmd: CampaignCommand, dice: DicePort, engine: CampaignBattle): CampaignSessionV2 {
    require(cmd.verb == CampaignVerb.BARDIC_DECISION && cmd.seat == base.active)
    cmd.fields("use")
    val use = cmd.input.path("use")
    require(use.isBoolean)
    val offer = requireNotNull(bardicOffer)
    val stored = requireNotNull(availableBardic())
    val plan = requireNotNull(base.plan)
    val check = offer.check
    val total = Math.addExact(check.total, offer.mindFace ?: 0)
    val prior = CharacterCheckResult(check.roll, total, false, check.dice + listOfNotNull(offer.mindFace))
    require(total < plan.dc)
    if (!use.booleanValue()) {
        return copy(base = base.resolveCheck(prior), bardicOffer = null, mindResult = offer.mindFace?.let { MindResult(it, false) })
    }
    val actor = ActorId(base.active)
    val test =
        TestResult(Trigger(actor, actor, TurnId("bardic-${base.revision}")), RollKind.ABILITY_CHECK, check.roll, total, plan.dc, false)
    // The die size belongs to the grantor at grant time, even if their level later changes.
    val feature = requireNotNull(sheet(engine.armorTable, stored.source).bardic)
    val result = feature.roll(stored.die(base.active), actor, minute.worldSeconds(), test, dice)
    val resolved = prior.copy(total = requireNotNull(result.test.total), success = result.test.success, dice = prior.dice + result.face)
    return copy(
        base = base.resolveCheck(resolved),
        bardicDice = bardicDice - base.active,
        bardicOffer = null,
        bardicResult = BardicResult(result.face, stored.sides, resolved.success, offer.mindFace),
    )
}

internal fun CampaignSessionV2.validateBardic(engine: CampaignBattle) {
    validateBardicDice(engine)
    validateBardicGrant(engine)
    validateBardicOffer(engine)
    validateBardicResult()
}

private fun CampaignSessionV2.validateBardicDice(engine: CampaignBattle) {
    require(actors.keys.containsAll(bardicDice.keys))
    bardicDice.forEach { (recipient, stored) ->
        require(stored.source in actors && stored.source != recipient)
        val feature = requireNotNull(sheet(engine.armorTable, stored.source).bardic)
        require(feature.supportsGrantedDie(DieSides(stored.sides)))
        require(stored.expiresAt <= Math.addExact(minute.worldSeconds(), 3600L))
        stored.die(recipient)
    }
}

private fun CampaignSessionV2.validateBardicGrant(engine: CampaignBattle) {
    val grant = bardicGrant ?: return
    require(base.phase == CampaignPhase.PLAY && base.active in actors && grant.target in actors && grant.target != base.active)
    val die = requireNotNull(bardicDice[grant.target])
    require(die.source == base.active && die.sides == grant.sides && die.expiresAt == grant.expiresAt)
    val sheet = sheet(engine.armorTable)
    val feature = requireNotNull(sheet.bardic)
    val balance = feature.uses(actor().toCombatant(sheet))
    require(balance.left < balance.maximum)
}

private fun CampaignSessionV2.validateBardicOffer(engine: CampaignBattle) {
    val offer = bardicOffer ?: return
    validateBardicWindow(engine)
    val sheet = sheet(engine.armorTable)
    val observed = engine.replayCheck(sheet, actor(), requireNotNull(base.plan), offer.check.dice)
    require(observed == offer.check.failedCheck())
    require(Math.addExact(observed.total, offer.mindFace ?: 0) < requireNotNull(base.plan).dc)
    if (offer.mindFace != null) require(sheet.wind?.canThink(actor().toCombatant(sheet)) == true)
}

private fun CampaignSessionV2.validateBardicWindow(engine: CampaignBattle) {
    require(tacticalMind == null && mindResult == null && windResult == null && bardicResult == null)
    require(base.phase == CampaignPhase.PLAY && finale == null && base.lastRoll == null)
    validateBardicIdleContext()
    require(battle?.let { requireNotNull(encounter(engine)).ended } != false)
    require(party?.let { requireNotNull(groupEncounter(engine)).outcome != null } != false)
}

private fun CampaignSessionV2.validateBardicIdleContext() {
    require(activity == null && rest == null && rally == null && pack?.offer == null && parleys?.pending == null)
    require(journey?.awaitingDecision() != true && availableBardic() != null)
}

private fun CampaignSessionV2.validateBardicResult() {
    val result = bardicResult ?: return
    val roll = requireNotNull(base.lastRoll)
    require(roll.dice.lastOrNull() == result.face && roll.success == result.success)
    require(roll.total >= roll.dc == result.success)
    require(roll.total.toLong() - result.face < roll.dc && roll.dice.size in 2..4)
    if (result.mindFace != null) require(roll.dice[roll.dice.lastIndex - 1] == result.mindFace)
}
