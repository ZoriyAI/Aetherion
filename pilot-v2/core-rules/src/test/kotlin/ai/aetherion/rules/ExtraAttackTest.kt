package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Proves the existing Monk strike entry point spends one action for two independently selected attacks. */
internal class ExtraAttackTest {
    private val f = DefensiveActionFixture

    @Test
    fun fifthLevelActionLeavesOneAttackWithoutRestoringAnActionBonusReactionOrMovement() {
        val rules = MonkStrikes(CharacterLevel(5), true)
        val initial = f.move(f.state(), 5.0)
        val paid = rules.pay(initial, f.hero, false, MonkCost.ACTION, f.engine(), f.self)
        val unit = paid.fighters.getValue(f.hero)
        assertEquals(0, unit.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(1, unit.resources.getValue(Resource(Pool.BONUS_ACTION)).left)
        assertEquals(1, unit.resources.getValue(Resource(Pool.REACTION)).left)
        assertEquals(25.0, unit.movementLeft)
        assertTrue(MonkCost.ACTION in rules.legal(paid, f.hero, false))
        assertFalse(paid.canTakeNonMagicAction(f.hero))
        val second = rules.pay(paid, f.hero, false, MonkCost.ACTION, f.engine(), f.self)
        assertFalse(MonkCost.ACTION in rules.legal(second, f.hero, false))
        assertEquals(0, second.fighters.getValue(f.hero).resources.getValue(Resource(Pool.ACTION)).left)
    }

    @Test
    fun fourthLevelStillHasOnlyOneAttackPerAction() {
        val rules = MonkStrikes(CharacterLevel(4), true)
        val paid = rules.pay(f.state(), f.hero, false, MonkCost.ACTION, f.engine(), f.self)
        assertFalse(MonkCost.ACTION in rules.legal(paid, f.hero, false))
    }

    @Test
    fun actionSurgeAfterFirstStrikePreservesThePendingStrikeAndFundsExactlyTwoMore() {
        val rules = ExtraAttack(CharacterLevel(5))
        val combat = f.engine()
        val first = rules.pay(f.state(), f.self, combat)
        val surged = ActionSurge(CharacterLevel(5)).use(first, f.hero)
        assertEquals(first.attackTurn, surged.attackTurn)
        val second = rules.pay(surged, f.self, combat)
        assertTrue(second.hasSurgeAction(f.hero))
        assertEquals(AttackTurn(), second.attackTurn)
        val third = rules.pay(second, f.self, combat)
        assertFalse(third.hasSurgeAction(f.hero))
        assertFalse(third.canTakeNonMagicAction(f.hero))
        assertTrue(third.canAttack(f.hero))
        val fourth = rules.pay(third, f.self, combat)
        assertFalse(fourth.canAttack(f.hero))
        assertThrows(IllegalArgumentException::class.java) { rules.pay(fourth, f.self, combat) }
    }

    @Test
    fun pendingAttackCannotPayForDashDodgeOrMagicAndMovementDoesNotConsumeIt() {
        val rules = ExtraAttack(CharacterLevel(5))
        val first = rules.pay(f.state(), f.self, f.engine())
        assertThrows(IllegalArgumentException::class.java) { f.engine().dash(first, f.self, 30.0) }
        assertThrows(IllegalArgumentException::class.java) { f.engine().dodge(first, f.self, 30.0) }
        assertThrows(IllegalArgumentException::class.java) {
            f.engine().apply(first, f.self, Effect.SpendResource(Resource(Pool.ACTION)))
        }
        val moved = f.move(first, 5.0)
        assertEquals(first.attackTurn, moved.attackTurn)
        assertTrue(moved.canAttack(f.hero))
        assertEquals(25.0, moved.fighters.getValue(f.hero).movementLeft)
        rules.pay(moved, f.self, f.engine())
    }

    @Test
    fun attackAuthorityExpiresOnEveryTurnChangeAndCannotTransferOrActWhileIncapacitated() {
        val rules = ExtraAttack(CharacterLevel(5))
        val first = rules.pay(f.state(), f.self, f.engine())
        assertFalse(first.canAttack(f.enemy))
        assertFalse(f.condition(first, Condition.INCAPACITATED, true).canAttack(f.hero))
        val enemyTurn = f.start(first, f.enemy)
        assertEquals(AttackTurn(), enemyTurn.attackTurn)
        assertFalse(enemyTurn.canAttack(f.hero))
        val returned = f.start(enemyTurn, f.hero)
        assertEquals(AttackTurn(), returned.attackTurn)
        val attack = rules.pay(returned, f.self, f.engine())
        assertEquals(1, attack.attackTurn.remaining)
    }

    @Test
    fun nonAttackActionAndBonusStrikeDoNotCreateAttackContinuation() {
        val initial = f.state()
        val dashed = f.engine().dash(initial, f.self, 30.0)
        assertFalse(dashed.canAttack(f.hero))
        val monk = MonkStrikes(CharacterLevel(5), true)
        val bonus = monk.pay(initial, f.hero, false, MonkCost.BONUS, f.engine(), f.self)
        assertEquals(AttackTurn(), bonus.attackTurn)
        assertEquals(1, bonus.fighters.getValue(f.hero).resources.getValue(Resource(Pool.ACTION)).left)
        val first = monk.pay(bonus, f.hero, false, MonkCost.ACTION, f.engine(), f.self)
        assertEquals(1, first.attackTurn.remaining)
        assertEquals(0, first.fighters.getValue(f.hero).resources.getValue(Resource(Pool.BONUS_ACTION)).left)
    }

    @Test
    fun reactionPauseBlocksTheRemainingAttackWithoutLosingItOrTheReactionChoice() {
        val rules = ExtraAttack(CharacterLevel(5))
        val engine = f.engine()
        val first = rules.pay(f.state(), f.self, engine)
        val paused = engine.apply(first, f.attack, Effect.OpenReactionWindow(Effect.Heal(1)))
        assertFalse(paused.canAttack(f.hero))
        assertEquals(first.attackTurn, paused.attackTurn)
        assertThrows(IllegalArgumentException::class.java) { rules.pay(paused, f.self, engine) }
        val nonce = requireNotNull(paused.window).nonce
        val resumed = engine.respond(paused, f.hero, nonce, false)
        assertTrue(resumed.canAttack(f.hero))
        assertEquals(first.attackTurn, resumed.attackTurn)
        assertEquals(1, resumed.fighters.getValue(f.hero).resources.getValue(Resource(Pool.REACTION)).left)
        val accepted = engine.respond(paused, f.hero, nonce, true)
        assertTrue(accepted.canAttack(f.hero))
        assertEquals(first.attackTurn, accepted.attackTurn)
        assertEquals(0, accepted.fighters.getValue(f.hero).resources.getValue(Resource(Pool.REACTION)).left)
        val finished = rules.pay(resumed, f.self, engine)
        assertFalse(finished.canAttack(f.hero))
    }
}
