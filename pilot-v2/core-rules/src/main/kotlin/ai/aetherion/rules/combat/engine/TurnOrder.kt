package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.RollKind

/** Trusted initiative input; a shared group key allows matching monster entries to reuse the same sampled score. */
data class InitiativeEntry(val id: ActorId, val dexterityBonus: Int, val surprised: Boolean = false, val group: String? = null)

/** Selected d20 face and complete initiative total, retained independently of later turn-state changes. */
data class InitiativeRoll(val actor: ActorId, val face: Int, val total: Int) {
    init {
        require(face in 1..20)
    }
}

/** The caller supplies the agreed player and GM tie order. Identical monsters share a single roll. */
data class TurnOrder(val entries: List<InitiativeRoll>, val index: Int = 0, val round: Int = 1) {
    init {
        require(index in entries.indices && round > 0)
        require(entries.map { it.actor }.distinct().size == entries.size)
    }
    val current get() = entries[index].actor
    fun advance() = if (index == entries.lastIndex) copy(index = 0, round = Math.incrementExact(round)) else copy(index = index + 1)

    /** Renews the active actor and expires prior-turn attack continuation without touching other actors' resources. */
    fun startTurn(state: CombatState, speed: Double, dice: DicePort? = null): CombatState {
        require(speed.isFinite() && speed >= 0)
        require(state.window == null && state.awaitingConcentration == null)
        val ready = state.advanceRageTurn(current).startMasteryTurn(current).startRecklessTurn(current)
            .startDefensiveTurn(current, speed).startAttackHelpTurn(current)
            .copy(
                slotCasters = emptySet(),
                resistibleSaveVersion = null,
                surgeTurn = SurgeTurn(),
                attackTurn = AttackTurn(),
                sneakAttackUsed = emptySet(),
                test = null,
                impact = null,
            )
        val unit = ready.fighters.getValue(current)
        if (unit.death.dead) return ready.replace(unit.copy(movementLeft = 0.0))
        val creature = unit.creature?.start(round, dice)
        val pools = unit.resources.mapValues { (key, counter) ->
            if (key.pool in renewed) counter.copy(left = counter.maximum) else counter
        }
        val movement = ready.walkingSpeed(current, speed)
        val renewedUnit = unit.copy(resources = pools, movementLeft = movement, creature = creature)
        return ready.copy(fighters = ready.fighters + (current to renewedUnit))
    }

    companion object {
        private val renewed = setOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION)

        /**
         * Rolls exactly the combat roster through [CombatRolls], including [FighterChampion] and condition modifiers.
         * Grouped entries share a score only when group, bonus and modifiers match; input order breaks equal totals.
         */
        fun roll(entries: List<InitiativeEntry>, combat: CombatState, dice: DicePort): TurnOrder {
            require(entries.size == combat.fighters.size && entries.map { it.id }.toSet() == combat.fighters.keys)
            val roller = CombatRolls(dice)
            val groups = mutableMapOf<Triple<String, Int, List<Modifier>>, Pair<Int, Int>>()
            val rolls = entries.map { entry ->
                val effects = initiativeEffects(combat, combat.fighters.getValue(entry.id), entry.surprised)
                val group = entry.group
                val (face, total) = if (group == null) {
                    roller.score(effects, entry.dexterityBonus)
                } else {
                    groups.getOrPut(Triple(group, entry.dexterityBonus, effects)) { roller.score(effects, entry.dexterityBonus) }
                }
                InitiativeRoll(entry.id, face, total)
            }
            return TurnOrder(rolls.sortedByDescending { it.total })
        }

        private fun initiativeEffects(combat: CombatState, actor: Combatant, surprised: Boolean): List<Modifier> {
            val active = actor.testModifiers(RollKind.ABILITY_CHECK) + combat.abilityConditions(actor) +
                FighterChampion.initiativeModifiers(actor)
            return buildList {
                if (Condition.INVISIBLE in actor.conditions || Modifier.Advantage in active) add(Modifier.Advantage)
                if (surprised || actor.unableToAct || Modifier.Disadvantage in active) add(Modifier.Disadvantage)
                addAll(active.filter { it is Modifier.Flat || it is Modifier.BonusDie })
            }
        }
    }
}
