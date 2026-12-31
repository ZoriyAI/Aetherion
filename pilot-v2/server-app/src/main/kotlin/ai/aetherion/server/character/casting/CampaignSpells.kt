package ai.aetherion.server

import ai.aetherion.catalog.PrototypeLibrary
import ai.aetherion.catalog.SpellPrototypeRow
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellRange
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.SaveAbility
import ai.aetherion.rules.SpellRider
import com.fasterxml.jackson.annotation.JsonCreator
import com.fasterxml.jackson.annotation.JsonValue
import com.fasterxml.jackson.databind.JsonNode

/** One executable profile per verified database row. World names never participate in dispatch. */
internal class CampaignSpell private constructor(row: SpellPrototypeRow) {
    val id = row.id
    val version = row.version

    @get:JsonValue
    val name = row.orderKey
    val range = row.range
    val school = row.school
    val classes = row.classes
    val cost = CastingCost(row.circle, row.timing, row.components)
    val resolution: SpellResolution = row.compose()

    companion object {
        private val profiles by lazy {
            PrototypeLibrary.spells.map(::CampaignSpell).also { all ->
                require(all.distinctBy { it.id }.size == all.size && all.distinctBy { it.name }.size == all.size)
                val riders = all.mapNotNull { (it.resolution as? SpellAttack)?.rider }
                require(riders.distinct().size == riders.size)
                // The current reaction offer carries one candidate, never silently resolve an ambiguous key.
                require(all.count { it.resolution is DamageReaction } == 1)
            }
        }

        /** The dedicated preparation flow handles touch healing outside the targeted spell list. */
        val touchHealing by lazy { profiles.single { it.resolution is Healing && it.range == SpellRange.Touch } }
        val entries: List<CampaignSpell> by lazy { java.util.List.copyOf(profiles.filterNot { it === touchHealing }) }

        /** Wire orders use stable codes, independent of localized spell labels. */
        fun byOrder(key: String): CampaignSpell? = entries.singleOrNull { it.name == key }

        @JvmStatic
        @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
        fun valueOf(name: String): CampaignSpell = requireNotNull(byOrder(name))
    }
}

/** Only engine-owned effect families are executable. No code or expressions are read from content. */
private fun SpellPrototypeRow.compose(): SpellResolution = when (family) {
    "HEAL" -> Healing(DiceCount(dice), DieSides(sides))
    "ATTACK" -> SpellAttack(
        rolled(),
        CantripUpgrade.valueOf(requireNotNull(upgrade)),
        SpellAttackMode.valueOf(requireNotNull(mode)),
        rider?.let(SpellRider::valueOf),
    )
    "SAVE_NONE" -> SaveForNone(savingThrow(), rolled())
    "VOLLEY" -> DartVolley(rolled(), dice)
    "RETALIATE" -> DamageReaction(savingThrow(), rolled(), dice)
    else -> error("Unsupported resolution family")
}

private fun SpellPrototypeRow.savingThrow() = SaveAbility.valueOf(requireNotNull(save)).also { require(it == SaveAbility.DEX) }

private fun SpellPrototypeRow.rolled() = SpellDamage(requireNotNull(damage), DieSides(sides), bonus)

/** Current table reach for Touch is shared by hostile spells and allied healing. Reject unsupported catalog ranges. */
internal fun SpellRange.reaches(metric: DistanceMetric, from: Point3, to: Point3): Boolean = when (this) {
    SpellRange.Touch -> metric.within(from, to, Feet(5))
    is SpellRange.DistanceFeet -> metric.within(from, to, feet)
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
