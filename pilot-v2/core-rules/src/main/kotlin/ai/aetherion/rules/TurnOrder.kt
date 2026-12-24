package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DieSides

data class InitiativeEntry(val id: ActorId, val dexterityBonus: Int, val surprised: Boolean = false, val group: String? = null)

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

    fun startTurn(state: CombatState, speed: Double): CombatState {
        require(speed.isFinite() && speed >= 0)
        require(state.window == null && state.awaitingConcentration == null)
        val unit = state.fighters.getValue(current)
        val pools = unit.resources.mapValues { (key, counter) ->
            if (key.pool in renewed) counter.copy(left = counter.maximum) else counter
        }
        val immobile = unit.actor.hp.value == 0 || unit.conditions.any { it in immobilizing }
        return state.replace(unit.copy(resources = pools, movementLeft = if (immobile) 0.0 else speed))
    }

    companion object {
        private val renewed = setOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION)
        private val immobilizing =
            setOf(Condition.GRAPPLED, Condition.RESTRAINED, Condition.PARALYZED, Condition.UNCONSCIOUS, Condition.PETRIFIED)

        fun roll(entries: List<InitiativeEntry>, combat: CombatState, dice: DicePort): TurnOrder {
            require(entries.size == combat.fighters.size && entries.map { it.id }.toSet() == combat.fighters.keys)
            val groups = mutableMapOf<Triple<String, Int, Int>, Int>()
            val rolls = entries.map { entry ->
                val actor = combat.fighters.getValue(entry.id)
                val mode = initiativeMode(actor, entry.surprised)
                val face = entry.group?.let { groups.getOrPut(Triple(it, entry.dexterityBonus, mode)) { rollFace(mode, dice) } }
                    ?: rollFace(mode, dice)
                InitiativeRoll(entry.id, face, Math.addExact(face, entry.dexterityBonus))
            }
            return TurnOrder(rolls.sortedByDescending { it.total })
        }

        private fun initiativeMode(actor: Combatant, surprised: Boolean): Int {
            val disadvantage = surprised || actor.unableToAct || Condition.POISONED in actor.conditions
            val advantage = Condition.INVISIBLE in actor.conditions
            return advantage.compareTo(disadvantage)
        }

        private fun rollFace(mode: Int, dice: DicePort): Int {
            val first = dice.checked(DieSides(20))
            return when (mode) {
                1 -> maxOf(first, dice.checked(DieSides(20)))
                -1 -> minOf(first, dice.checked(DieSides(20)))
                else -> first
            }
        }
    }
}
