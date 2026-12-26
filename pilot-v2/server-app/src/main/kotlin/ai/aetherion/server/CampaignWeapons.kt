package ai.aetherion.server

import ai.aetherion.catalog.selectAcceptedWeapons
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.WeaponCategory
import ai.aetherion.domain.WeaponFacts
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CheckAbility
import java.security.MessageDigest
import java.util.HexFormat

/** Base damage stays separate from its modifier so critical hits double only dice. */
internal data class CampaignWeapon(
    val id: String,
    val ability: String,
    val attackBonus: Int,
    val strike: WeaponStrike,
    val damageModifier: Int,
)

/** ADR-0040: one-handed melee. Mastery requires a separate class choice under ADR-0050. */
internal class CampaignWeapons(catalog: CatalogRepository) {
    private val entries = ReviewedCampaignWeaponPolicy.read(catalog).associate { row ->
        row.id to Entry(row.category == WeaponCategory.SIMPLE_MELEE, requireNotNull(row.facts.equipment?.weapon))
    }

    fun options(): List<Map<String, Any>> = entries.map { (id, entry) ->
        mapOf("id" to id.raw, "finesse" to (WeaponProperty.FINESSE in entry.facts.properties))
    }

    fun trainingOptions(basis: ClassBasis): List<Map<String, String>> = entries
        .filterValues { eligible(basis, it) }
        .map { (id, entry) -> mapOf("id" to id.raw, "mastery" to entry.facts.mastery.name) }

    fun mastery(basis: ClassBasis, id: String): WeaponMastery {
        val entry = requireNotNull(entries[BlueprintId(id)])
        require(eligible(basis, entry))
        return entry.facts.mastery
    }

    private fun eligible(basis: ClassBasis, entry: Entry): Boolean {
        val props = entry.facts.properties
        return basis.masteryLimit() > 0 &&
            CharacterSheetClassRules.forClass(basis).weapons.proficient(
                entry.simple,
                WeaponProperty.LIGHT in props,
                WeaponProperty.FINESSE in props,
            )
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

/** ADR-0042: source-reviewed membership and traits, followed by the existing ADR-0040 execution boundary. */
private object ReviewedCampaignWeaponPolicy {
    // All 38 accepted weapon rows match docs/srd-review/entities.weapon.jsonl, including their source hashes.
    // The fingerprint is canonical JSON arrays of signature fields in canonical ID order. It contains
    // no independent runtime numbers or hand-picked ID list; any content change needs renewed review.
    private const val REVIEWED_SHA256 = "cef23136b10772f9bad902ee13527c4f19133bd4a565d8f046ca1ed8d179931b"

    fun read(catalog: CatalogRepository): List<CatalogRecord> {
        val rows = catalog.listAccepted(CatalogDomain.WEAPON).sortedBy { it.id.raw }
        require(rows.map { it.id }.distinct().size == rows.size) { "Repeated campaign weapon" }
        val bytes = trialJson.writeValueAsBytes(rows.map(::signature))
        val hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))
        require(hash == REVIEWED_SHA256) { "Campaign weapons require source review" }
        return selectAcceptedWeapons(rows, campaignWeaponFilter).filter { record ->
            val facts = requireNotNull(record.facts.equipment?.weapon)
            !facts.ranged && facts.handsRequired.value == 1
        }
    }

    private fun signature(row: CatalogRecord): List<String?> {
        require(row.domain == CatalogDomain.WEAPON && row.admission == CatalogAdmission.ACCEPTED)
        require(row.magicNature != MagicNature.CONFIRMED_YES)
        require(row.facts.monster == null && row.facts.spell == null)
        val equipment = requireNotNull(row.facts.equipment)
        require(equipment.armor == null && equipment.baseAc == null)
        val facts = requireNotNull(equipment.weapon)
        return listOf(
            row.id.raw, requireNotNull(row.category).name, row.magicNature.name,
            facts.properties.map { it.name }.sorted().joinToString(","), facts.damageType.name,
            facts.damage?.count?.value?.toString(), facts.damage?.sides?.value?.toString(), facts.fixedDamage?.toString(),
            facts.mastery.name, facts.ranged.toString(), facts.normalRange?.value?.toString(), facts.longRange?.value?.toString(),
            facts.versatileDamage?.count?.value?.toString(), facts.versatileDamage?.sides?.value?.toString(),
        )
    }
}
