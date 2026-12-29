package ai.aetherion.server

import ai.aetherion.domain.SpellSchool
import com.fasterxml.jackson.databind.JsonNode

internal enum class SpellResolution { HEAL, RANGED_ATTACK, DEX_SAVE, DARTS, REBUKE }

internal enum class CampaignSpell(val id: String, val feet: Int, val school: SpellSchool, val resolution: SpellResolution) {
    HEALING_WORD("spell:healing-word", 60, SpellSchool.ABJURATION, SpellResolution.HEAL),
    FIRE_BOLT("spell:fire-bolt", 120, SpellSchool.EVOCATION, SpellResolution.RANGED_ATTACK),
    ELDRITCH_BLAST("spell:eldritch-blast", 120, SpellSchool.EVOCATION, SpellResolution.RANGED_ATTACK),
    POISON_SPRAY("spell:poison-spray", 30, SpellSchool.NECROMANCY, SpellResolution.RANGED_ATTACK),
    SACRED_FLAME("spell:sacred-flame", 60, SpellSchool.EVOCATION, SpellResolution.DEX_SAVE),
    MAGIC_MISSILE("spell:magic-missile", 120, SpellSchool.EVOCATION, SpellResolution.DARTS),
    HELLISH_REBUKE("spell:hellish-rebuke", 60, SpellSchool.EVOCATION, SpellResolution.REBUKE),
}

internal fun CampaignSessionV2.selectSpells(input: JsonNode?, engine: CampaignBattle): Map<String, List<String>> {
    if (input == null) return spells
    require(input.isArray && !input.isEmpty && input.size() <= CampaignSpell.entries.size)
    val choices = input.map { requireNotNull(it.textValue()) }
    checkChoices(choices, base.active, engine)
    return spells + (base.active to choices)
}

internal fun CampaignSessionV2.checkChoices(choices: List<String>, seat: String, engine: CampaignBattle) {
    val basis = base.story.group.heroes.single { it.seat == seat }.basis
    require(choices.isNotEmpty() && choices.distinct().size == choices.size)
    require(engine.casting.options(basis).map { it.id }.containsAll(choices))
}
