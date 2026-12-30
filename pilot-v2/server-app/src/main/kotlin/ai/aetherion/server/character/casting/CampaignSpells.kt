package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.SpellRange
import ai.aetherion.domain.SpellSchool
import ai.aetherion.rules.SaveAbility
import ai.aetherion.rules.SpellRider
import com.fasterxml.jackson.databind.JsonNode

/**
 * Executable campaign spell definitions keyed independently of world names and translations.
 * [CastingCost] shares payment metadata and [SpellResolution] shares effects with target checks and execution.
 */
internal enum class CampaignSpell(
    val id: String,
    val range: SpellRange,
    val school: SpellSchool,
    val cost: CastingCost,
    val classes: Set<SpellClass>,
    val resolution: SpellResolution,
) {
    HEALING_WORD(
        "spell:healing-word",
        SpellRange.DistanceFeet(Feet(60)),
        SpellSchool.ABJURATION,
        CastingCost.VERBAL_BONUS,
        setOf(SpellClass.BARD, SpellClass.CLERIC, SpellClass.DRUID),
        Healing(DiceCount(2), DieSides(4)),
    ),
    FIRE_BOLT(
        "spell:fire-bolt",
        SpellRange.DistanceFeet(Feet(120)),
        SpellSchool.EVOCATION,
        CastingCost.CANTRIP,
        setOf(SpellClass.SORCERER, SpellClass.WIZARD),
        SpellAttack(SpellDamage(DamageType.FIRE, DieSides(10))),
    ),
    ELDRITCH_BLAST(
        "spell:eldritch-blast",
        SpellRange.DistanceFeet(Feet(120)),
        SpellSchool.EVOCATION,
        CastingCost.CANTRIP,
        setOf(SpellClass.WARLOCK),
        SpellAttack(SpellDamage(DamageType.FORCE, DieSides(10)), CantripUpgrade.BEAMS),
    ),
    POISON_SPRAY(
        "spell:poison-spray",
        SpellRange.DistanceFeet(Feet(30)),
        SpellSchool.NECROMANCY,
        CastingCost.CANTRIP,
        setOf(SpellClass.DRUID, SpellClass.SORCERER, SpellClass.WARLOCK, SpellClass.WIZARD),
        SpellAttack(SpellDamage(DamageType.POISON, DieSides(12))),
    ),
    SACRED_FLAME(
        "spell:sacred-flame",
        SpellRange.DistanceFeet(Feet(60)),
        SpellSchool.EVOCATION,
        CastingCost.CANTRIP,
        setOf(SpellClass.CLERIC),
        SaveForNone(SaveAbility.DEX, SpellDamage(DamageType.RADIANT, DieSides(8))),
    ),
    MAGIC_MISSILE(
        "spell:magic-missile",
        SpellRange.DistanceFeet(Feet(120)),
        SpellSchool.EVOCATION,
        CastingCost.ACTION,
        setOf(SpellClass.SORCERER, SpellClass.WIZARD),
        DartVolley,
    ),
    HELLISH_REBUKE(
        "spell:hellish-rebuke",
        SpellRange.DistanceFeet(Feet(60)),
        SpellSchool.EVOCATION,
        CastingCost.REACTION,
        setOf(SpellClass.WARLOCK),
        DamageReaction,
    ),
    RAY_OF_FROST(
        "spell:ray-of-frost",
        SpellRange.DistanceFeet(Feet(60)),
        SpellSchool.EVOCATION,
        CastingCost.CANTRIP,
        setOf(SpellClass.SORCERER, SpellClass.WIZARD),
        SpellAttack(SpellDamage(DamageType.COLD, DieSides(8)), rider = SpellRider.RAY_OF_FROST),
    ),
    SHOCKING_GRASP(
        "spell:shocking-grasp",
        SpellRange.Touch,
        SpellSchool.EVOCATION,
        CastingCost.CANTRIP,
        setOf(SpellClass.SORCERER, SpellClass.WIZARD),
        SpellAttack(SpellDamage(DamageType.LIGHTNING, DieSides(8)), mode = SpellAttackMode.MELEE, rider = SpellRider.SHOCKING_GRASP),
    ),
}

/** Current table reach for Touch is shared by hostile spells and allied healing. Reject unsupported catalog ranges. */
internal fun SpellRange.reaches(distance: Double): Boolean = when (this) {
    SpellRange.Touch -> distance <= 5.0
    is SpellRange.DistanceFeet -> distance <= feet.value
    else -> false
}

/** Returns a seat-local selection after [checkChoices]; omitted input preserves the existing selections. */
internal fun CampaignSessionV2.selectSpells(input: JsonNode?, engine: CampaignBattle): Map<String, List<String>> {
    if (input == null) return spells
    require(input.isArray && !input.isEmpty && input.size() <= CampaignSpell.entries.size)
    val choices = input.map { requireNotNull(it.textValue()) }
    checkChoices(choices, base.active, engine)
    return spells + (base.active to choices)
}

/** Rejects empty, repeated or unavailable spell IDs using the same casting options offered for the hero's basis. */
internal fun CampaignSessionV2.checkChoices(choices: List<String>, seat: String, engine: CampaignBattle) {
    val basis = base.story.group.heroes.single { it.seat == seat }.basis
    require(choices.isNotEmpty() && choices.distinct().size == choices.size)
    require(engine.casting.options(basis).map { it.id }.containsAll(choices))
}
