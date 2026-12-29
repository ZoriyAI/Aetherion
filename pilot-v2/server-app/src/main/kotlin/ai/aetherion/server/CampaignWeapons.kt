package ai.aetherion.server

import ai.aetherion.catalog.selectAcceptedWeapons
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.GripMode
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.WeaponCategory
import ai.aetherion.domain.WeaponFacts
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.WeaponGrip
import java.security.MessageDigest
import java.util.HexFormat

/** Base damage stays separate from its modifier so critical hits double only dice. */
internal data class CampaignWeapon(
    val id: String,
    val ability: String,
    val attackBonus: Int,
    val strike: WeaponStrike,
    val damageModifier: Int,
    val twoHandedStrike: WeaponStrike?,
)

/** ADR-0040/0085: melee weapons usable in one hand with optional Versatile grip. Mastery requires a separate class choice under ADR-0050. */
internal class CampaignWeapons(catalog: CatalogRepository) {
    private val entries = ReviewedCampaignWeaponPolicy.read(catalog).associate { row ->
        val gear = requireNotNull(row.facts.equipment)
        row.id to Entry(row.category == WeaponCategory.SIMPLE_MELEE, requireNotNull(gear.weapon), requireNotNull(gear.baseCostCp))
    }

    fun supports(held: HeldWeapon) = BlueprintId(held.id) in entries

    fun monkWeapon(held: HeldWeapon): Boolean {
        val entry = entries[BlueprintId(held.id)] ?: return false
        return entry.simple || WeaponProperty.LIGHT in entry.facts.properties
    }

    fun finesse(held: HeldWeapon) = WeaponProperty.FINESSE in entries.getValue(BlueprintId(held.id)).facts.properties

    fun forSale() = entries.keys.map { it.raw }

    fun price(id: String) = requireNotNull(entries[BlueprintId(id)]).priceCp

    fun options(): List<Map<String, Any>> = entries.map { (id, entry) ->
        mapOf(
            "id" to id.raw,
            "finesse" to (WeaponProperty.FINESSE in entry.facts.properties),
            "versatile" to WeaponGrip.versatile(entry.facts),
        )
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
            WeaponGrip.melee(facts, GripMode.ONE_HANDED),
            if (facts.damage == null) 0 else modifier,
            if (!sheet.shield && WeaponGrip.versatile(facts)) WeaponGrip.melee(facts, GripMode.TWO_HANDED) else null,
        )
    }

    private data class Entry(val simple: Boolean, val facts: WeaponFacts, val priceCp: Long)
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
        val prices = trialJson.writeValueAsBytes(rows.map { listOf(it.id.raw, requireNotNull(it.facts.equipment?.baseCostCp)) })
        val actual = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(prices))
        // Canonical [entityKey, costCp] pairs from docs/srd-review/entities.weapon.jsonl in entityKey order.
        require(actual == "283f0ae7542752d5d04cd52cf81eafe752d461e2d83f9530da47bd3ebb537a3d")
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
