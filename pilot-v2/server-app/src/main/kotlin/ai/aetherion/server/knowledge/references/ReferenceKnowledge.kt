package ai.aetherion.server

import ai.aetherion.catalog.CatalogText
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain

/** Only server-selected ids from the observer projection cross this boundary. */
internal fun interface ReferenceKnowledgePort {
    fun card(id: BlueprintId, expected: CatalogDomain): ReferenceCard?
}

internal object NoOpReferenceKnowledgePort : ReferenceKnowledgePort {
    override fun card(id: BlueprintId, expected: CatalogDomain): ReferenceCard? = null
}

internal class ReferenceCard(val id: String, val ru: CatalogText, val en: CatalogText) {
    val usage = "ADVISORY"
    val source = "catalog-v2"
    val edition = "srd-2024"

    init {
        for (text in listOf(ru, en)) {
            require(text.name.isNotBlank() && text.name.length <= 120)
            require(text.description.isNotBlank() && text.description.length <= 1200)
        }
    }
}

internal class LocalSqliteReferenceProvider(private val catalog: SqliteCatalogAdapter) : ReferenceKnowledgePort {
    override fun card(id: BlueprintId, expected: CatalogDomain): ReferenceCard? {
        if (expected != CatalogDomain.WEAPON && expected != CatalogDomain.SPELL) return null
        val record = catalog.findRecord(id) ?: return null
        if (record.domain != expected || record.admission != CatalogAdmission.ACCEPTED) return null
        return ReferenceCard(id.raw, RuleLanguage.RU.reference(catalog.localizedText(id, "RU")), catalog.localizedText(id, "EN"))
    }
}

/** A configuration or translation failure must not invalidate a committed turn. */
internal fun referenceView(
    view: Map<String, Any?>?,
    catalog: SqliteCatalogAdapter,
    config: String? = System.getenv("AETHERION_REFERENCE_CONFIG"),
): Map<String, Any?>? {
    if (view?.get("phase") != CampaignPhase.PLAY || view["sheet"] == null) return view
    val port = try {
        if (ReferenceConfigLoader.enabled(config)) LocalSqliteReferenceProvider(catalog) else NoOpReferenceKnowledgePort
    } catch (_: Exception) {
        System.err.println("REFERENCE status=DISABLED reason=INVALID_CONFIG")
        return view
    }
    if (port === NoOpReferenceKnowledgePort) return view
    return try {
        val cards = sheetReferences(view).mapNotNull { (id, domain) -> port.card(id, domain) }
        if (cards.isEmpty()) view else view + ("referenceCards" to cards)
    } catch (_: Exception) {
        System.err.println("REFERENCE status=DISABLED reason=LOOKUP_FAILED")
        view
    }
}

internal fun sheetReferences(view: Map<String, Any?>): Map<BlueprintId, CatalogDomain> = buildMap {
    val weapon = (view["equippedWeapon"] as? Map<*, *>)?.get("id") as? String
    if (weapon != null) put(BlueprintId(weapon), CatalogDomain.WEAPON)
    for (spell in (view["selectedSpells"] as? List<*>).orEmpty()) {
        if (spell is String && CampaignSpell.entries.any { it.id == spell }) put(BlueprintId(spell), CatalogDomain.SPELL)
    }
    if (view["preparedCureWounds"] == true) put(BlueprintId(CampaignSpell.touchHealing.id), CatalogDomain.SPELL)
}
