package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.Cover
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Counter
import ai.aetherion.rules.DeathTrack
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.relocated
import ai.aetherion.rules.withReadiedResource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyBattleHandsTest : PartyBattleActionsFixture() {
    private val paladin = sheet("p1", ClassBasis.PALADIN)
    private val choice = HandsChoice("p2", 2, false)

    @Test
    fun healingZeroHpAllyRestoresConsciousnessAndDeathTrackWithoutDiceAndPreservesPeace() {
        val start = frame(paladin).withUnit(ally.hero) { fallen(it, DeathTrack(failures = 2)) }
            .copy(willing = setOf(firstResident))
        assertTrue(start.canUseHands(paladin, ally.hero))
        val after = start.layOnHands(paladin, engine, ally.hero, choice)
        val actor = after.state.fighters.getValue(paladin.hero)
        val healed = after.state.fighters.getValue(ally.hero)
        assertEquals(2, healed.actor.hp.value)
        assertEquals(2, after.healed)
        assertEquals(DeathTrack(), healed.death)
        assertFalse(Condition.UNCONSCIOUS in healed.conditions)
        assertTrue(Condition.PRONE in healed.conditions)
        assertEquals(1, actor.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(0, actor.resources.getValue(Resource(Pool.BONUS_ACTION)).left)
        assertEquals(3, actor.resources.getValue(Resource(Pool.LAY_ON_HANDS)).left)
        assertEquals(start.willing, after.willing)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun poisonedEnemyMayReceiveCleanseOnlyWithActualHealingAndExactCost() {
        val start = frame(paladin).withUnit(firstResident) { it.tweaked(conditions = setOf(Condition.POISONED)) }
        val selected = HandsChoice(firstResident.raw, 0, true)
        val after = start.layOnHands(paladin, engine, firstResident, selected)
        assertEquals(0, after.healed)
        assertFalse(Condition.POISONED in after.state.fighters.getValue(firstResident).conditions)
        assertEquals(0, after.state.fighters.getValue(paladin.hero).resources.getValue(Resource(Pool.LAY_ON_HANDS)).left)
        assertEquals(start.state.fighters.getValue(firstResident).actor.hp, after.state.fighters.getValue(firstResident).actor.hp)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun absentDeadDistantAndBlockedTargetsAndSpentBonusOrWrongOwnerRejectBeforeMutation() {
        val start = frame(paladin)
        val invalid = listOf(
            start.withUnit(ally.hero) { it.relocated(point = Point3(0.0, 10.0, 0.0)) },
            start.withUnit(ally.hero) { fallen(it, DeathTrack(dead = true)) },
            start.copy(
                state = start.state.copy(lines = start.state.lines + ((paladin.hero to ally.hero) to SightLine(Cover.TOTAL, false))),
            ),
            start.withUnit(paladin.hero) { it.withReadiedResource(Resource(Pool.BONUS_ACTION), Counter(0, 1)) },
            start.beginTurn(1),
        )
        invalid.forEach { frame ->
            val original = frame.state
            assertFalse(frame.canUseHands(paladin, ally.hero))
            assertThrows(IllegalArgumentException::class.java) { frame.layOnHands(paladin, engine, ally.hero, choice) }
            assertEquals(original, frame.state)
        }
        assertFalse(start.canUseHands(paladin, ActorId("p4")))
        assertFalse(start.canUseHands(caster, ally.hero))
        val unaffordable = choice.copy(points = 1, cleanse = true)
        val poisoned = engine.apply(
            start.state,
            Trigger(paladin.hero, ally.hero, TurnId("poison")),
            Effect.ApplyCondition(Condition.POISONED),
        )
        assertThrows(IllegalArgumentException::class.java) {
            start.copy(state = poisoned).layOnHands(paladin, engine, ally.hero, unaffordable)
        }
        assertTrue(Condition.POISONED in poisoned.fighters.getValue(ally.hero).conditions)
        assertTrue(thrown.isEmpty())
    }

    private fun fallen(unit: Combatant, track: DeathTrack) = CombatantFactory.assemble(
        ActorStateCodec.restore(unit.actor.id, HitPoints(0), unit.actor.maxHp),
        unit.ac,
        unit.point,
        0.0,
        track,
        resources = unit.resources,
    )
}
