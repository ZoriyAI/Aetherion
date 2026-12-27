package ai.aetherion.server

/** SRD 5.2.1 class tables, levels one and two; spent slots survive advancement. */
internal object CharacterLevelSlots {
    fun forSheet(sheet: CharacterSheet): List<RuntimeSlot> = forLevel(sheet.basis, sheet.level.value)

    fun forLevel(basis: ClassBasis, level: Int): List<RuntimeSlot> {
        require(level in 1..2)
        return when (basis) {
            ClassBasis.BARD, ClassBasis.CLERIC, ClassBasis.DRUID, ClassBasis.SORCERER, ClassBasis.WIZARD ->
                listOf(RuntimeSlot(1, 0, level + 1, 0))
            ClassBasis.PALADIN, ClassBasis.RANGER -> listOf(RuntimeSlot(1, 0, 2, 0))
            ClassBasis.WARLOCK -> listOf(RuntimeSlot(1, 0, level, level))
            ClassBasis.BARBARIAN, ClassBasis.FIGHTER, ClassBasis.MONK, ClassBasis.ROGUE -> emptyList()
        }
    }

    fun advance(sheet: CharacterSheet, actor: ActorRuntimeState): List<RuntimeSlot> {
        require(actor.slots.map { it.copy(used = 0) } == forSheet(sheet))
        return forLevel(sheet.basis, 2).map { slot ->
            slot.copy(used = actor.slots.single { it.circle == slot.circle }.used)
        }
    }
}
