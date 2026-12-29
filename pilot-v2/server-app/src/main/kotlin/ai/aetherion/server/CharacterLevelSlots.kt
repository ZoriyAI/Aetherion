package ai.aetherion.server

/**
 * SRD 5.2.1 slot capacities within [CampaignLevels], projected into the persisted [RuntimeSlot] contract.
 * Ordinary Spellcasting and Pact Magic retain distinct circle and short-rest recovery semantics.
 */
internal object CharacterLevelSlots {
    fun forSheet(sheet: CharacterSheet): List<RuntimeSlot> = forLevel(sheet.basis, sheet.level.value)

    // SRD 5.2.1 class tables: one progression per casting tradition, indexed by class level.
    private val fullCaster = listOf(listOf(2), listOf(3), listOf(4, 2), listOf(4, 3), listOf(4, 3, 2))
    private val halfCaster = listOf(listOf(2), listOf(2), listOf(3), listOf(3), listOf(4, 2))
    private val pact = listOf(1 to 1, 1 to 2, 2 to 2, 2 to 2, 3 to 2)

    /** Projects the class table through fifth level, with Pact Magic retaining its sole circle and short-rest capacity. */
    fun forLevel(basis: ClassBasis, level: Int): List<RuntimeSlot> {
        require(level in CampaignLevels.supported)
        return when (basis) {
            ClassBasis.BARD, ClassBasis.CLERIC, ClassBasis.DRUID, ClassBasis.SORCERER, ClassBasis.WIZARD ->
                ordinary(fullCaster[level - 1])
            ClassBasis.PALADIN, ClassBasis.RANGER -> ordinary(halfCaster[level - 1])
            ClassBasis.WARLOCK -> {
                val (circle, maximum) = pact[level - 1]
                listOf(RuntimeSlot(circle, 0, maximum, maximum))
            }
            ClassBasis.BARBARIAN, ClassBasis.FIGHTER, ClassBasis.MONK, ClassBasis.ROGUE -> emptyList()
        }
    }

    private fun ordinary(capacities: List<Int>): List<RuntimeSlot> =
        capacities.mapIndexed { index, maximum -> RuntimeSlot(index + 1, 0, maximum, 0) }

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
