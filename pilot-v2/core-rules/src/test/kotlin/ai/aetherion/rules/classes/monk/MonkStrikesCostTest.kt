package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class MonkStrikesCostTest {
    private val f = DefensiveActionFixture
    private val action = Resource(Pool.ACTION)
    private val bonus = Resource(Pool.BONUS_ACTION)
    private val focus = Resource(Pool.FOCUS)
    private val monk = MonkStrikes(CharacterLevel(2), true)

    @Test
    fun classLevelAndEquipmentGateOnlyTheirOwnFeaturesWithoutMaterialisingFocus() {
        val state = f.state()
        val first = MonkStrikes(CharacterLevel(1), true)
        assertEquals(setOf(MonkCost.ACTION, MonkCost.BONUS), first.legal(state, f.hero, true))
        assertEquals(0, first.maximumFocus)
        for (level in listOf(2, 5, 10, 20)) {
            val rule = MonkStrikes(CharacterLevel(level), true)
            assertEquals(level, rule.maximumFocus)
            assertEquals(MonkCost.entries.toSet(), rule.legal(state, f.hero, true))
            assertEquals(
                setOf(MonkCost.ACTION, MonkCost.FLURRY, MonkCost.FOLLOW),
                MonkStrikes(CharacterLevel(level), false).legal(state, f.hero, true),
            )
        }
        assertEquals(setOf(MonkCost.ACTION), MonkStrikes(CharacterLevel(1), false).legal(state, f.hero, true))
        assertFalse(focus in state.fighters.getValue(f.hero).resources)
    }

    @Test
    fun bonusBeforeAnyActionRequiresNoAttackAndCannotBeSpentTwice() {
        val state = f.state()
        val paid = monk.pay(state, f.hero, false, MonkCost.BONUS, f.engine(), f.self)
        val unit = paid.fighters.getValue(f.hero)
        assertEquals(Counter(0, 1), unit.resources.getValue(bonus))
        assertEquals(Counter(1, 1), unit.resources.getValue(action))
        assertFalse(focus in unit.resources)
        assertEquals(setOf(MonkCost.ACTION), monk.legal(paid, f.hero, false))
        assertThrows(IllegalArgumentException::class.java) {
            monk.pay(paid, f.hero, false, MonkCost.BONUS, f.engine(), f.self)
        }
        assertEquals(state.version + 1, paid.version)
    }

    @Test
    fun flurryChargesOneFocusAndBonusWhileFollowIsFreeEvenAfterMovement() {
        val rule = MonkStrikes(CharacterLevel(2), false)
        val state = f.state()
        val paid = rule.pay(state, f.hero, false, MonkCost.FLURRY, f.engine(), f.self)
        assertEquals(Counter(1, 2), paid.fighters.getValue(f.hero).resources.getValue(focus))
        assertEquals(Counter(0, 1), paid.fighters.getValue(f.hero).resources.getValue(bonus))
        assertEquals(Counter(1, 1), paid.fighters.getValue(f.hero).resources.getValue(action))
        assertEquals(state.version + 1, paid.version)
        val moved = f.move(paid, 5.0)
        assertEquals(moved, rule.pay(moved, f.hero, true, MonkCost.FOLLOW, f.engine(), f.self))
        assertTrue(MonkCost.FOLLOW in rule.legal(moved, f.hero, true))
        assertFalse(MonkCost.FOLLOW in rule.legal(moved, f.hero, false))
        assertThrows(IllegalArgumentException::class.java) {
            rule.pay(moved, f.hero, false, MonkCost.FOLLOW, f.engine(), f.self)
        }
        assertThrows(IllegalArgumentException::class.java) {
            rule.pay(moved, f.hero, true, MonkCost.FLURRY, f.engine(), f.self)
        }
    }

    @Test
    fun ordinaryStrikeUsesExistingNonMagicActionAndPreservesBonus() {
        val surged = ActionSurge(CharacterLevel(2)).use(f.state(), f.hero)
        val first = monk.pay(surged, f.hero, false, MonkCost.ACTION, f.engine(), f.self)
        assertFalse(first.hasSurgeAction(f.hero))
        assertEquals(1, first.fighters.getValue(f.hero).resources.getValue(action).left)
        val second = monk.pay(first, f.hero, false, MonkCost.ACTION, f.engine(), f.self)
        assertEquals(0, second.fighters.getValue(f.hero).resources.getValue(action).left)
        assertEquals(1, second.fighters.getValue(f.hero).resources.getValue(bonus).left)
        assertEquals(setOf(MonkCost.BONUS, MonkCost.FLURRY), monk.legal(second, f.hero, false))
        assertThrows(IllegalArgumentException::class.java) {
            monk.pay(second, f.hero, false, MonkCost.ACTION, f.engine(), f.self)
        }
    }
}
