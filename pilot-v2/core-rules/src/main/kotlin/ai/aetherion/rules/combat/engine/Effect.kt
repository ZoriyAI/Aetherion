package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.WeaponStrike

/** Trusted, adjudicated rules program. Not a wire format for player or model input. */
sealed interface Effect {
    sealed interface Check : Effect

    /**
     * An admitted attack test, resolved by [CombatChecks] before any [DealDamage].
     *
     * @property rangedEnemies Null for melee; otherwise the trusted exact opposing actors used for ranged penalties.
     * @property attackAbility The chosen governing ability, independently of whether the attack uses a weapon.
     * @property weaponOrUnarmed Trusted physical-attack provenance enabling [FighterChampion]; false for spells and unknown attacks.
     * @property firstHitEnabled A historical declaration may suppress a newer rider, never grant one to an ineligible actor.
     */
    data class AttackRoll(
        val bonus: Int,
        val path: SightLine,
        val rangedEnemies: Set<ActorId>? = null,
        val rageEnemy: Boolean = false,
        val attackAbility: CheckAbility? = null,
        val reckless: Boolean = false,
        val weaponOrUnarmed: Boolean = false,
        val firstHitEnabled: Boolean = true,
    ) : Check
    data class SavingThrow(val bonus: Int, val dc: DifficultyClass, val ability: SaveAbility? = null, val rageEnemy: Boolean = false) :
        Check
    data class AbilityCheck(
        val bonus: Int,
        val dc: DifficultyClass,
        val social: Boolean = false,
        val situational: List<Modifier> = emptyList(),
        val ability: CheckAbility? = null,
    ) : Check
    data class ContestedCheck(
        val challenger: Int,
        val defender: Int,
        val challengerAbility: CheckAbility? = null,
        val defenderAbility: CheckAbility? = null,
    ) : Check
    data class DeathSave(val bonus: Int) : Check

    sealed interface Health : Effect

    /**
     * Consumes the matching [TestResult] for attack-based damage; ordinary misses draw no damage dice.
     * [DamageBasis.MISSED_ATTACK_FOR_HALF] requires a miss and admits only half damage through the shared pipeline.
     * Critical hits double damage dice, not the flat bonus. Physical provenance here also governs Rage damage eligibility.
     */
    data class DealDamage(
        val strike: WeaponStrike,
        val bonus: Int = 0,
        val result: DamageBasis = DamageBasis.DIRECT,
        val sneak: SneakAttack? = null,
        val damageDiceRule: DamageDiceRule = DamageDiceRule.AS_ROLLED,
        val attackAbility: CheckAbility? = null,
        val weaponOrUnarmed: Boolean = false,
    ) : Health {
        init {
            require(damageDiceRule == DamageDiceRule.AS_ROLLED || result == DamageBasis.ATTACK)
        }
    }
    data class Heal(val amount: Int) : Health
    data class GrantTempHp(val amount: Int, val replace: Boolean) : Health
    data class ModifyMaxHp(val delta: Int) : Health
    data class ApplyCondition(val condition: Condition, val grappleRange: Feet? = if (condition == Condition.GRAPPLED) Feet(5) else null) :
        Health {
        init {
            require(if (condition == Condition.GRAPPLED) grappleRange != null && grappleRange.value > 0 else grappleRange == null)
        }
    }
    data class RemoveCondition(val condition: Condition, val instance: ConditionInstance? = null) : Health
    data class StartConcentration(val spell: SpellId) : Health
    data object BreakConcentration : Health

    sealed interface Spatial : Effect
    data class AreaTemplate(val placement: Placement) : Spatial
    data class MoveActor(val destination: Point3, val difficult: Boolean = false) : Spatial
    data class ForcedMovement(val destination: Point3, val maximum: Feet) : Spatial
    data class ApplyTerrainHazard(val placement: Placement, val onEntry: Effect) : Spatial
    data class CheckCoverAndLineOfSight(val path: SightLine) : Spatial

    sealed interface World : Effect
    data class AttachTemporaryComponent(val entity: EntityId, val light: LightEmitterComponent, val expiresAtRound: Int) : World
    data class SpawnEntityFromBlueprint(val blueprint: BlueprintId, val instance: EntityId) : World
    data class TransformEntity(val form: BlueprintId?) : World
    data class MutateMagicState(val instance: EntityId, val suppress: Boolean) : World
    data class RevealObserverKnowledge(val instance: EntityId) : World

    data class CastWithSlot(val circle: SpellCircle) : Effect
    data class SpendResource(val resource: Resource, val amount: Int = 1) : Effect
    data class RestoreResource(val resource: Resource, val amount: Int = 1) : Effect
    data class RegisterModifier(val key: ModifierId, val value: Modifier?) : Effect
    data class OpenReactionWindow(val onAccept: Effect, val againstProvoker: Boolean = false) : Effect
    data class ConditionalBranch(val predicate: Predicate, val yes: Effect, val no: Effect?) : Effect
}

enum class SaveAbility { STR, DEX, CON, INT, WIS, CHA }

/** Trusted damage provenance; a missed-attack exception preserves the failed attack rather than inventing a hit or save. */
enum class DamageBasis { DIRECT, ATTACK, SAVE_FOR_HALF, MISSED_ATTACK_FOR_HALF }
enum class Predicate { LAST_SUCCESS, BLOODIED, AT_ZERO, CONCENTRATING }
sealed class RuleError : IllegalStateException() {
    class TriggerLoopDetected : RuleError()
}
