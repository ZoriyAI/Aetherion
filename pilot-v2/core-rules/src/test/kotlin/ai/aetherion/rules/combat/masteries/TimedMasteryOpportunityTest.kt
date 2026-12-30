package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.Feet
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class TimedMasteryOpportunityTest {
    private val f = TimedMasteryFixture

    @Test
    fun `opportunity roll consumes sap and matching vex even when they cancel`() {
        val state = f.start(f.state(), f.target).applyTimedMastery(f.first, f.second, WeaponMastery.SAP)
            .applyTimedMastery(f.second, f.target, WeaponMastery.VEX)
        val passage = PassageEngine(f.engine(12))
        val waiting = passage.begin(state, route())
        val done = passage.answer(waiting, f.second, waiting.state.version, true)
        assertTrue(done.completed)
        assertTrue(done.state.timedMasteries.effects.isEmpty())
        assertEquals(0, done.state.fighters.getValue(f.second).resources.getValue(Resource(Pool.REACTION)).left)
    }

    @Test
    fun `slow from opportunity hit stops retained route before unaffordable step`() {
        val state = f.start(f.state(), f.target)
        val unit = state.fighters.getValue(f.target).copy(movementLeft = 10.0)
        val passage = PassageEngine(f.engine(12))
        val waiting = passage.begin(state.replace(unit), route())
        val done = passage.answer(waiting, f.second, waiting.state.version, true, weaponMastery = WeaponMastery.SLOW)
        assertTrue(done.stopped)
        assertFalse(done.completed)
        assertEquals(0, done.cursor)
        assertEquals(Point3(10.0, 0.0, 0.0), done.state.fighters.getValue(f.target).point)
        assertEquals(0.0, done.state.fighters.getValue(f.target).movementLeft)
    }

    @Test
    fun `slow opportunity rider accepts damage fully absorbed by temporary hit points`() {
        val state = f.state()
        val unit = state.fighters.getValue(f.target).changeHealth(HealthChange.Temporary(5, true))
        val done = resolve(state.replace(unit), WeaponMastery.SLOW, 12)
        assertEquals(HitPoints(20), done.state.fighters.getValue(f.target).actor.hp)
        assertEquals(HitPoints(4), done.state.fighters.getValue(f.target).actor.tempHp)
        assertEquals(WeaponMastery.SLOW, done.state.timedMasteries.effects.single().mastery)
    }

    @Test
    fun `immune hit permits sap but not damage dependent slow or vex`() {
        val state = f.state()
        val unit = state.fighters.getValue(f.target).copy(
            modifiers = mapOf(ModifierId("immune") to Modifier.Immune(DamageType.SLASHING)),
        )
        val immune = state.replace(unit)
        assertEquals(WeaponMastery.SAP, resolve(immune, WeaponMastery.SAP, 12).state.timedMasteries.effects.single().mastery)
        assertTrue(resolve(immune, WeaponMastery.SLOW, 12).state.timedMasteries.effects.isEmpty())
        assertTrue(resolve(immune, WeaponMastery.VEX, 12).state.timedMasteries.effects.isEmpty())
    }

    @Test
    fun `miss and declined opportunity never apply mastery`() {
        assertTrue(resolve(f.state(), WeaponMastery.SAP, 1).state.timedMasteries.effects.isEmpty())
        val passage = PassageEngine(f.engine())
        val waiting = passage.begin(f.state(), route())
        val declined = passage.answer(waiting, f.second, waiting.state.version, false, weaponMastery = WeaponMastery.SAP)
        assertTrue(declined.completed)
        assertTrue(declined.state.timedMasteries.effects.isEmpty())
    }

    @Test
    fun `already slowed mover is not charged another ten feet by opportunity hit`() {
        val state = f.state().applyTimedMastery(f.first, f.target, WeaponMastery.SLOW)
        val done = resolve(state, WeaponMastery.SLOW, 12)
        assertTrue(done.completed)
        assertEquals(10.0, done.state.fighters.getValue(f.target).movementLeft)
        assertEquals(2, done.state.timedMasteries.effects.size)
    }

    private fun resolve(state: CombatState, mastery: WeaponMastery, face: Int): PassageProgress {
        val passage = PassageEngine(f.engine(face))
        val waiting = passage.begin(state, route())
        return passage.answer(waiting, f.second, waiting.state.version, true, weaponMastery = mastery)
    }

    private fun route(): Passage = Passage(
        f.target,
        f.trigger(f.target, f.target).turn,
        Travel.Walk,
        listOf(
            PassageStep(
                Point3(15.0, 0.0, 0.0),
                false,
                listOf(MeleeOption(f.second, Feet(5), f.clear, 0, WeaponStrike(DamageType.SLASHING, null, 1), 0)),
            ),
            PassageStep(Point3(20.0, 0.0, 0.0), false, emptyList()),
        ),
    )
}
