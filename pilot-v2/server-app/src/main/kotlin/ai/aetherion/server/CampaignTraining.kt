package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode

/** SRD 5.2.1 pp. 29, 48, 54, 58–59, 61–62. Training follows the hero and weapon kind, never its owner. */
internal fun ClassBasis.masteryLimit() = when (this) {
    ClassBasis.FIGHTER -> 3
    ClassBasis.BARBARIAN, ClassBasis.PALADIN, ClassBasis.RANGER, ClassBasis.ROGUE -> 2
    else -> 0
}

internal fun CampaignSessionV2.selectTraining(node: JsonNode?): Map<String, List<String>> {
    if (node == null) return training
    require(node.isArray && !node.isEmpty)
    val choices = node.map { requireNotNull(it.textValue()) }
    return training + (base.active to choices)
}

internal fun CampaignSessionV2.validateTraining(engine: CampaignBattle) {
    training.forEach { (seat, kinds) ->
        require(seat in actors && kinds.size == kinds.distinct().size)
        val sheet = sheet(engine.armorTable, seat)
        require(kinds.size in 1..sheet.basis.masteryLimit())
        kinds.forEach { engine.weapons.mastery(sheet.basis, it) }
    }
}

internal fun CampaignSessionV2.trainingView(weapons: CampaignWeapons, basis: ClassBasis): Map<String, Any>? {
    if (basis.masteryLimit() == 0) return null
    return mapOf(
        "limit" to basis.masteryLimit(),
        "options" to weapons.trainingOptions(basis),
        "selected" to training[base.active].orEmpty(),
    )
}
