package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Component
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Feet
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.WeaponComponent
import com.fasterxml.jackson.databind.ObjectMapper

/** Reviewed pilot composition permissions; these are not universal equipment rules. */
data class LightCapabilityGrant(val base: BlueprintId?, val maxBright: Feet, val maxDim: Feet)

class ReviewedItemComponentPolicy(grants: Set<LightCapabilityGrant>) : AdditionalComponentPolicy {
    private val grants = buildSet { addAll(grants) }

    override fun allows(base: BlueprintId?, components: List<Component>): Boolean {
        if (components.any { !baselineOrLight(it) }) return false
        val light = components.filterIsInstance<LightEmitterComponent>().singleOrNull() ?: return base != null
        return grants.any { it.base == base && light.brightFt.value <= it.maxBright.value && light.dimFt.value <= it.maxDim.value }
    }

    private fun baselineOrLight(component: Component): Boolean = when (component) {
        is WeaponComponent, is EquippableComponent, is MaterialPartsComponent, is MagicStateComponent, is LightEmitterComponent -> true
        else -> false
    }
}

internal fun reviewedItemComponentPolicy(): AdditionalComponentPolicy {
    val tree = ObjectMapper().readTree(resource("/item-capability-grants.json"))
    require(tree.required("schemaVersion").intValue() == 1)
    val grants = tree.required("lightGrants").map {
        val base = it.required("baseBlueprintId").takeUnless { node -> node.isNull }?.textValue()?.let(::BlueprintId)
        val bright = it.required("maxBrightFt").intValue()
        val dim = it.required("maxDimFt").intValue()
        require(bright in 0..120 && dim in 0..120)
        LightCapabilityGrant(base, Feet(bright), Feet(dim))
    }
    require(grants.isNotEmpty() && grants.distinctBy { it.base }.size == grants.size)
    return ReviewedItemComponentPolicy(grants.toSet())
}
