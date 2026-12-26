package ai.aetherion.catalog

import ai.aetherion.domain.AliasResolution
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDiagnostics
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogFacts
import ai.aetherion.domain.CatalogIdentity
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.EquipmentFacts
import ai.aetherion.domain.LegacyCatalogKey
import ai.aetherion.domain.MagicNature

internal class FakeCatalog : CatalogRepository {
    private var resolutions = 0L
    private val goblins = listOf("monster:goblin-boss", "monster:goblin-minion", "monster:goblin-warrior").map(::BlueprintId)
    override val identity = CatalogIdentity(referenceCatalogHash, referenceCatalogHash, referenceCatalogHash)

    override fun findRecord(id: BlueprintId): CatalogRecord? = when {
        id.raw == "armor:breastplate" -> CatalogRecord(
            id,
            CatalogDomain.ARMOR,
            CatalogAdmission.ACCEPTED,
            MagicNature.CONFIRMED_NO,
            CatalogFacts(equipment = EquipmentFacts(null, null, ArmorClass(14), null, null, null)),
        )
        id in goblins -> CatalogRecord(id, CatalogDomain.MONSTER, CatalogAdmission.ACCEPTED, MagicNature.UNKNOWN, CatalogFacts())
        else -> null
    }

    override fun listAccepted(domain: CatalogDomain): List<CatalogRecord> =
        (goblins + BlueprintId("armor:breastplate")).mapNotNull(::findRecord)
            .filter { it.domain == domain && it.admission == CatalogAdmission.ACCEPTED }.sortedBy { it.id.raw }

    override fun resolveAlias(key: LegacyCatalogKey): AliasResolution {
        resolutions++
        return when (key.raw) {
            "armor:breastplate" -> AliasResolution.Unique(BlueprintId(key.raw))
            "monster:goblin" -> AliasResolution.Ambiguous(goblins)
            else -> AliasResolution.NotFound
        }
    }

    override fun diagnostics(): CatalogDiagnostics = CatalogDiagnostics(4, 0, 4, resolutions)
}
