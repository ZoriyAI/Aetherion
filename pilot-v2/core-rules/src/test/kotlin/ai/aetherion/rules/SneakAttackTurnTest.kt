package ai.aetherion.rules

import ai.aetherion.domain.Point3
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class SneakAttackTurnTest {
    private val f = SneakAttackFixture

    @Test
    fun oneUsePerActorPerTurnResetsOnEveryTurnStartIncludingAnotherAndDeadActor() {
        val spent = f.engine(2).apply(f.hit(), f.trigger, f.damage())
        assertEquals(setOf(f.rogue), spent.sneakAttackUsed)
        assertThrows(IllegalArgumentException::class.java) { f.engine().apply(spent, f.trigger, f.damage()) }
        val secondHit = f.hit(spent)
        assertFalse(f.feature.eligible(secondHit, f.trigger))
        assertThrows(IllegalArgumentException::class.java) { f.engine().apply(secondHit, f.trigger, f.damage()) }
        val otherAttack = TimedMasteryFixture.attack(spent, f.ally, f.target, 15)
        assertTrue(
            SneakAttack(1, setOf(f.rogue)).eligible(
                otherAttack.replace(otherAttack.fighters.getValue(f.rogue).copy(point = Point3(5.0, 0.0, 0.0))),
                TimedMasteryFixture.trigger(f.ally, f.target),
            ),
        )
        for (actor in listOf(f.rogue, f.ally, f.target)) {
            val next = f.start(secondHit, actor)
            assertTrue(next.sneakAttackUsed.isEmpty())
            assertFalse(f.feature.eligible(next, f.trigger))
            assertTrue(f.feature.eligible(f.hit(next), f.trigger))
        }
        val deadTurn = spent.replace(spent.fighters.getValue(f.target).update(hp = 0, track = DeathTrack(dead = true)))
        assertTrue(f.start(deadTurn, f.target).sneakAttackUsed.isEmpty())
    }

    @Test
    fun decliningTheFirstHitPreservesTheOptionalFeatureForALaterHit() {
        val declined = f.engine().apply(f.hit(), f.trigger, f.damage(null))
        assertEquals(1, requireNotNull(declined.impact).taken)
        assertTrue(declined.sneakAttackUsed.isEmpty())
        val next = f.hit(declined)
        assertTrue(f.feature.eligible(next, f.trigger))
        assertEquals(3, requireNotNull(f.engine(2).apply(next, f.trigger, f.damage()).impact).taken)
    }
}
