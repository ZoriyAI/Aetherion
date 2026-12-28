package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Trigger
import com.fasterxml.jackson.databind.node.ObjectNode

/** Timing belongs to the battle adapter; touch, payment and effects belong to core-rules. */
internal fun CampaignBattleFrame.canUseHands(sheet: CharacterSheet, target: ActorId): Boolean {
    if (truce || deathSaveDue || passage != null || waitingForCombatChoice()) return false
    if (order.current != sheet.hero || next != sheet.hero) return false
    return sheet.hands?.canTouch(state, sheet.hero, target, inCombat = true) == true
}

internal fun CampaignBattleFrame.layOnHands(
    sheet: CharacterSheet,
    combat: CombatEngine,
    target: ActorId,
    choice: HandsChoice,
): CampaignBattleFrame {
    require(canUseHands(sheet, target))
    val before = state.fighters.getValue(target).actor.hp.value
    val trigger = Trigger(sheet.hero, target, TurnId("battle-${order.round}-${order.index}"))
    val result = requireNotNull(sheet.hands).apply(combat, state, trigger, choice.points, choice.cleanse, inCombat = true)
    return copy(
        state = result,
        hit = null,
        damage = null,
        healed = result.fighters.getValue(target).actor.hp.value - before,
        spellSave = null,
    )
}

/** A deterministic hands decision is exclusive and never carries dice or a sneak marker. */
internal fun requireHandsDecision(
    key: String,
    hands: HandsChoice?,
    influence: InfluenceTerms?,
    sneakOffer: Boolean?,
    rolls: List<ThrownFace>,
) {
    require((key == BattleOrder.LAY_ON_HANDS.name) == (hands != null))
    if (hands != null) {
        require(influence == null && sneakOffer == null && rolls.isEmpty())
        require(hands.target in setOf("p1", "p2", "p3", "p4") || ResidentKey.entries.any { it.instance == hands.target })
    }
}

/** Null is absent canonically so pre-feature journal hashes remain unchanged. */
internal fun ObjectNode.handsField(encode: Boolean) {
    if (!encode && !has("hands")) putNull("hands")
    val hands = path("hands")
    require(hands.isNull || hands.isObject)
    if (hands.isObject) {
        require(hands.fieldNames().asSequence().toSet() == setOf("target", "points", "cleanse"))
        require(hands.path("target").isTextual && hands.path("points").isIntegralNumber && hands.path("points").canConvertToInt())
        require(hands.path("cleanse").isBoolean)
    }
    if (encode && hands.isNull) remove("hands")
}

internal fun CampaignBattleProfile.duelPaths(sheet: CharacterSheet) = mapOf(
    (sheet.hero to npc) to path,
    (npc to sheet.hero) to path,
)

internal fun CampaignBattleFrame.duelHands(
    sheet: CharacterSheet,
    profile: CampaignBattleProfile,
    opponent: ResidentKey,
    choice: HandsChoice,
    combat: CombatEngine,
): CampaignBattleFrame {
    val target = when (choice.target) {
        sheet.hero.raw -> sheet.hero
        opponent.instance -> profile.npc
        else -> throw IllegalArgumentException("Hands target is not in this duel")
    }
    return layOnHands(sheet, combat, target, choice)
}
