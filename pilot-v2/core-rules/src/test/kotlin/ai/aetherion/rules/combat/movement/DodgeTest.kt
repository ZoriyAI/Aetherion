package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.WeaponMastery
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class DodgeTest {
    private val f = DefensiveActionFixture

    @Test
    fun `dodge spends action and expires only at start of own next turn`() {
        val dodged = f.dodge()
        assertTrue(dodged.isDodging(f.hero))
        assertEquals(0, dodged.fighters.getValue(f.hero).resources.getValue(Resource(Pool.ACTION)).left)
        val other = f.start(f.start(dodged, f.enemy), f.other)
        assertTrue(other.isDodging(f.hero))
        assertFalse(f.start(other, f.hero).isDodging(f.hero))
    }

    @Test
    fun `all movement spent is different from speed zero`() {
        assertTrue(f.dodge(f.move(f.state(), 30.0)).isDodging(f.hero))
        assertFalse(f.dodge(f.state(0.0), 0.0).isDodging(f.hero))
    }

    @Test
    fun `incapacitation and speed zero permanently end dodge even if condition ends`() {
        for (type in listOf(Condition.INCAPACITATED, Condition.STUNNED, Condition.GRAPPLED, Condition.RESTRAINED)) {
            val lost = f.condition(f.dodge(), type, true)
            assertFalse(lost.isDodging(f.hero), type.name)
            assertFalse(f.condition(lost, type, false).isDodging(f.hero), type.name)
        }
        val lost = f.dodge(f.state(5.0), 5.0).applyTimedMastery(f.enemy, f.hero, WeaponMastery.SLOW)
        assertFalse(lost.isDodging(f.hero))
        assertFalse(f.start(lost, f.enemy).isDodging(f.hero))
    }

    @Test
    fun `exhaustion reaching zero speed permanently ends dodge`() {
        val lost = f.condition(f.dodge(f.state(5.0), 5.0), Condition.EXHAUSTION, true)
        assertFalse(lost.isDodging(f.hero))
        assertFalse(f.condition(lost, Condition.EXHAUSTION, false).isDodging(f.hero))
    }

    @Test
    fun `dodge gives disadvantage to melee and ranged spell attacks seen by defender`() {
        val dodged = f.dodge()
        for (enemies in listOf<Set<ActorId>?>(null, emptySet())) {
            val result = f.engine(19, 2).apply(dodged, f.attack, Effect.AttackRoll(0, f.clear, enemies))
            assertEquals(2, requireNotNull(result.test).natural)
            assertFalse(requireNotNull(result.test).success)
        }
    }

    @Test
    fun `dodge applies to opportunity attack resolved inside reaction window`() {
        val engine = f.engine(19, 2)
        val trigger = TimedMasteryFixture.trigger(f.hero, f.enemy)
        val opened = engine.apply(f.dodge(), trigger, Effect.OpenReactionWindow(Effect.AttackRoll(0, f.clear), true))
        val resolved = engine.respond(opened, f.enemy, opened.version, true)
        assertEquals(2, requireNotNull(resolved.test).natural)
        assertEquals(0, resolved.fighters.getValue(f.enemy).resources.getValue(Resource(Pool.REACTION)).left)
    }

    @Test
    fun `dodge checks defender sight and invisible attacker detection`() {
        val dodged = f.dodge()
        val invisible = dodged.replace(dodged.fighters.getValue(f.enemy).copy(conditions = setOf(Condition.INVISIBLE)))
        val unseen = f.engine(2, 19).apply(invisible, f.attack, Effect.AttackRoll(0, f.clear))
        assertEquals(19, requireNotNull(unseen.test).natural)
        val detected = f.engine(19, 2).apply(invisible, f.attack, Effect.AttackRoll(0, f.clear.copy(defenderDetectsInvisible = true)))
        assertEquals(2, requireNotNull(detected.test).natural)
        val blind = f.condition(dodged, Condition.BLINDED, true)
        val attacked = f.engine(2, 19).apply(blind, f.attack, Effect.AttackRoll(0, f.clear))
        assertEquals(19, requireNotNull(attacked.test).natural)
    }

    @Test
    fun `dexterity saves gain advantage independently of sight but other abilities do not`() {
        val blind = f.condition(f.dodge(), Condition.BLINDED, true)
        val save = f.engine(2, 19).apply(blind, f.attack, Effect.SavingThrow(0, DifficultyClass(15), SaveAbility.DEX))
        assertEquals(19, requireNotNull(save.test).natural)
        assertTrue(requireNotNull(save.test).advantage)
        val other = f.engine(2).apply(blind, f.attack, Effect.SavingThrow(0, DifficultyClass(15), SaveAbility.CON))
        assertEquals(2, requireNotNull(other.test).natural)
        assertFalse(requireNotNull(other.test).advantage)
        val obscure = f.engine(7).apply(f.dodge(), f.attack, Effect.AttackRoll(0, SightLine(Cover.NONE, true)))
        assertEquals(7, requireNotNull(obscure.test).natural)
    }
}
