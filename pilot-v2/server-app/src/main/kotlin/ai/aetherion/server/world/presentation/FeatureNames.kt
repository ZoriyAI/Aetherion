package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

// Older snapshots omit the optional field. Preserve their original replay hashes.
internal fun ObjectNode.sheetNames(encode: Boolean) {
    val sheets = path("base").path("sheets")
    if (!sheets.isObject) return
    sheets.elements().forEachRemaining { sheet ->
        if (sheet is ObjectNode) {
            if (encode && sheet.path("featureNames").isNull) sheet.remove("featureNames")
            if (!encode && !sheet.has("featureNames")) sheet.putNull("featureNames")
        }
    }
}

/** Display names never select a rule or change its costs. Keys identify implemented level-one features. */
internal fun featureKeys(basis: ClassBasis): List<String> = when (basis) {
    ClassBasis.BARBARIAN -> listOf("RAGE")
    ClassBasis.BARD -> listOf("BARDIC_INSPIRATION")
    ClassBasis.FIGHTER -> listOf("SECOND_WIND")
    ClassBasis.PALADIN -> listOf("LAY_ON_HANDS")
    ClassBasis.ROGUE -> listOf("SNEAK_ATTACK")
    else -> emptyList()
}

internal fun readFeatureNames(node: JsonNode?, basis: ClassBasis): Map<String, String>? {
    if (node == null || node.isNull) return null
    require(node.isObject && node.size() <= featureKeys(basis).size)
    val names = mutableMapOf<String, String>()
    node.fields().forEachRemaining { (key, value) ->
        require(key in featureKeys(basis) && value.isTextual)
        val name = value.textValue()
        name.publicLine(60)
        names[key] = name
    }
    return names.takeIf { it.isNotEmpty() }
}

internal fun CampaignSessionV2.featureNameView(hero: TrialHero): Map<String, Any> = mapOf(
    "featureOptions" to featureKeys(hero.basis),
    "featureNames" to base.sheets[base.active]?.featureNames.orEmpty(),
)
