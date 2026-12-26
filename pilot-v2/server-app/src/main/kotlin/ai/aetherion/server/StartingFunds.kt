package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode

/** SRD 5.2.1 pp. 20, 28–77, 83. Gold alternatives are independent elections, not additional kit. */
internal fun ClassBasis.startingClassCp(): Long = 100L * when (this) {
    ClassBasis.BARBARIAN -> 75
    ClassBasis.BARD -> 90
    ClassBasis.CLERIC -> 110
    ClassBasis.DRUID, ClassBasis.MONK, ClassBasis.SORCERER -> 50
    ClassBasis.FIGHTER -> 155
    ClassBasis.PALADIN, ClassBasis.RANGER -> 150
    ClassBasis.ROGUE, ClassBasis.WARLOCK -> 100
    ClassBasis.WIZARD -> 55
}

private const val BACKGROUND_CP = 5000L

@JvmRecord
internal data class StartingFunds(val classGold: Boolean, val backgroundGold: Boolean) {
    init {
        require(classGold || backgroundGold)
    }

    fun amount(basis: ClassBasis) = (if (classGold) basis.startingClassCp() else 0L) + (if (backgroundGold) BACKGROUND_CP else 0L)
}

private fun ObjectNode.election(field: String): Boolean {
    val choice = remove(field) ?: return false
    require(choice.isBoolean && choice.booleanValue())
    return true
}

internal fun CampaignSessionV2.withFunds(fields: ObjectNode, startingWeapon: HeldWeapon?): CampaignMarket? {
    val fromClass = fields.election("classGold")
    val fromOrigin = fields.election("backgroundGold")
    if (!fromClass && !fromOrigin) return market
    require(
        !fromClass ||
            startingWeapon == null &&
            fields.path("armor").isNull &&
            fields.path("shield").isBoolean &&
            !fields.path("shield").booleanValue(),
    )
    val current = market ?: CampaignMarket(emptyMap(), emptyList(), null)
    require(base.active !in current.funds)
    return current.copy(funds = current.funds + (base.active to StartingFunds(fromClass, fromOrigin)))
}

internal fun CampaignSessionV2.moneyView(basis: ClassBasis): Map<String, Any> {
    if (base.active !in actors) {
        return mapOf("startingGold" to mapOf("classCp" to basis.startingClassCp(), "backgroundCp" to BACKGROUND_CP))
    }
    val coins = market?.balance(base.active, basis) ?: return emptyMap()
    return mapOf("purseCp" to coins)
}
