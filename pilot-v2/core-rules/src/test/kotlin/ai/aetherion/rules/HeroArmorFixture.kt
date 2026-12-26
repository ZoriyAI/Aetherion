package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AliasResolution
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.ArmorFacts
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDiagnostics
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogFacts
import ai.aetherion.domain.CatalogIdentity
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.DexterityModifierCap
import ai.aetherion.domain.EquipmentFacts
import ai.aetherion.domain.LegacyCatalogKey
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.Sha256

/** Isolated typed unit-test records; production must load its pinned SQLite catalog. */
internal fun armorTestRecords(): List<CatalogRecord> {
    val bases = listOf(11, 11, 12, 12, 13, 14, 14, 15, 14, 16, 17, 18, 2)
    return HeroArmor.entries.mapIndexed { index, armor -> armorTestRecord(armor, bases[index]) }
}

private fun armorTestRecord(armor: HeroArmor, base: Int) = CatalogRecord(
    armor.blueprintId,
    CatalogDomain.ARMOR,
    CatalogAdmission.ACCEPTED,
    MagicNature.CONFIRMED_NO,
    CatalogFacts(
        equipment = EquipmentFacts(
            null,
            null,
            ArmorClass(base),
            null,
            null,
            null,
            armor = armorTestFacts(armor),
        ),
    ),
)

private fun armorTestFacts(armor: HeroArmor): ArmorFacts {
    val stealth = setOf(
        HeroArmor.PADDED,
        HeroArmor.SCALE_MAIL,
        HeroArmor.HALF_PLATE,
        HeroArmor.RING_MAIL,
        HeroArmor.CHAIN_MAIL,
        HeroArmor.SPLINT,
        HeroArmor.PLATE,
    )
    val strengths = mapOf(HeroArmor.CHAIN_MAIL to 13, HeroArmor.SPLINT to 15, HeroArmor.PLATE to 15)
    return ArmorFacts(
        armor.category in setOf(HeroArmorCategory.LIGHT, HeroArmorCategory.MEDIUM),
        if (armor.category == HeroArmorCategory.MEDIUM) DexterityModifierCap(2) else null,
        armor == HeroArmor.SHIELD,
        armor in stealth,
        strengths[armor]?.let(::AbilityScore),
        null,
        null,
    )
}

internal fun armorTestCatalog(records: List<CatalogRecord> = armorTestRecords()): CatalogRepository = object : CatalogRepository {
    private val rows = records.associateBy { it.id }
    private val hash = Sha256("0".repeat(64))
    override val identity = CatalogIdentity(hash, hash, hash)
    override fun findRecord(id: BlueprintId): CatalogRecord? = rows[id]
    override fun listAccepted(domain: CatalogDomain): List<CatalogRecord> =
        rows.values.filter { it.domain == domain && it.admission == CatalogAdmission.ACCEPTED }.sortedBy { it.id.raw }
    override fun resolveAlias(key: LegacyCatalogKey): AliasResolution = AliasResolution.NotFound
    override fun diagnostics() = CatalogDiagnostics(rows.size.toLong(), 0, 0, 0)
}
