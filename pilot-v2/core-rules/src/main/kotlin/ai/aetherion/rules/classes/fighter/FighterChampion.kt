package ai.aetherion.rules

/**
 * Level-three roll benefits from SRD 5.2.1 p49, applied after a trusted sheet grants [Combatant.champion].
 * These pure policies supply thresholds and modifiers; [CombatRolls] owns dice and advantage cancellation.
 */
object FighterChampion {
    /** Selects the natural critical threshold only for an admitted weapon or unarmed attack, never from its ability score. */
    internal fun criticalMinimum(actor: Combatant, weaponOrUnarmed: Boolean): Int = if (actor.champion && weaponOrUnarmed) 19 else 20

    /** Adds an initiative advantage source for [TurnOrder.roll]; ordinary disadvantage can still cancel it. */
    internal fun initiativeModifiers(actor: Combatant): List<Modifier> = if (actor.champion) listOf(Modifier.Advantage) else emptyList()

    /** Requires both Strength and Athletics; changing a skill's governing ability does not broaden this benefit. */
    fun checkModifiers(champion: Boolean, skill: Skill, ability: CheckAbility): List<Modifier> =
        if (champion && skill == Skill.ATHLETICS && ability == CheckAbility.STR) listOf(Modifier.Advantage) else emptyList()
}
