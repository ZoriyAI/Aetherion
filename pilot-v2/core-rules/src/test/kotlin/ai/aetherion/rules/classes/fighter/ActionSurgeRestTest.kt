package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class ActionSurgeRestTest : LongRestFixture() {
    private val feature = ActionSurge(CharacterLevel(17))
    private val pool = Resource(Pool.ACTION_SURGE)

    @Test
    fun completedShortRestRecoversBothUsesWithoutMaterialisingAnUntouchedCounter() {
        val actor = unit().copy(resources = unit().resources + (pool to Counter(0, 2)))
        val completed = ShortRest.complete(owner, actor.actor.hp, actor.actor.maxHp, profile.constitution, emptyList(), 60, emptySet())
        val result = completed.recoverFeatures(actor, profile)
        assertEquals(Counter(2, 2), feature.uses(result))
        assertEquals(actor.actor, result.actor)
        assertEquals(actor.resources.getValue(Resource(Pool.REACTION)), result.resources.getValue(Resource(Pool.REACTION)))
        val untouched = completed.recoverFeatures(unit(), profile)
        assertEquals(false, pool in untouched.resources)
    }

    @Test
    fun interruptedLongRestOnlyGrantsFullRecoveryAfterAtLeastOneHour() {
        val actor = unit().copy(resources = unit().resources + (pool to Counter(0, 2)))
        val short = start(actor).light(59).interrupt(owner, LongRestInterruption.DAMAGE)
        assertEquals(Counter(0, 2), feature.uses(short.combatant))
        for (cause in listOf(LongRestInterruption.INITIATIVE, LongRestInterruption.NON_CANTRIP, LongRestInterruption.DAMAGE)) {
            val interrupted = start(actor).light(60).interrupt(owner, cause)
            assertEquals(Counter(2, 2), feature.uses(interrupted.combatant))
        }
    }

    @Test
    fun longRestRestoresAllUsesButIncompleteAndInterruptedShortRestsCannotGrantBenefits() {
        val actor = unit().copy(resources = unit().resources + (pool to Counter(0, 2)))
        assertEquals(Counter(2, 2), feature.uses(start(actor).sleep(480).done().combatant))
        assertThrows(IllegalArgumentException::class.java) {
            ShortRest.complete(owner, actor.actor.hp, actor.actor.maxHp, profile.constitution, emptyList(), 59, emptySet())
        }
        assertThrows(IllegalArgumentException::class.java) {
            ShortRest.complete(
                owner,
                actor.actor.hp,
                actor.actor.maxHp,
                profile.constitution,
                emptyList(),
                60,
                setOf(RestInterruption.DAMAGE),
            )
        }
        assertEquals(Counter(0, 2), feature.uses(actor))
    }
}
