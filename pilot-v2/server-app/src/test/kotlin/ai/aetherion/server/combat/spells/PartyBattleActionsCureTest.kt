package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.Cover
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DeathTrack
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyBattleActionsCureTest : PartyBattleActionsFixture() {
    @Test
    fun cureSelectedZeroHpAllyResetsDeathTrackWithoutHealingCasterOrRollingTwice() {
        val start = frame().withUnit(ally.hero) { fallen(it, DeathTrack(failures = 2)) }
        val action = actions()
        assertTrue("CURE:p2" in action.legal(start))
        assertTrue("CURE:p1" in action.legal(start))
        assertTrue("CURE:resident:opening" in action.legal(start))
        faces.addAll(listOf(4, 5))
        val healed = action.apply(start, "CURE:p2")
        val giver = healed.state.fighters.getValue(caster.hero)
        val recipient = healed.state.fighters.getValue(ally.hero)
        assertEquals(12, recipient.actor.hp.value)
        assertEquals(12, healed.healed)
        assertEquals(DeathTrack(), recipient.death)
        assertFalse(Condition.UNCONSCIOUS in recipient.conditions)
        assertTrue(Condition.PRONE in recipient.conditions)
        assertEquals(caster.maximumHp.value, giver.actor.hp.value)
        assertEquals(1, giver.actor.slots.single().used.value)
        assertEquals(0, giver.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(1, giver.resources.getValue(Resource(Pool.REACTION)).left)
        assertEquals(listOf(8, 8), thrown)
        assertThrows(IllegalArgumentException::class.java) { action.apply(healed, "CURE:p2") }
        assertEquals(listOf(8, 8), thrown)
    }

    @Test
    fun missingDistantDeadAndTotalCoverTargetsFailBeforeSlotActionOrDice() {
        val start = frame()
        val action = actions()
        val distant = start.withUnit(ally.hero) { it.relocated(point = Point3(0.0, 10.0, 0.0)) }
        val dead = start.withUnit(ally.hero) { fallen(it, DeathTrack(dead = true)) }
        val blocked = start.copy(
            state = start.state.copy(
                lines =
                start.state.lines + ((caster.hero to ally.hero) to SightLine(Cover.TOTAL, false)),
            ),
        )
        listOf(distant, dead, blocked).forEach { invalid ->
            assertFalse("CURE:p2" in action.legal(invalid))
            assertThrows(IllegalArgumentException::class.java) { action.apply(invalid, "CURE:p2") }
            assertEquals(start.state.fighters.getValue(caster.hero), invalid.state.fighters.getValue(caster.hero))
        }
        assertFalse(profile.cure.available(caster, start, ActorId("missing")))
        assertThrows(IllegalArgumentException::class.java) { action.apply(start, "CURE:missing") }
        assertEquals(emptyList<Int>(), thrown)
    }

    @Test
    fun touchNeedsNoSightAndMayHealResidentOrSelfAtFullHealth() {
        val start = frame().let {
            it.copy(state = it.state.copy(lines = it.state.lines + ((caster.hero to firstResident) to SightLine(Cover.NONE, true))))
        }
        assertTrue("CURE:resident:opening" in actions().legal(start))
        faces.addAll(listOf(1, 1))
        val healed = actions().apply(start, "CURE:resident:opening")
        assertEquals(0, healed.healed)
        assertEquals(1, healed.state.fighters.getValue(caster.hero).actor.slots.single().used.value)
        assertEquals(listOf(8, 8), thrown)
    }

    @Test
    fun preparationArmorHandsSlotTurnAndOneSlotPerTurnRemainRequired() {
        val held = HeldWeapon("p1", "item:" + "c".repeat(32), "weapon:club", "STR")
        val blockedSheets = listOf(
            sheet("p1", ClassBasis.BARD),
            sheet("p1", ClassBasis.BARD, true, armor = HeroArmor.PLATE),
            sheet("p1", ClassBasis.BARD, true, held = held, shield = true),
        )
        blockedSheets.forEach { sheet -> assertFalse(actions(sheet).legal(frame(sheet)).any { it.startsWith("CURE:") }) }
        val start = frame()
        val cast = start.copy(state = start.state.copy(slotCasters = setOf(caster.hero)))
        val empty = start.withUnit(caster.hero) { unit ->
            unit.tweaked(
                actor = ActorStateCodec.restore(
                    unit.actor.id,
                    unit.actor.hp,
                    unit.actor.maxHp,
                    slots = unit.actor.slots.map {
                        it.copy(used = it.max)
                    },
                ),
            )
        }
        assertFalse(actions().legal(cast).any { it.startsWith("CURE:") })
        assertFalse(actions().legal(empty).any { it.startsWith("CURE:") })
        assertFalse(actions().legal(start.beginTurn(1)).any { it.startsWith("CURE:") })
        assertEquals(emptyList<Int>(), thrown)
    }

    private fun fallen(unit: Combatant, death: DeathTrack): Combatant = CombatantFactory.assemble(
        ActorStateCodec.restore(unit.actor.id, HitPoints(0), unit.actor.maxHp),
        unit.ac,
        unit.point,
        0.0,
        death,
        resources = unit.resources,
    )
}
