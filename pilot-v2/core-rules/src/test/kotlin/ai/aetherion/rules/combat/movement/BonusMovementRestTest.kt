package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

internal class BonusMovementRestTest : LongRestFixture() {
    private val feature = BonusMovement.monk(CharacterLevel(4))
    private val pool = Resource(Pool.FOCUS)

    @Test
    fun shortAndLongRestRestoreAllSpentFocusAndDoNotChangeFeatureMaximum() {
        val actor = unit().copy(resources = unit().resources + (pool to Counter(0, 4)))
        val completed = ShortRest.complete(owner, actor.actor.hp, actor.actor.maxHp, profile.constitution, emptyList(), 60, emptySet())
        assertEquals(Counter(4, feature.maximumFocus), completed.recoverFeatures(actor, profile).resources.getValue(pool))
        assertEquals(Counter(4, feature.maximumFocus), start(actor).sleep(480).done().combatant.resources.getValue(pool))
    }

    @Test
    fun restsKeepAnUntouchedLazyFocusCounterAbsentAndInterruptionBeforeHourDoesNotRecover() {
        val actor = unit().copy(resources = unit().resources - pool)
        val completed = ShortRest.complete(owner, actor.actor.hp, actor.actor.maxHp, profile.constitution, emptyList(), 60, emptySet())
        assertFalse(pool in completed.recoverFeatures(actor, profile).resources)
        assertFalse(pool in start(actor).sleep(480).done().combatant.resources)
        val spent = actor.copy(resources = actor.resources + (pool to Counter(0, 4)))
        val interrupted = start(spent).light(59).interrupt(owner, LongRestInterruption.DAMAGE)
        assertEquals(Counter(0, 4), interrupted.combatant.resources.getValue(pool))
    }
}
