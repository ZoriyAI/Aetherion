package ai.aetherion.server

import ai.aetherion.rules.Combatant
import ai.aetherion.rules.Condition

/** Server-owned mutable hero state. Never decode this from a player or model request. */
@JvmRecord
internal data class ActorRuntimeState(
    val hero: String,
    val armorClass: Int,
    val currentHp: Int,
    val maxHp: Int,
    val tempHp: Int,
    val death: RuntimeDeath,
    val conditions: Set<Condition>,
    val conditionInstances: List<RuntimeCondition>,
    val unconsciousFromHp: Boolean,
    val slots: List<RuntimeSlot>,
    val concentration: String?,
    val resources: List<RuntimePool>,
    val point: RuntimePoint,
    val movementLeft: Double,
    val availableHitDice: List<Int>,
    val lastLongRest: Long?,
    val rageClock: RuntimeRage? = null,
) {
    init {
        RuntimeStateValidation.check(this)
    }

    fun toCombatant(sheet: CharacterSheet): Combatant = RuntimeStateMapping.toCombatant(this, sheet)

    fun update(unit: Combatant, ownTurn: Int? = null): ActorRuntimeState = RuntimeStateMapping.update(this, unit, ownTurn)

    /** Only the current player's sheet projection may attach this map. No source identities. */
    fun view(): Map<String, Any?> = mapOf(
        "currentHp" to currentHp,
        "maxHp" to maxHp,
        "tempHp" to tempHp,
        "death" to mapOf("successes" to death.successes, "failures" to death.failures, "stable" to death.stable, "dead" to death.dead),
        "conditions" to conditions.map { it.name }.sorted(),
        "exhaustion" to RuntimeStateValidation.exhaustion(this),
        "slots" to slots.map {
            mapOf("circle" to it.circle, "used" to it.used, "maximum" to it.maximum, "shortRestRecovery" to it.shortRestRecovery)
        },
        "concentration" to concentration,
        "resources" to resources.map { mapOf("pool" to it.pool.name, "left" to it.left, "maximum" to it.maximum) },
        "point" to mapOf("x" to point.x, "y" to point.y, "z" to point.z),
        "movementLeft" to movementLeft,
        "availableHitDice" to availableHitDice,
        "lastLongRest" to lastLongRest,
    )

    companion object {
        fun fresh(sheet: CharacterSheet): ActorRuntimeState = RuntimeStateMapping.fresh(sheet)
    }
}
