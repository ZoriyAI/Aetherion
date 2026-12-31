package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.Attitude
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Influence
import ai.aetherion.rules.Reception
import ai.aetherion.rules.Skill
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.canInfluence
import com.fasterxml.jackson.databind.node.ObjectNode

@JvmRecord
internal data class InfluenceTerms(
    val recipient: ResidentKey,
    val ceasefire: Boolean,
    val reception: Reception,
    val attitude: Attitude,
    val skill: Skill,
)

// Historical command arrays omit this field. Expand on a private decode copy only.
internal fun ObjectNode.influenceFields(encode: Boolean) {
    val decisions = path("party").path("decisions").toList() + path("battle").path("decisions").toList()
    decisions.forEach {
        require(it is ObjectNode)
        if (encode && it.path("influence").isNull) it.remove("influence")
        if (!encode && !it.has("influence")) it.putNull("influence")
        it.sneakField(encode)
        it.handsField(encode)
    }
}

private fun ObjectNode.sneakField(encode: Boolean) {
    if (!encode && !has("sneakOffer")) putNull("sneakOffer")
    val marker = path("sneakOffer")
    require(marker.isNull || marker.isBoolean && marker.booleanValue())
    if (encode && marker.isNull) remove("sneakOffer")
}

internal fun CampaignBattleFrame.influence(
    combat: CombatEngine,
    profile: CampaignBattleProfile,
    sheet: CharacterSheet,
    terms: InfluenceTerms,
    target: ActorId,
): CampaignBattleFrame {
    require(pendingSneak == null && !deathSaveDue && sheet.hero == next)
    val trigger = Trigger(next, target, TurnId("battle-" + order.round + "-" + order.index))
    val action = Influence(terms.reception, terms.attitude, terms.skill, profile.npcIntelligence)
    val result = action.resolve(combat, state, trigger, sheet.skills().delegate)
    val agreed = terms.reception == Reception.WILLING || result.test?.success == true
    val updated = when {
        !terms.ceasefire -> willing
        agreed -> willing + target
        else -> willing - target
    }
    return copy(state = result, hit = null, damage = null, healed = null, willing = updated)
}

internal fun CampaignBattleFrame.afterOrder(key: String): CampaignBattleFrame {
    val nonHostile = setOf(
        "END_TURN", "STAND", "APPROACH", "RETREAT", "DISENGAGE", "DASH", "DODGE", "DECLINE", "DECLINE_REBUKE", "CURE", "HEALING_WORD",
        "SECOND_WIND", "ACTION_SURGE", "LAY_ON_HANDS", "RAGE", "EXTEND_RAGE", "HELP_STABILIZE",
    )
    return if (willing.isEmpty() || key.substringBefore(':') in nonHostile || key in gridOrderKeys) this else copy(willing = emptySet())
}

internal fun CampaignBattleFrame.readyForPeace(heroes: Set<ActorId>): Boolean {
    val units = state.fighters
    return willing.isNotEmpty() &&
        next in heroes &&
        !waitingForCombatChoice() &&
        units.all { (id, unit) ->
            if (id in heroes) {
                unit.actor.hp.value > 0 || unit.death.dead || unit.death.stable
            } else {
                unit.actor.hp.value == 0 || id in willing
            }
        }
}

internal typealias InfluenceTargets = Map<String, Map<String, String>>

internal fun CampaignSessionV2.influenceTargets(frame: CampaignBattleFrame, line: HeroLine?, duel: ResidentKey? = null): InfluenceTargets {
    if (line == null || frame.deathSaveDue || line.seat != frame.next.raw) return emptyMap()
    val world = base.story.world
    val mentioned = residents.mentioned(world, line.words)
    val excluded = residents.speechExcluded(world, line.words)
    val named = mentioned.ifEmpty { residents.keys() } - excluded.toSet()
    val eligible = named.filter { key ->
        val id = ActorId(if (key == duel) "npc" else key.instance)
        !residents.ambiguous(world, key) && key in residents.available() && canInfluence(frame.state, frame.next, id)
    }
    return buildMap {
        for (key in eligible) {
            val target = mapOf("person" to residents.person(key, world), "need" to residents.need(key, world))
            put("PARLEY:" + key.instance, target)
            put("PEACE:" + key.instance, target)
        }
    }
}

internal fun CampaignBattleFrame.duelInfluence(
    sheet: CharacterSheet,
    profile: CampaignBattleProfile,
    opponent: ResidentKey,
    step: BattleDecision,
    previous: BattleDecision?,
    combat: CombatEngine,
    dice: ai.aetherion.rules.DicePort,
): CampaignBattleFrame {
    val terms = requireNotNull(step.influence)
    require(pendingSneak == null && terms.recipient == opponent)
    val after = if (step.order == BattleOrder.INFLUENCE_MIND) {
        require(previous?.order == BattleOrder.INFLUENCE && previous.influence == terms)
        require(previous.rolls.any { it.sides == 20 })
        influenceMind(sheet, terms, profile.npc, dice)
    } else {
        require(step.order == BattleOrder.INFLUENCE)
        influence(combat, profile, sheet, terms, profile.npc)
    }
    return after.copy(truce = profile.npc in after.willing)
}
