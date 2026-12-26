package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.WeaponFacts
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CheckAbility

/** Base damage stays separate from its modifier so critical hits double only dice. */
internal data class CampaignWeapon(
    val id: String,
    val ability: String,
    val attackBonus: Int,
    val strike: WeaponStrike,
    val damageModifier: Int,
)

/** ADR-0040: ordinary one-handed melee use only, without mastery or Light attack grants. */
internal class CampaignWeapons(catalog: CatalogRepository) {
    private val entries = reviewedCampaignWeaponKeys.mapValues { (id, simple) ->
        val record = requireNotNull(catalog.findRecord(id)) { "Missing campaign weapon: ${id.raw}" }
        require(record.id == id) { "Campaign weapon identity mismatch" }
        require(record.domain == CatalogDomain.WEAPON && record.admission == CatalogAdmission.ACCEPTED)
        // Existing ordinary SRD base rows have UNKNOWN magic metadata; the exact key admission
        // above establishes the ordinary base kind, never an unidentified magical instance.
        require(record.magicNature != MagicNature.CONFIRMED_YES)
        require(record.facts.monster == null && record.facts.spell == null)
        val equipment = requireNotNull(record.facts.equipment)
        require(equipment.armor == null && equipment.baseAc == null)
        val facts = requireNotNull(equipment.weapon)
        require(!facts.ranged && facts.handsRequired.value == 1 && WeaponProperty.REACH !in facts.properties)
        Entry(simple, facts)
    }

    fun options(): List<Map<String, Any>> = entries.map { (id, entry) ->
        mapOf("id" to id.raw, "finesse" to (WeaponProperty.FINESSE in entry.facts.properties))
    }

    fun resolve(sheet: CharacterSheet, id: String, ability: String): CampaignWeapon {
        val entry = requireNotNull(entries[BlueprintId(id)]) { "Unsupported campaign weapon" }
        val selected = when (ability) {
            "STR" -> CheckAbility.STR
            "DEX" -> CheckAbility.DEX.also { require(WeaponProperty.FINESSE in entry.facts.properties) }
            else -> throw IllegalArgumentException("Weapon ability must be STR or DEX")
        }
        val modifier = sheet.abilityModifier(selected)
        val facts = entry.facts
        val proficient = sheet.weaponTraining.proficient(
            entry.simple,
            WeaponProperty.LIGHT in facts.properties,
            WeaponProperty.FINESSE in facts.properties,
        )
        return CampaignWeapon(
            id,
            ability,
            modifier + if (proficient) sheet.proficiencyBonus else 0,
            WeaponStrike(facts.damageType, facts.damage, facts.fixedDamage),
            if (facts.damage == null) 0 else modifier,
        )
    }

    private data class Entry(val simple: Boolean, val facts: WeaponFacts)
}

/**
 * Exact SRD 5.2.1 p.91 keys/categories, since CatalogRepository has no enumeration/category port.
 * This admission list contains no damage or property statistics; those come only from typed records.
 */
private val reviewedCampaignWeaponKeys: Map<BlueprintId, Boolean> = buildMap {
    listOf("club", "dagger", "handaxe", "javelin", "light-hammer", "mace", "quarterstaff", "sickle", "spear")
        .forEach { put(BlueprintId("weapon:$it"), true) }
    listOf("battleaxe", "flail", "longsword", "morningstar", "rapier", "scimitar", "shortsword", "trident", "warhammer", "war-pick")
        .forEach { put(BlueprintId("weapon:$it"), false) }
}
