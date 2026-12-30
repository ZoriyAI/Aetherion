package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3

/**
 * Relocates a setup or tactical-preview projection, preserving health, slots and conditions.
 * Movement during an encounter belongs to the movement engine, which checks and pays its cost.
 * This transition validates the supplied remaining movement through [Combatant].
 */
fun Combatant.relocated(point: Point3, movementLeft: Double = this.movementLeft): Combatant =
    copy(point = point, movementLeft = movementLeft)

/**
 * Readies one action-economy pool for an out-of-combat eligibility preview. Class resource pools
 * remain owned by their rules. This transition is not a paid action or a persisted resource grant;
 * production callers are restricted by architecture gates to approved scene projections.
 */
fun Combatant.withReadiedResource(resource: Resource, counter: Counter): Combatant {
    require(resource.pool in setOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION)) { "Only action-economy pools" }
    return copy(resources = resources + (resource to counter))
}

/**
 * Gives a projection its scene identity without discarding HP, temporary HP, concentration or slots.
 * Encounter references must be assembled under the new identity by their owning scene adapter.
 */
fun Combatant.reidentified(id: ActorId): Combatant = copy(actor = actor.withId(id))

/**
 * Attaches or removes an already-resolved profile modifier during projection assembly.
 * Live effect changes use Effect.RegisterModifier through [CombatEngine]; no rule is calculated here.
 */
fun Combatant.withModifier(key: ModifierId, value: Modifier?): Combatant =
    copy(modifiers = if (value == null) modifiers - key else modifiers + (key to value))

/**
 * Replaces modifiers for an isolated check projection outside an encounter. The sheet owner
 * supplies resolved facts; live encounter changes remain with [CombatEngine]. The read-only
 * snapshot prevents later mutation of the caller's map from changing this isolated projection.
 */
fun Combatant.withSituationalModifiers(values: Map<ModifierId, Modifier>): Combatant = copy(modifiers = values)
