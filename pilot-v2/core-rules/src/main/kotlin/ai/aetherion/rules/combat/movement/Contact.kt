package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet

/**
 * Shared physical contact policy for [LayOnHands] and [helpStabilize], independent of action or target eligibility.
 * Known actors can touch themselves. Other actors require five feet under the scene [DistanceMetric] and a confirmed
 * directed [SightLine.directPath]; unknown or total-cover paths fail, while obscurity alone does not prevent touch.
 * Callers retain control of initiative, resource costs, scene membership outside combat and recipient vitality.
 */
internal fun CombatState.hasContact(source: ActorId, target: ActorId): Boolean {
    val actor = fighters[source] ?: return false
    val recipient = fighters[target] ?: return false
    if (source == target) return true
    return metric.within(actor.point, recipient.point, Feet(5)) && lines[source to target]?.directPath == true
}
