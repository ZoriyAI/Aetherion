package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.Condition
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/**
 * Регрессия: пересоздание ActorState только из id, hp и maxHp
 * при переносе единицы под ключ сцены молча сбрасывало временные хиты, концентрацию
 * и ячейки заклинаний. Именованный переход [reidentified] обязан сохранять все
 * жизненные показатели; [withReadiedResource] обязан отвергать классовые пулы.
 */
internal class CombatantTransitionsTest {
    @Test
    fun `reidentification preserves temp hp concentration and spent slots`() {
        val original = combatantTransitionCaster()
        val renamed = original.reidentified(ActorId("scene-key-7"))
        assertEquals(ActorId("scene-key-7"), renamed.actor.id)
        assertEquals(original, renamed.reidentified(original.actor.id))
        assertEquals(ActorId("mage"), original.actor.id)
        assertEquals(HitPoints(14), renamed.actor.hp)
        assertEquals(HitPoints(20), renamed.actor.maxHp)
        assertEquals(HitPoints(5), renamed.actor.tempHp)
        assertEquals(listOf(SpellId("spell:bless")), renamed.actor.activeConcentrations)
        assertEquals(listOf(SpellSlots(SpellCircle(1), SlotCount(2), SlotCount(4))), renamed.actor.slots)
    }

    @Test
    fun `reidentification preserves fallen death track and independent unconsciousness`() {
        val original = Combatant(
            ActorStateCodec.restore(
                ActorId("fallen"),
                HitPoints(0),
                HitPoints(20),
                HitPoints(5),
                slots = listOf(SpellSlots(SpellCircle(1), SlotCount(2), SlotCount(4))),
            ),
            ArmorClass(12),
            Point3(1.0, 0.0, 2.0),
            0.0,
            death = DeathTrack(successes = 1, failures = 2),
            conditionInstances = setOf(ConditionInstance(Condition.UNCONSCIOUS, ActorId("sleep-source"), 3)),
        )
        val renamed = original.reidentified(ActorId("fallen-scene-key"))
        assertEquals(ActorId("fallen-scene-key"), renamed.actor.id)
        assertEquals(original, renamed.reidentified(original.actor.id))
        assertEquals(original.death, renamed.death)
        assertEquals(original.recordedConditionInstances(), renamed.recordedConditionInstances())
        assertEquals(true, renamed.isUnconsciousFromHp())
        assertEquals(ActorId("fallen"), original.actor.id)
    }

    @Test
    fun `relocation keeps vitals and adjusts only position and movement`() {
        val moved = combatantTransitionCaster().relocated(Point3(9.0, 0.0, 9.0), 12.5)
        assertEquals(Point3(9.0, 0.0, 9.0), moved.point)
        assertEquals(12.5, moved.movementLeft)
        assertEquals(combatantTransitionCaster().actor, moved.actor)
    }

    @Test
    fun `modifier transitions preserve vitals and isolate replacement from registration`() {
        val original = combatantTransitionCaster()
        val key = ModifierId("advantage")
        val registered = original.withModifier(key, Modifier.Advantage)
        assertEquals(original.modifiers + (key to Modifier.Advantage), registered.modifiers)
        assertEquals(original, registered.withModifier(key, null))
        val replaced = registered.withSituationalModifiers(mapOf(key to Modifier.Disadvantage))
        assertEquals(mapOf(key to Modifier.Disadvantage), replaced.modifiers)
        assertEquals(original.actor, registered.actor)
        assertEquals(original.actor, replaced.actor)
        assertEquals(mapOf(ModifierId("ward") to Modifier.Advantage), original.modifiers)
    }

    @Test
    fun `readied resource accepts only action economy pools`() {
        val unit = combatantTransitionCaster()
        val ready = unit.withReadiedResource(Resource(Pool.BONUS_ACTION), Counter(1, 1))
        assertEquals(Counter(1, 1), ready.resources[Resource(Pool.BONUS_ACTION)])
        assertThrows(IllegalArgumentException::class.java) {
            unit.withReadiedResource(Resource(Pool.RAGE), Counter(1, 3))
        }
    }
}

/** Shared retained actor fixture for transition and collection-snapshot regressions. */
internal fun combatantTransitionCaster(): Combatant {
    val actor = ActorStateCodec.restore(
        ActorId("mage"),
        HitPoints(14),
        HitPoints(20),
        HitPoints(5),
        listOf(SpellId("spell:bless")),
        listOf(SpellSlots(SpellCircle(1), SlotCount(2), SlotCount(4))),
    )
    return Combatant(
        actor,
        ArmorClass(12),
        Point3(1.0, 0.0, 2.0),
        30.0,
        conditions = setOf(Condition.POISONED),
        conditionInstances = setOf(ConditionInstance(Condition.POISONED, ActorId("venom-source"), 7)),
        resources = mapOf(Resource(Pool.REACTION) to Counter(0, 1)),
        modifiers = mapOf(ModifierId("ward") to Modifier.Advantage),
        dangerSense = true,
        champion = true,
    )
}
