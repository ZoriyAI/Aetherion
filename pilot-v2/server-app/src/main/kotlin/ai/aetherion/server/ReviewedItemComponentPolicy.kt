package ai.aetherion.server

import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.Component
import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Feet
import ai.aetherion.domain.KeyComponent
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.WeaponComponent
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper

/** Reviewed pilot composition permissions; these are not universal equipment rules. */
data class LightCapabilityGrant(val domain: CatalogDomain?, val maxBright: Feet, val maxDim: Feet)

class ReviewedItemComponentPolicy(grants: Set<LightCapabilityGrant>) : AdditionalComponentPolicy {
    private val grants = grants.associateBy { it.domain }

    override fun allows(base: CatalogDomain?, components: List<Component>): Boolean {
        if (components.any { !allowedComponent(base, it) }) return false
        val lights = components.filterIsInstance<LightEmitterComponent>()
        if (lights.isEmpty()) return true
        val light = lights.singleOrNull() ?: return false
        val grant = grants[base] ?: return false
        return light.brightFt.value <= grant.maxBright.value && light.dimFt.value <= grant.maxDim.value
    }

    private fun allowedComponent(base: CatalogDomain?, component: Component): Boolean = when (component) {
        is WeaponComponent -> base == CatalogDomain.WEAPON
        is MagicStateComponent -> component.nature in setOf(MagicNature.CONFIRMED_NO, MagicNature.UNKNOWN) &&
            component.activeEffect == ActiveMagicState.INACTIVE &&
            !component.suppressed
        is EquippableComponent, is MaterialPartsComponent, is LightEmitterComponent -> true
        is ContainerComponent, is KeyComponent -> base == null
        else -> false
    }
}

private fun JsonNode.lightLimit(key: String): Feet {
    val value = required(key)
    require(value.isInt && value.intValue() in 0..120)
    return Feet(value.intValue())
}

internal fun reviewedItemComponentPolicy(): AdditionalComponentPolicy {
    val tree = ObjectMapper().readTree(resource("/item-capability-grants.json"))
    require(tree.required("schemaVersion").intValue() == 2)
    val entries = tree.required("lightGrants")
    require(entries.isArray && !entries.isEmpty)
    val grants = entries.map {
        val raw = it.required("domain")
        val domain = if (raw.isNull) null else CatalogDomain.valueOf(requireNotNull(raw.textValue()))
        LightCapabilityGrant(domain, it.lightLimit("maxBrightFt"), it.lightLimit("maxDimFt"))
    }
    require(grants.distinctBy { it.domain }.size == grants.size)
    return ReviewedItemComponentPolicy(grants.toSet())
}
