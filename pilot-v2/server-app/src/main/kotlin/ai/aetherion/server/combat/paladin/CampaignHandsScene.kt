package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.healedHp

/** Travel moves the whole group. Coordinates of a closed encounter are not a current marching order. */
internal fun CampaignSessionV2.peacefulRecipients(sheet: CharacterSheet): List<String> {
    val ability = sheet.hands ?: return emptyList()
    val source = actor().toCombatant(sheet)
    val state = CombatState(mapOf(sheet.hero to source))
    if (!ability.canTouch(state, sheet.hero, sheet.hero, inCombat = false)) return emptyList()
    return actors.values.filterNot { it.death.dead }.map { it.hero } + residents.available().map { it.instance }
}

/** Resolves touch healing through the feature's core-rules pipeline, then projects its exact HP result into the save. */
internal fun CampaignSessionV2.peacefulHands(
    sheet: CharacterSheet,
    engine: CampaignBattle,
    combat: CombatEngine,
    choice: HandsChoice,
): CampaignSessionV2 {
    val source = actor().toCombatant(sheet)
    val target = ActorId(choice.target)
    val recipient = actors[choice.target]
    val patient = when {
        target == sheet.hero -> source
        recipient != null -> recipient.toCombatant(sheet(engine.armorTable, choice.target))
        else -> {
            val key = residents.available().single { it.instance == choice.target }
            val hp = residents.memories[key]?.health?.hp
            val unit = engine.profile.unit(source.point, hp)
            unit.copy(actor = ActorState(target, unit.actor.hp, unit.actor.maxHp))
        }
    }
    val state = CombatState(mapOf(sheet.hero to source, target to patient))
    val trigger = Trigger(sheet.hero, target, TurnId("hands-${base.revision}"))
    val result = requireNotNull(sheet.hands).apply(combat, state, trigger, choice.points, choice.cleanse, inCombat = false)
    val hp = result.fighters.getValue(target).actor.hp
    val amount = hp.value - patient.actor.hp.value
    val updated = actors.mapValues { (id, hero) -> result.fighters[ActorId(id)]?.let { hero.update(it) } ?: hero }
    val next = copy(
        base = base.copy(answer = null, lastRoll = null),
        actors = updated,
        handsResult = HandsReceipt(choice, amount),
    )
    if (recipient != null || amount == 0) return next
    return next.healResident(residents.available().single { it.instance == choice.target }, hp, amount)
}

/** Persists resolved HP without recalculating healing; aftercare records only the actual change for battle replay. */
private fun CampaignSessionV2.healResident(key: ResidentKey, hp: HitPoints, amount: Int): CampaignSessionV2 {
    val memory = residents.memories.getValue(key)
    val treatment = memory.copy(health = memory.health.copy(hp = hp.value))
    val records = residents.copy(memories = residents.memories + (key to treatment))
    if (key !in lastOpponents()) return copy(residents = records)
    val changes = aftercare.orEmpty()
    return copy(residents = records, aftercare = changes + (key to (changes.getOrDefault(key, 0) + amount)))
}

private fun CampaignSessionV2.lastOpponents() = party?.challenge?.opponents ?: listOfNotNull(battle?.opponent)

/**
 * Reconstructs current health from the replayed end-of-battle image using [healedHp], the shared recovery rule.
 * A receipt must fit the original wounds exactly; clamping must never hide a corrupted or premature receipt.
 */
internal fun CampaignSessionV2.afterTreatment(key: ResidentKey, resident: CampaignResident, finished: Boolean): CampaignResident {
    val healed = aftercare?.get(key) ?: return resident
    require(finished && resident.hp > 0 && healed in 1..(resident.maxHp - resident.hp))
    return resident.copy(hp = healedHp(HitPoints(resident.hp), HitPoints(resident.maxHp), healed).value)
}

internal fun CampaignSessionV2.validateAftercare(engine: CampaignBattle) {
    val changes = aftercare ?: return
    require(changes.isNotEmpty() && lastOpponents().containsAll(changes.keys))
    if (party != null) require(groupEncounter(engine)?.outcome != null) else require(encounter(engine)?.ended == true)
}
