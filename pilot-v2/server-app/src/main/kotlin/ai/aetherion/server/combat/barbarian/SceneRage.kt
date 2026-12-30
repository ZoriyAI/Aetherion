package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Counter
import ai.aetherion.rules.MasteryTurn
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.TimedMasteries
import ai.aetherion.rules.withReadiedResource
import com.fasterxml.jackson.databind.node.ObjectNode

/** A free scene has no running initiative. Its next resolved action is the next turn, not each HTTP request. */
private fun ActorRuntimeState.sceneTurn(sheet: CharacterSheet): CombatState {
    val unit = toCombatant(sheet)
    val ready = unit.withReadiedResource(Resource(Pool.BONUS_ACTION), Counter(1, 1))
    val turns = TimedMasteries(sheet.hero, mapOf(sheet.hero to MasteryTurn(rageClock?.current ?: 1)))
    return CombatState(mapOf(sheet.hero to ready), timedMasteries = turns)
}

private fun CampaignSessionV2.sceneRageChoice(sheet: CharacterSheet, free: Boolean): CampaignVerb? {
    val feature = sheet.rageFeature ?: return null
    if (sceneRageBlocked()) return null
    if (!free && base.plan?.ability != CheckAbility.STR) return null
    val turn = actor().sceneTurn(sheet)
    return when {
        feature.canStart(turn, sheet.hero, sheet.heavyArmor) -> CampaignVerb.RAGE
        feature.canExtend(turn, sheet.hero) -> CampaignVerb.EXTEND_RAGE
        else -> null
    }
}

private fun CampaignSessionV2.sceneRageBlocked(): Boolean =
    bardicOffer != null || tacticalMind != null || finale != null || rest != null || activity != null

internal fun CampaignSessionV2.startSceneRage(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    cmd.fields()
    return applySceneRage(cmd.verb, engine)
}

internal fun CampaignSessionV2.declareSceneRage(cmd: CampaignCommand, engine: CampaignBattle): (() -> CampaignSessionV2)? {
    val declaration = spokenRage(cmd.line()) ?: return null
    if (base.active !in actors || !freeForDecision(engine)) return null
    val verb = sceneRageChoice(sheet(engine.armorTable), free = true) ?: return null
    if (verb.name != declaration.name) return null
    return { applySceneRage(verb, engine).copy(rageReceipt = declaration) }
}

private fun CampaignSessionV2.applySceneRage(verb: CampaignVerb, engine: CampaignBattle): CampaignSessionV2 {
    require(base.phase == CampaignPhase.PLAY && base.active in actors)
    val sheet = sheet(engine.armorTable)
    require(verb == sceneRageChoice(sheet, freeForDecision(engine)))
    val feature = requireNotNull(sheet.rageFeature)
    val turn = actor().sceneTurn(sheet)
    val started = if (verb == CampaignVerb.RAGE) {
        feature.start(turn, sheet.hero, sheet.heavyArmor)
    } else {
        feature.extend(turn, sheet.hero)
    }
    val updated = actor().update(started.fighters.getValue(sheet.hero), turn.timedMasteries.turnsStarted.getValue(sheet.hero).value)
    return copy(actors = actors + (base.active to updated))
}

internal fun CampaignSessionV2.rageView(engine: CampaignBattle, free: Boolean): Map<String, Any> = buildMap {
    if (base.active !in actors) return@buildMap
    val sheet = sheet(engine.armorTable)
    val feature = sheet.rageFeature ?: return@buildMap
    val stock = feature.uses(actor().toCombatant(sheet))
    val clock = actor().rageClock
    val personal = buildMap<String, Any> {
        put("left", stock.left)
        put("maximum", stock.maximum)
        put("damageBonus", feature.damageBonus)
        put("active", clock != null)
        put("throughNextTurn", clock != null && clock.expires > clock.current)
        rageReceipt?.let { put("lastOrder", it.name) }
    }
    put("rage", personal)
    when (sceneRageChoice(sheet, free)) {
        CampaignVerb.RAGE -> put("canRage", true)
        CampaignVerb.EXTEND_RAGE -> put("canExtendRage", true)
        else -> Unit
    }
}

private fun CampaignSessionV2.rageOrderReceipt(before: CampaignSessionV2?, cmd: CampaignCommand): BattleOrder? = when (cmd.verb) {
    CampaignVerb.RAGE -> BattleOrder.RAGE
    CampaignVerb.EXTEND_RAGE -> BattleOrder.EXTEND_RAGE
    CampaignVerb.BATTLE -> rageOrderKey(cmd.input.path("order").textValue())
    CampaignVerb.SPEAK -> rageReceipt ?: before?.let { rageOrderKey(latestBattleOrder(it, cmd.seat)) }
    else -> null
}

private fun rageOrderKey(key: String?): BattleOrder? = when (key) {
    "RAGE" -> BattleOrder.RAGE
    "EXTEND_RAGE" -> BattleOrder.EXTEND_RAGE
    else -> null
}

internal fun CampaignSessionV2.settleRage(before: CampaignSessionV2?, cmd: CampaignCommand): CampaignSessionV2 {
    val acted = before != null && resolvedSceneTurn(before, cmd.verb)
    // A just-finished encounter already advanced its own turn clocks. Whole-minute rounding is for the travel ledger.
    val elapsed = before != null && minute > before.minute && party == before.party
    val result = actors.mapValues { (seat, actor) ->
        actor.afterScene(elapsed, acted && cmd.seat == seat)
    }
    return copy(actors = result, rageReceipt = rageOrderReceipt(before, cmd))
}

private fun ActorRuntimeState.afterScene(elapsed: Boolean, acted: Boolean) = when {
    rageClock == null -> this
    elapsed -> copy(rageClock = null)
    acted -> followingRageTurn()
    else -> this
}

private fun CampaignSessionV2.resolvedSceneTurn(before: CampaignSessionV2, verb: CampaignVerb): Boolean = when (verb) {
    CampaignVerb.ROLL, CampaignVerb.BARDIC_DECISION -> base.lastRoll != null && bardicOffer == null
    CampaignVerb.SPEAK -> freeActionResolved(before)
    else -> false
}

private fun CampaignSessionV2.freeActionResolved(before: CampaignSessionV2): Boolean =
    before.base.story.history.size < base.story.history.size &&
        base.story.history.last().hero.kind == MoveKind.FREE &&
        base.answer?.kind == NarrationKind.SCENE &&
        base.pending == null &&
        battle == before.battle &&
        party == before.party

internal fun ActorRuntimeState.followingRageTurn(): ActorRuntimeState {
    val clock = rageClock ?: return this
    val next = clock.effect().followingTurn(MasteryTurn(clock.current))
    return copy(rageClock = next?.let { clock.copy(current = it.value) })
}

internal fun PartyResult.afterRageTurns(previous: Map<String, ActorRuntimeState>): Map<String, ActorRuntimeState> {
    if (outcome == null) return actors
    // Participating heroes have already advanced in initiative. Bystanders experience the actual rounds, not ceil(minutes).
    return (previous + actors).mapValues { (seat, actor) ->
        if (seat in actors || frame.order.round == 1) actor.followingRageTurn() else actor.copy(rageClock = null)
    }
}

internal fun CampaignSessionV2.includeRage(tree: ObjectNode, seat: String) {
    val clock = actors[seat]?.rageClock ?: return
    val label = base.sheets[seat]?.featureNames?.get("RAGE") ?: base.story.group.worldTerms?.names?.get("RAGE")
    val facts = tree.putObject("activeRage").put("seat", seat).put("throughNextTurn", clock.current < clock.expires)
    if (label != null) facts.put("name", label)
}

/** Old hashes (including the initial runtime nested in a rest or a battle) must not gain a null field. */
internal fun ObjectNode.rageClocks(encode: Boolean) {
    findParents("unconsciousFromHp").filterIsInstance<ObjectNode>().forEach { actor ->
        if (!actor.has("hero") || !actor.has("resources")) return@forEach
        if (encode && actor.path("rageClock").isNull) actor.remove("rageClock")
        if (!encode && !actor.has("rageClock")) actor.putNull("rageClock")
    }
}
