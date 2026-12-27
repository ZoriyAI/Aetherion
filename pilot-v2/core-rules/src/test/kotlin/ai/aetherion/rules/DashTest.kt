package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.WeaponMastery
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class DashTest {
    private val f = DefensiveActionFixture

    @Test
    fun `dash spends an action and adds full speed after partial movement`() {
        val state = f.move(f.state(), 10.0)
        val dashed = f.engine().dash(state, f.self, 30.0)
        assertEquals(50.0, dashed.fighters.getValue(f.hero).movementLeft)
        assertEquals(0, dashed.fighters.getValue(f.hero).resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(1, dashed.fighters.getValue(f.hero).resources.getValue(Resource(Pool.REACTION)).left)
        assertEquals(1L, dashed.version - state.version)
        assertThrows(IllegalArgumentException::class.java) { f.engine().dash(dashed, f.self, 30.0) }
    }

    @Test
    fun `speed includes armor adjusted input mastery exhaustion and immobilization`() {
        val tired = f.condition(f.state(20.0), Condition.EXHAUSTION, true)
            .applyTimedMastery(f.enemy, f.hero, WeaponMastery.SLOW)
        assertEquals(5.0, tired.walkingSpeed(f.hero, 20.0))
        assertEquals(10.0, f.engine().dash(tired, f.self, 20.0).fighters.getValue(f.hero).movementLeft)
        for (type in listOf(Condition.GRAPPLED, Condition.RESTRAINED, Condition.PARALYZED, Condition.PETRIFIED, Condition.UNCONSCIOUS)) {
            assertEquals(0.0, f.condition(f.state(), type, true).walkingSpeed(f.hero, 30.0))
        }
        assertEquals(30.0, f.condition(f.state(), Condition.STUNNED, true).walkingSpeed(f.hero, 30.0))
    }

    @Test
    fun `slow after dash changes the entire allowance rather than only ordinary movement`() {
        val dashed = f.engine().dash(f.move(f.state(), 10.0), f.self, 30.0)
        val slowed = dashed.applyTimedMastery(f.enemy, f.hero, WeaponMastery.SLOW)
        assertEquals(30.0, slowed.fighters.getValue(f.hero).movementLeft)
        assertEquals(30.0, slowed.applyTimedMastery(f.other, f.hero, WeaponMastery.SLOW).fighters.getValue(f.hero).movementLeft)
    }

    @Test
    fun `slow cannot erase prior movement spending before a later dash`() {
        val spent = f.move(f.state(), 25.0)
        val slowed = spent.applyTimedMastery(f.enemy, f.hero, WeaponMastery.SLOW)
        assertEquals(0.0, slowed.fighters.getValue(f.hero).movementLeft)
        val dashed = f.engine().dash(slowed, f.self, 30.0)
        assertEquals(15.0, dashed.fighters.getValue(f.hero).movementLeft)
    }

    @Test
    fun `exhaustion after dash reduces both allowances and ending it restores unspent movement`() {
        val dashed = f.engine().dash(f.move(f.state(), 10.0), f.self, 30.0)
        val tired = f.condition(dashed, Condition.EXHAUSTION, true)
        assertEquals(40.0, tired.fighters.getValue(f.hero).movementLeft)
        assertEquals(50.0, f.condition(tired, Condition.EXHAUSTION, false).fighters.getValue(f.hero).movementLeft)
    }

    @Test
    fun `payMovement includes standing cost in subsequent speed changes and dash`() {
        val stood = f.state().payMovement(f.hero, 15.0)
        val slowed = stood.applyTimedMastery(f.enemy, f.hero, WeaponMastery.SLOW)
        assertEquals(25.0, f.engine().dash(slowed, f.self, 30.0).fighters.getValue(f.hero).movementLeft)
        assertThrows(IllegalArgumentException::class.java) { stood.payMovement(f.hero, 16.0) }
    }

    @Test
    fun `next turn resets dash and movement spent`() {
        val dashed = f.engine().dash(f.move(f.state(), 10.0), f.self, 30.0)
        val next = f.start(f.start(dashed, f.enemy), f.hero)
        assertEquals(30.0, next.fighters.getValue(f.hero).movementLeft)
        assertEquals(60.0, f.engine().dash(next, f.self, 30.0).fighters.getValue(f.hero).movementLeft)
    }

    @Test
    fun `defensive actions reject wrong actor pending windows invalid speed and incapacitation before payment`() {
        val engine = f.engine()
        val state = f.state()
        val wrong = TimedMasteryFixture.trigger(f.enemy, f.enemy)
        val missing = TimedMasteryFixture.trigger(ActorId("absent"), ActorId("absent"))
        val window = engine.apply(state, f.attack, Effect.OpenReactionWindow(Effect.Heal(1)))
        for (blocked in listOf(window, f.condition(state, Condition.INCAPACITATED, true))) {
            assertThrows(IllegalArgumentException::class.java) { engine.dash(blocked, f.self, 30.0) }
            assertThrows(IllegalArgumentException::class.java) { engine.dodge(blocked, f.self, 30.0) }
        }
        for (trigger in listOf(wrong, missing, f.attack)) {
            assertThrows(IllegalArgumentException::class.java) { engine.dash(state, trigger, 30.0) }
            assertThrows(IllegalArgumentException::class.java) { engine.dodge(state, trigger, 30.0) }
        }
        for (speed in listOf(-1.0, Double.NaN, Double.POSITIVE_INFINITY)) {
            assertThrows(IllegalArgumentException::class.java) { engine.dash(state, f.self, speed) }
            assertThrows(IllegalArgumentException::class.java) { engine.dodge(state, f.self, speed) }
        }
        assertEquals(1, state.fighters.getValue(f.hero).resources.getValue(Resource(Pool.ACTION)).left)
    }
}
