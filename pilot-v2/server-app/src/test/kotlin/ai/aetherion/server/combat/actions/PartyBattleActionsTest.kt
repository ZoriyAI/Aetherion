package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyBattleActionsTest : PartyBattleActionsFixture() {
    @Test
    fun targetIdentityAndSideAreCheckedBeforeSpendingOrRolling() {
        val start = frame()
        val action = actions()
        val legal = action.legal(start)
        assertTrue("STRIKE:resident:opening" in legal && "STRIKE:resident:contact" in legal)
        assertFalse("STRIKE:p2" in legal || "STRIKE:p1" in legal || "CURE_SELF" in legal)
        listOf("STRIKE:p2", "STRIKE:resident:absent", "STRIKE", "WEAPON:resident:opening").forEach { key ->
            assertThrows(IllegalArgumentException::class.java) { action.apply(start, key) }
        }
        assertEquals(emptyList<Int>(), thrown)
        faces.add(15)
        val hit = action.apply(start, "STRIKE:resident:contact")
        assertEquals(true, hit.hit)
        assertEquals(1, hit.damage)
        assertEquals(profile.maximumHp, hit.state.fighters.getValue(firstResident).actor.hp.value)
        assertEquals(profile.maximumHp - 1, hit.state.fighters.getValue(secondResident).actor.hp.value)
        assertEquals(0, hit.state.fighters.getValue(caster.hero).resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(listOf(20), thrown)
        assertThrows(IllegalArgumentException::class.java) { action.apply(hit, "STRIKE:resident:opening") }
    }

    @Test
    fun residentAttackUsesResidentBaselineAndSelectedHero() {
        val strong = sheet("p1", ClassBasis.BARD, strength = 20)
        val start = frame(strong).beginTurn(3)
        val action = actions(strong)
        assertTrue("STRIKE:p1" in action.legal(start) && "STRIKE:p2" in action.legal(start))
        assertFalse(action.legal(start).any { it.startsWith("WEAPON:") || it.startsWith("CURE:") || it.startsWith("STRIKE:resident:") })
        faces.add(9)
        val hit = action.apply(start, "STRIKE:p2")
        assertEquals(true, hit.hit)
        assertEquals(1, hit.damage)
        assertEquals(ally.maximumHp.value - 1, hit.state.fighters.getValue(ally.hero).actor.hp.value)
        assertEquals(caster.maximumHp.value, hit.state.fighters.getValue(caster.hero).actor.hp.value)
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun heldWeaponUsesItsExistingDamageDiceOnce() {
        val held = HeldWeapon("p1", "item:" + "c".repeat(32), "weapon:club", "STR")
        val armed = sheet("p1", ClassBasis.BARD, true, held)
        val action = actions(armed)
        faces.addAll(listOf(15, 3))
        val hit = action.apply(frame(armed), "WEAPON:resident:opening")
        assertEquals(3, hit.damage)
        assertEquals(listOf(20, 4), thrown)
        assertEquals(profile.maximumHp - 3, hit.state.fighters.getValue(firstResident).actor.hp.value)
    }

    @Test
    fun rangeClearPathAndCharmRestrictEachTargetSeparately() {
        val start = frame().withUnit(secondResident) { it.relocated(point = Point3(15.0, 5.0, 0.0)) }
        val blocked = start.copy(
            state = start.state.copy(
                lines =
                start.state.lines + ((caster.hero to firstResident) to SightLine(Cover.TOTAL, false)),
            ),
        )
        assertFalse(actions().legal(blocked).any { it.startsWith("STRIKE:") })
        val charm = Trigger(firstResident, caster.hero, TurnId("charm"))
        val charmed = frame().let { it.copy(state = engine.apply(it.state, charm, Effect.ApplyCondition(Condition.CHARMED))) }
        assertFalse("STRIKE:resident:opening" in actions().legal(charmed))
        assertTrue("STRIKE:resident:contact" in actions().legal(charmed))
        assertEquals(emptyList<Int>(), thrown)
    }

    @Test
    fun pendingDecisionsAndIncapacitationNeverOfferActions() {
        val start = frame()
        val action = actions()
        assertEquals(emptyList<String>(), action.legal(start.copy(deathSaveDue = true)))
        assertEquals(emptyList<String>(), action.legal(start.copy(truce = true)))
        val reaction = Effect.OpenReactionWindow(Effect.DealDamage(profile.strike(caster, profile.npc)))
        val pending = engine.apply(start.state, Trigger(caster.hero, firstResident, TurnId("reaction")), reaction)
        assertEquals(emptyList<String>(), action.legal(start.copy(state = pending)))
        val unable = start.withUnit(ActorId("p1")) { it.tweaked(conditions = setOf(Condition.INCAPACITATED)) }
        assertFalse(action.legal(unable).any { it.startsWith("STRIKE:") || it.startsWith("CURE:") || it == "DISENGAGE" })
    }
}
