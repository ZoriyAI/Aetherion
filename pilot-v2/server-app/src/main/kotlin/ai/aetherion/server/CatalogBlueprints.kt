package ai.aetherion.server

import ai.aetherion.ai.RecipeResult
import ai.aetherion.domain.AliasResolution
import ai.aetherion.domain.Blueprint
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.LegacyCatalogKey
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponFacts
import ai.aetherion.domain.WeaponProperty
import com.fasterxml.jackson.databind.ObjectMapper

class SessionRefused(val reason: Reason) : IllegalArgumentException(reason.name) {
    enum class Reason { INVALID_RECIPE, UNKNOWN_BASE, AMBIGUOUS_BASE, UNSUPPORTED_BASE, BASE_MISMATCH, INVALID_STATE, WRONG_SNAPSHOT }
}

interface BlueprintPort {
    fun resolve(recipe: RecipeResult.Accepted): Blueprint
}

class CatalogBlueprints(private val catalog: CatalogRepository) : BlueprintPort {

    override fun resolve(recipe: RecipeResult.Accepted): Blueprint {
        val components = recipe.blueprint.components
        val supplied = components.filterIsInstance<WeaponComponent>().singleOrNull()
        val base = requestedBase(recipe, supplied) ?: return recipe.blueprint
        val record = catalog.findRecord(resolveKey(base)) ?: throw SessionRefused(SessionRefused.Reason.UNKNOWN_BASE)
        if (record.admission != CatalogAdmission.ACCEPTED || record.domain != CatalogDomain.WEAPON || supplied == null) {
            throw SessionRefused(SessionRefused.Reason.UNSUPPORTED_BASE)
        }
        val facts = record.facts.equipment?.weapon ?: throw SessionRefused(SessionRefused.Reason.UNSUPPORTED_BASE)
        val checked = facts.restore(record.id, supplied)
        return Blueprint(recipe.blueprint.id, components.map { if (it is WeaponComponent) checked else it })
    }

    private fun requestedBase(recipe: RecipeResult.Accepted, weapon: WeaponComponent?): BlueprintId? =
        recipe.baseBlueprintId ?: weapon?.let { BlueprintId("weapon:" + it.weaponId.raw) }

    private fun resolveKey(key: BlueprintId): BlueprintId = when (val match = catalog.resolveAlias(LegacyCatalogKey(key.raw))) {
        AliasResolution.NotFound -> key
        is AliasResolution.Ambiguous -> throw SessionRefused(SessionRefused.Reason.AMBIGUOUS_BASE)
        is AliasResolution.Unique -> match.id
    }
}

private fun WeaponFacts.restore(id: BlueprintId, weapon: WeaponComponent): WeaponComponent {
    if (fixedDamage != null) throw SessionRefused(SessionRefused.Reason.UNSUPPORTED_BASE)
    val correct = id.raw == "weapon:" + weapon.weaponId.raw &&
        diceCount == weapon.diceCount &&
        diceSides == weapon.diceSides &&
        weapon.damageType == damageType &&
        weapon.handsRequired == handsRequired
    val canonical = weapon.copy(
        mastery = mastery,
        light = WeaponProperty.LIGHT in properties,
        finesse = WeaponProperty.FINESSE in properties,
    )
    if (!correct || !compatible(weapon, canonical)) throw SessionRefused(SessionRefused.Reason.BASE_MISMATCH)
    return canonical
}

private fun WeaponFacts.compatible(item: WeaponComponent, expected: WeaponComponent): Boolean =
    (item.mastery == null || item.mastery == expected.mastery) &&
        (!item.light || expected.light) &&
        (!item.finesse || expected.finesse) &&
        matchingRange(item)

private fun WeaponFacts.matchingRange(item: WeaponComponent): Boolean = item.ranged == ranged &&
    item.normalRangeFt.value == (normalRange?.value ?: 5) &&
    item.longRangeFt.value == (longRange?.value ?: 5)

internal fun resource(path: String) = requireNotNull(CatalogBlueprints::class.java.getResourceAsStream(path)).use { it.readBytes() }

fun expectedCatalogHash() = Sha256(ObjectMapper().readTree(resource("/verified.json")).required("sha256").textValue())
