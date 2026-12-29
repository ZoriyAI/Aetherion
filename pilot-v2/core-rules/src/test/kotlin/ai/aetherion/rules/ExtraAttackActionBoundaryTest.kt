package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

/** SRD One Thing at a Time: starting a different full action forfeits the remaining attacks. */
internal class ExtraAttackActionBoundaryTest {
    private val f = DefensiveActionFixture
    private val feature = ExtraAttack(CharacterLevel(5))

    @Test
    fun spendingTheSurgeActionOnDashForfeitsTheEarlierUnfinishedAttack() {
        val engine = f.engine()
        val first = feature.pay(f.state(), f.self, engine)
        val surged = ActionSurge(CharacterLevel(5)).use(first, f.hero)
        val dashed = engine.dash(surged, f.self, 30.0)
        assertFalse(dashed.canAttack(f.hero))
        assertEquals(AttackTurn(), dashed.attackTurn)
        assertEquals(60.0, dashed.fighters.getValue(f.hero).movementLeft)
        assertEquals(1, dashed.fighters.getValue(f.hero).resources.getValue(Resource(Pool.BONUS_ACTION)).left)
        assertEquals(1, dashed.fighters.getValue(f.hero).resources.getValue(Resource(Pool.REACTION)).left)
    }

    @Test
    fun magicAfterASurgeFundedAttackForfeitsTheRemainingAttackWithoutChangingSurgeStock() {
        val engine = f.engine()
        val surged = ActionSurge(CharacterLevel(5)).use(f.state(), f.hero)
        val first = feature.pay(surged, f.self, engine)
        val magic = engine.apply(first, f.self, Effect.SpendResource(Resource(Pool.ACTION)))
        assertFalse(magic.canAttack(f.hero))
        assertEquals(AttackTurn(), magic.attackTurn)
        assertEquals(first.surgeTurn, magic.surgeTurn)
        assertEquals(
            first.fighters.getValue(f.hero).resources.getValue(Resource(Pool.ACTION_SURGE)),
            magic.fighters.getValue(f.hero).resources.getValue(Resource(Pool.ACTION_SURGE)),
        )
    }
}
