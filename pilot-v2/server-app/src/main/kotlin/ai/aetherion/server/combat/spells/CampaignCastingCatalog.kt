package ai.aetherion.server

import ai.aetherion.domain.CatalogRepository

/** Class eligibility delegates header/recipe validation to [CampaignSpellAdmission], shared with touch healing. */
internal class CampaignCastingCatalog(catalog: CatalogRepository) {
    private val admission = CampaignSpellAdmission(catalog)

    fun admitted(spell: CampaignSpell, basis: ClassBasis): Boolean {
        val tradition = basis.targetedTradition() ?: return false
        if (tradition !in spell.classes) return false
        return admission.read(spell) != null
    }
}
