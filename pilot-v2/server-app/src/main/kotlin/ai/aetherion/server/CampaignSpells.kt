package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.SpellSchool
import ai.aetherion.rules.SaveAbility
import com.fasterxml.jackson.databind.JsonNode

/**
 * Executable campaign spell definitions keyed independently of world names and translations.
 * [CastingCost] shares payment metadata and [SpellResolution] shares effects with target checks and execution.
 */
internal enum class CampaignSpell(
    val id: String,
    val feet: Int,
    val school: SpellSchool,
    val cost: CastingCost,
    val classes: Set<SpellClass>,
    val resolution: SpellResolution,
) {
    HEALING_WORD(
        "spell:healing-word",
        60,
        SpellSchool.ABJURATION,
        CastingCost.VERBAL_BONUS,
        setOf(SpellClass.BARD, SpellClass.CLERIC, SpellClass.DRUID),
        Healing(DiceCount(2), DieSides(4)),
    ),
    FIRE_BOLT(
        "spell:fire-bolt",
        120,
        SpellSchool.EVOCATION,
        CastingCost.CANTRIP,
        setOf(SpellClass.SORCERER, SpellClass.WIZARD),
        RangedSpellAttack(SpellDamage(DamageType.FIRE, DieSides(10))),
    ),
    ELDRITCH_BLAST(
        "spell:eldritch-blast",
        120,
        SpellSchool.EVOCATION,
        CastingCost.CANTRIP,
        setOf(SpellClass.WARLOCK),
        RangedSpellAttack(SpellDamage(DamageType.FORCE, DieSides(10)), CantripUpgrade.BEAMS),
    ),
    POISON_SPRAY(
        "spell:poison-spray",
        30,
        SpellSchool.NECROMANCY,
        CastingCost.CANTRIP,
        setOf(SpellClass.DRUID, SpellClass.SORCERER, SpellClass.WARLOCK, SpellClass.WIZARD),
        RangedSpellAttack(SpellDamage(DamageType.POISON, DieSides(12))),
    ),
    SACRED_FLAME(
        "spell:sacred-flame",
        60,
        SpellSchool.EVOCATION,
        CastingCost.CANTRIP,
        setOf(SpellClass.CLERIC),
        SaveForNone(SaveAbility.DEX, SpellDamage(DamageType.RADIANT, DieSides(8))),
    ),
    MAGIC_MISSILE(
        "spell:magic-missile",
        120,
        SpellSchool.EVOCATION,
        CastingCost.ACTION,
        setOf(SpellClass.SORCERER, SpellClass.WIZARD),
        DartVolley,
    ),
    HELLISH_REBUKE(
        "spell:hellish-rebuke",
        60,
        SpellSchool.EVOCATION,
        CastingCost.REACTION,
        setOf(SpellClass.WARLOCK),
        DamageReaction,
    ),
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
