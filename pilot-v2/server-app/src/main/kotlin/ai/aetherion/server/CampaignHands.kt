package ai.aetherion.server

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.rules.LayOnHands
import ai.aetherion.rules.Pool

internal val CharacterSheet.hands: LayOnHands?
    get() = if (basis == ClassBasis.PALADIN) LayOnHands(level) else null

internal fun ActorRuntimeState.withClassCounters(sheet: CharacterSheet): ActorRuntimeState {
    val feature = sheet.hands ?: return withFighterCounters(sheet).withFocusCounter(sheet).withBardicCounter(sheet).withRageCounter(sheet)
    if (resources.any { it.pool == Pool.LAY_ON_HANDS }) return this
    return copy(resources = resources + RuntimePool(Pool.LAY_ON_HANDS, feature.maximum, feature.maximum))
}

internal fun ActorRuntimeState.advancedHands(sheet: CharacterSheet): List<RuntimePool> = resources.map {
    if (it.pool != Pool.LAY_ON_HANDS) return@map it
    val next = LayOnHands(CharacterLevel(sheet.level.value + 1))
    val count = next.uses(toCombatant(sheet))
    RuntimePool(it.pool, count.left, count.maximum)
}

/** The client supplies the requested allocation only. Never accept dice, hit points or a total from it. */
@JvmRecord
internal data class HandsChoice(val target: String, val points: Int, val cleanse: Boolean) {
    init {
        require(target in handsIds && points in 0..100 && cost() in 1..100)
    }

    fun cost() = points + if (cleanse) 5 else 0
}

private val handsIds = (1..4).map { "p$it" }.toSet() + ResidentKey.entries.map { it.instance }

internal fun CampaignCommand.handsChoice(): HandsChoice {
    require(verb == CampaignVerb.LAY_ON_HANDS)
    fields("target", "points", "cleanse")
    val points = input.path("points")
    val cleanse = input.path("cleanse")
    require(points.isIntegralNumber && points.canConvertToInt() && cleanse.isBoolean)
    return HandsChoice(text("target"), points.intValue(), cleanse.booleanValue())
}

@JvmRecord
internal data class HandsReceipt(val choice: HandsChoice, val healed: Int) {
    init {
        require(healed in 0..choice.points)
    }

    fun view(name: String) = mapOf("target" to name, "healed" to healed, "spent" to choice.cost(), "cleansed" to choice.cleanse)
}

internal fun CampaignSessionV2.handsName(id: String): String {
    val hero = base.story.group.heroes.singleOrNull { it.seat == id && id in actors }
    if (hero != null) return hero.character
    val key = requireNotNull(residents.keys().singleOrNull { it.instance == id })
    return residents.person(key, base.story.world)
}

internal fun CampaignSessionV2.validateHandsReceipt(engine: CampaignBattle) {
    val result = handsResult ?: return
    require(handsOpen() && mindResult == null && windResult == null && parleyMindRevision == null)
    val feature = requireNotNull(sheet(engine.armorTable).hands)
    val stock = requireNotNull(actor().resources.singleOrNull { it.pool == Pool.LAY_ON_HANDS })
    require(stock.maximum == feature.maximum && stock.left + result.choice.cost() <= feature.maximum)
    handsName(result.choice.target)
    encounter(engine)?.takeUnless { it.ended }?.let { require(it.journal.decisions.last().hands == result.choice) }
    groupEncounter(engine)?.takeIf { it.outcome == null }?.let { require(it.journal.decisions.last().hands == result.choice) }
}
