package ai.aetherion.server

/**
 * SRD 5.2.1 slot capacities within [CampaignLevels], projected into the persisted [RuntimeSlot] contract.
 * Ordinary Spellcasting and Pact Magic retain distinct circle and short-rest recovery semantics.
 */
internal object CharacterLevelSlots {
    fun forSheet(sheet: CharacterSheet): List<RuntimeSlot> = forLevel(sheet.basis, sheet.level.value)

    fun forLevel(basis: ClassBasis, level: Int): List<RuntimeSlot> {
        require(level in CampaignLevels.supported)
        return when (basis) {
            ClassBasis.BARD, ClassBasis.CLERIC, ClassBasis.DRUID, ClassBasis.SORCERER, ClassBasis.WIZARD -> {
                if (level == 3) {
                    listOf(RuntimeSlot(1, 0, 4, 0), RuntimeSlot(2, 0, 2, 0))
                } else {
                    listOf(RuntimeSlot(1, 0, level + 1, 0))
                }
            }
            ClassBasis.PALADIN, ClassBasis.RANGER -> listOf(RuntimeSlot(1, 0, if (level == 3) 3 else 2, 0))
            ClassBasis.WARLOCK -> {
                val maximum = minOf(level, 2)
                listOf(RuntimeSlot(if (level == 3) 2 else 1, 0, maximum, maximum))
            }
            ClassBasis.BARBARIAN, ClassBasis.FIGHTER, ClassBasis.MONK, ClassBasis.ROGUE -> emptyList()
        }
    }

    /**
     * Validates the old slot profile before growing it from the pre-award [CharacterSheet].
     * Ordinary uses follow their circle; Pact Magic keeps its spent count when the entire pool changes circle.
     */
    fun advance(sheet: CharacterSheet, actor: ActorRuntimeState): List<RuntimeSlot> {
        val next = CampaignLevels.next(sheet.level)
        require(actor.slots.map { it.copy(used = 0) } == forSheet(sheet))
        return forLevel(sheet.basis, next.value).map { slot ->
            val used = if (sheet.basis == ClassBasis.WARLOCK) {
                actor.slots.single().used
            } else {
                actor.slots.singleOrNull { it.circle == slot.circle }?.used ?: 0
            }
            slot.copy(used = used)
        }
    }
}
