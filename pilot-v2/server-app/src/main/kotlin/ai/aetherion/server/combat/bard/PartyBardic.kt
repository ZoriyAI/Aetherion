package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.TestResult
import ai.aetherion.rules.Trigger

internal data class PendingBattleBardic(val test: TestResult, val strike: WeaponHit, val weapon: Boolean)

private const val GRANT = "BARDIC_GRANT:"
internal const val BARDIC_USE = "BARDIC_USE"
internal const val BARDIC_SKIP = "BARDIC_SKIP"

internal fun CampaignBattleFrame.bardicSeconds(): Long =
    Math.addExact(bardicStartSeconds, Math.multiplyExact((order.round - 1).toLong(), 6L))

internal fun CampaignBattleFrame.bardicTargets(sheets: Map<ActorId, CharacterSheet>): List<String> {
    val source = order.current
    if (!bardicTurnReady(source)) return emptyList()
    val feature = sheets[source]?.bardic ?: return emptyList()
    val bard = state.fighters.getValue(source)
    val bonus = ai.aetherion.rules.Resource(ai.aetherion.rules.Pool.BONUS_ACTION)
    if (bard.unableToAct || bard.death.dead || feature.uses(bard).left == 0) return emptyList()
    if ((bard.resources[bonus]?.left ?: 0) == 0) return emptyList()
    return sheets.keys.filter { canReceiveBardic(source, it) }.map { it.raw }
}

private fun CampaignBattleFrame.bardicTurnReady(source: ActorId): Boolean {
    if (next != source || waitingForCombatChoice()) return false
    return !deathSaveDue && passage == null && !truce
}

private fun CampaignBattleFrame.canReceiveBardic(source: ActorId, target: ActorId): Boolean {
    if (source == target) return false
    val bard = state.fighters.getValue(source)
    val recipient = state.fighters.getValue(target)
    if (!recipient.bardicAware()) return false
    if (!canPerceiveBardic(source, target)) return false
    return state.metric.within(bard.point, recipient.point, Feet(60))
}

private fun ai.aetherion.rules.Combatant.bardicAware(): Boolean =
    actor.hp.value > 0 && !death.dead && conditions.none { it in setOf(Condition.UNCONSCIOUS, Condition.PETRIFIED) }

private fun CampaignBattleFrame.canPerceiveBardic(source: ActorId, target: ActorId): Boolean {
    val bard = state.fighters.getValue(source)
    val recipient = state.fighters.getValue(target)
    val line = state.lines[target to source]
    val sees = line?.visible == true &&
        Condition.BLINDED !in recipient.conditions &&
        (Condition.INVISIBLE !in bard.conditions || line.attackerDetectsInvisible)
    val hears = Condition.DEAFENED !in recipient.conditions
    return sees || hears
}

internal fun CampaignBattleFrame.bardicOrders(sheets: Map<ActorId, CharacterSheet>): List<String> =
    if (pendingBardic != null) listOf(BARDIC_USE, BARDIC_SKIP) else bardicTargets(sheets).map { GRANT + it }

internal fun bardicInternal(key: String) = key.startsWith(GRANT) || key == BARDIC_USE || key == BARDIC_SKIP

internal fun CampaignBattleFrame.grantBattleBardic(
    key: String,
    sheets: Map<ActorId, CharacterSheet>,
    combat: CombatEngine,
): CampaignBattleFrame {
    val target = key.removePrefix(GRANT)
    require(key.startsWith(GRANT) && target in bardicTargets(sheets))
    val source = order.current
    val feature = requireNotNull(sheets.getValue(source).bardic)
    val trigger = Trigger(source, ActorId(target), TurnId("battle-${order.round}-${order.index}"))
    val granted = feature.grant(combat, state, trigger, bardicSeconds(), true, source)
    val die = granted.die
    return copy(
        state = granted.state,
        bardicDice = bardicDice + (target to StoredBardicDie(source.raw, die.sides.value, die.expiresAt)),
        hit = null,
        damage = null,
    )
}

internal fun CampaignBattleFrame.offerBattleBardic(
    strike: WeaponHit,
    weapon: Boolean,
    sheets: Map<ActorId, CharacterSheet>,
): CampaignBattleFrame? {
    val test = requireNotNull(state.test)
    val actor = test.trigger.source
    val die = bardicDice[actor.raw] ?: return null
    if (actor !in sheets ||
        test.success ||
        test.automaticFailure ||
        test.kind != RollKind.ATTACK ||
        !die.die(actor.raw).availableTo(actor, bardicSeconds())
    ) {
        return null
    }
    val clean = CampaignBattleArmor.clear(state, sheets.getValue(actor))
    return copy(state = clean, pendingBardic = PendingBattleBardic(test, strike, weapon), hit = null, damage = null)
}

internal fun CampaignBattleFrame.decideBattleBardic(
    use: Boolean,
    sheets: Map<ActorId, CharacterSheet>,
    combat: CombatEngine,
    dice: DicePort,
    feature: ai.aetherion.rules.BardicInspiration,
    profile: CampaignBattleProfile,
): CampaignBattleFrame {
    val pending = requireNotNull(pendingBardic)
    val actor = pending.test.trigger.source
    val stored = bardicDice.getValue(actor.raw)
    val rolled = if (use) feature.roll(stored.die(actor.raw), actor, bardicSeconds(), pending.test, dice) else null
    val resolved = copy(
        state = if (rolled == null) state else state.copy(test = rolled.test),
        bardicDice = if (use) bardicDice - actor.raw else bardicDice,
        pendingBardic = null,
    )
    val sheet = sheets[actor]
    val sneak = if (pending.weapon) resolved.sneakCandidate(profile, sheet, sheets.keys) else null
    return pending.strike.resolve(resolved, combat, sheet, sneak)
}

internal fun PartyResult.bardicBattleView(game: CampaignSessionV2, engine: CampaignBattle): Map<String, Any> = buildMap {
    val actor = ActorId(game.base.active)
    if (frame.next != actor || outcome != null) return@buildMap
    val held = frame.bardicDice[actor.raw]?.takeIf { it.die(actor.raw).availableTo(actor, frame.bardicSeconds()) }
    if (held != null) put("bardicDie", mapOf("sides" to held.sides, "expiresAt" to held.expiresAt))
    val sheets = journal.challenge.sheets(game, engine)
    val targets = if (!npc) frame.bardicTargets(sheets) else emptyList()
    if (targets.isNotEmpty()) {
        put(
            "canBardicTargets",
            targets.map { seat ->
                mapOf("id" to seat, "name" to game.base.story.group.heroes.single { it.seat == seat }.character)
            },
        )
    }
    frame.pendingBardic?.let { pending ->
        val test = pending.test
        put(
            "bardicOffer",
            mapOf(
                "sides" to requireNotNull(held).sides,
                "roll" to requireNotNull(test.natural),
                "total" to requireNotNull(test.total),
                "dc" to requireNotNull(test.targetNumber),
                "kind" to "ATTACK",
            ),
        )
    }
}

internal fun battleBardicKey(cmd: CampaignCommand): String = when (cmd.verb) {
    CampaignVerb.BARDIC_INSPIRATION -> {
        cmd.fields("target", "perceivableAndWithin60Feet")
        val confirmed = cmd.input.path("perceivableAndWithin60Feet")
        require(confirmed.isBoolean && confirmed.booleanValue())
        GRANT + cmd.text("target")
    }
    CampaignVerb.BARDIC_DECISION -> {
        cmd.fields("use")
        val use = cmd.input.path("use")
        require(use.isBoolean)
        if (use.booleanValue()) BARDIC_USE else BARDIC_SKIP
    }
    else -> error("Expected Bardic Inspiration")
}

internal fun playBardic(
    frame: CampaignBattleFrame,
    key: String,
    dice: DicePort,
    combat: CombatEngine,
    terms: InfluenceTerms?,
    hands: HandsChoice?,
    legal: List<String>,
    sheets: Map<ActorId, CharacterSheet>,
    features: Map<ActorId, ai.aetherion.rules.BardicInspiration>,
    profile: CampaignBattleProfile,
): CampaignBattleFrame {
    require(terms == null && hands == null && key in legal)
    if (key != BARDIC_USE && key != BARDIC_SKIP) return frame.grantBattleBardic(key, sheets, combat)
    val source = requireNotNull(frame.pendingBardic).test.trigger.source.raw
    val stored = frame.bardicDice.getValue(source)
    return frame.decideBattleBardic(key == BARDIC_USE, sheets, combat, dice, features.getValue(ActorId(stored.source)), profile)
}
