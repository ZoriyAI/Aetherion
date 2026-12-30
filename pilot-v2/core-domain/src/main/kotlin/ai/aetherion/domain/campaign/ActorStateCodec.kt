package ai.aetherion.domain

/**
 * Explicit reconstruction boundary for saved actors, migrations and isolated test fixtures.
 * [ActorState] checks every representation invariant and copies incoming collections. Restoration
 * proves structural validity only; the transaction journal and revision checks establish provenance.
 * Architecture gates restrict production callers to approved reconstruction and projection adapters.
 */
object ActorStateCodec {
    /** Rejects corrupted values before admitting the actor; it never silently repairs a saved record. */
    fun restore(
        id: ActorId,
        hp: HitPoints,
        maxHp: HitPoints,
        tempHp: HitPoints = HitPoints(0),
        activeConcentrations: List<SpellId> = emptyList(),
        slots: List<SpellSlots> = emptyList(),
    ): ActorState = ActorState(id, hp, maxHp, tempHp, activeConcentrations, slots)
}
