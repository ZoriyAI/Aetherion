package ai.aetherion.server

import ai.aetherion.ai.RecipeResult
import ai.aetherion.domain.AliasResolution
import ai.aetherion.domain.Blueprint
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.Component
import ai.aetherion.domain.Feet
import ai.aetherion.domain.LegacyCatalogKey
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponFacts
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.rules.AiRecipeValidator
import com.fasterxml.jackson.databind.ObjectMapper

class SessionRefused(val reason: Reason) : IllegalArgumentException(reason.name) {
    enum class Reason {
        INVALID_RECIPE,
        UNKNOWN_BASE,
        AMBIGUOUS_BASE,
        UNSUPPORTED_BASE,
        BASE_MISMATCH,
        INVALID_STATE,
        WRONG_SNAPSHOT,
        UNAUTHORIZED_COMPONENTS,
    }
}

interface BlueprintPort {
    fun resolve(recipe: RecipeResult.Accepted): Blueprint
}

interface AdditionalComponentPolicy {
    fun allows(base: CatalogDomain?, components: List<Component>): Boolean
}

class CatalogBlueprints(
    private val catalog: CatalogRepository,
    private val additionalComponents: AdditionalComponentPolicy = reviewedItemComponentPolicy(),
) : BlueprintPort {

    override fun resolve(recipe: RecipeResult.Accepted): Blueprint {
        val components = recipe.blueprint.components
        if (!AiRecipeValidator.validate(components, true).valid) throw SessionRefused(SessionRefused.Reason.INVALID_RECIPE)
        val supplied = components.filterIsInstance<WeaponComponent>().singleOrNull()
        val requested = requestedBase(recipe, supplied)
        val base = requested?.let(::resolveKey)
        if (base == null) {
            checkAdditional(null, components)
            return recipe.blueprint
        }
        val record = catalog.findRecord(base) ?: throw SessionRefused(SessionRefused.Reason.UNKNOWN_BASE)
        if (record.admission != CatalogAdmission.ACCEPTED || record.domain != CatalogDomain.WEAPON || supplied == null) {
            throw SessionRefused(SessionRefused.Reason.UNSUPPORTED_BASE)
        }
        val facts = record.facts.equipment?.weapon ?: throw SessionRefused(SessionRefused.Reason.UNSUPPORTED_BASE)
        val checked = facts.restore(record.id, supplied)
        checkAdditional(record.domain, components)
        return Blueprint(recipe.blueprint.id, components.map { if (it is WeaponComponent) checked else it })
    }

    private fun checkAdditional(base: CatalogDomain?, components: List<Component>) {
        if (!additionalComponents.allows(base, components)) throw SessionRefused(SessionRefused.Reason.UNAUTHORIZED_COMPONENTS)
    }

    private fun requestedBase(recipe: RecipeResult.Accepted, weapon: WeaponComponent?): BlueprintId? =
        recipe.baseBlueprintId ?: weapon?.let { BlueprintId("weapon:" + it.weaponId.raw) }

    private fun resolveKey(key: BlueprintId): BlueprintId = when (val match = catalog.resolveAlias(LegacyCatalogKey(key.raw))) {
        AliasResolution.NotFound -> key
        is AliasResolution.Ambiguous -> throw SessionRefused(SessionRefused.Reason.AMBIGUOUS_BASE)
        is AliasResolution.Unique -> match.id
    }
}

internal fun WeaponFacts.restore(id: BlueprintId, weapon: WeaponComponent): WeaponComponent {
    val canonical = weapon.copy(
        mastery = mastery, light = WeaponProperty.LIGHT in properties, finesse = WeaponProperty.FINESSE in properties,
        properties = properties, versatileDamage = versatileDamage,
        normalRangeFt = attackRange(), longRangeFt = if (ranged) requireNotNull(longRange) else attackRange(),
        thrownRangeFt = if (WeaponProperty.THROWN in properties) normalRange else null,
        longThrownRangeFt = if (WeaponProperty.THROWN in properties) longRange else null,
    )
    if (!matchesBase(id, weapon) || !compatible(weapon, canonical)) throw SessionRefused(SessionRefused.Reason.BASE_MISMATCH)
    return canonical
}

private fun WeaponFacts.matchesBase(id: BlueprintId, weapon: WeaponComponent): Boolean = id.raw == "weapon:" + weapon.weaponId.raw &&
    damage == weapon.damage &&
    fixedDamage == weapon.fixedDamage &&
    weapon.damageType == damageType &&
    weapon.handsRequired == handsRequired

private fun WeaponFacts.attackRange(): Feet =
    if (ranged) requireNotNull(normalRange) else Feet(if (WeaponProperty.REACH in properties) 10 else 5)

private fun WeaponFacts.compatible(item: WeaponComponent, expected: WeaponComponent): Boolean =
    item.matchesOptionalFacts(expected) && item.matchesFlags(expected) && item.ranged == ranged && matchingRange(item, expected)

private fun WeaponComponent.matchesOptionalFacts(expected: WeaponComponent): Boolean = (mastery == null || mastery == expected.mastery) &&
    (properties.isEmpty() || properties == expected.properties) &&
    (versatileDamage == null || versatileDamage == expected.versatileDamage)

private fun WeaponComponent.matchesFlags(expected: WeaponComponent): Boolean = (!light || expected.light) && (!finesse || expected.finesse)

private fun matchingRange(item: WeaponComponent, expected: WeaponComponent): Boolean =
    matchesAttackRange(item.normalRangeFt, expected.normalRangeFt, item.ranged) &&
        matchesAttackRange(item.longRangeFt, expected.longRangeFt, item.ranged) &&
        matchesThrownRange(item, expected)

private fun matchesAttackRange(item: Feet, expected: Feet, ranged: Boolean): Boolean = item == expected || (!ranged && item == Feet(5))

private fun matchesThrownRange(item: WeaponComponent, expected: WeaponComponent): Boolean =
    (item.thrownRangeFt == null || item.thrownRangeFt == expected.thrownRangeFt) &&
        (item.longThrownRangeFt == null || item.longThrownRangeFt == expected.longThrownRangeFt)

internal fun resource(path: String) = requireNotNull(CatalogBlueprints::class.java.getResourceAsStream(path)).use { it.readBytes() }

fun expectedCatalogHash() = Sha256(ObjectMapper().readTree(resource("/verified.json")).required("sha256").textValue())
