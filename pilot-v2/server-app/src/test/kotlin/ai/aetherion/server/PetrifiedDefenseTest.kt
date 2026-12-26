package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Trigger
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

/** SRD 5.2.1 pp. 17 and 186. Poison damage and the Poisoned condition are separate. */
class PetrifiedDefenseTest : CombatFixture() {
    private val stone = Effect.ApplyCondition(Condition.PETRIFIED)
    private val poison = Effect.ApplyCondition(Condition.POISONED)
    private val release = Effect.RemoveCondition(Condition.PETRIFIED)

    @Test
    fun replaySeparatesConditionImmunityFromPoisonDamageAcrossWorlds() {
        val root = Path.of(System.getProperty("aetherion.root"))
        val replay = ObjectMapper().readTree(root.resolve("arch-tests/replays/petrified-defenses.json").toFile())
        assertEquals(expectedCatalogHash().raw, replay.required("catalogSha256").asText())
        assertEquals(2, replay.required("subjects").size())
        assertEquals(2, replay.required("commands").size())
        for (subject in replay.required("subjects")) {
            checkCommands(ActorId(subject.asText()), replay.required("commands"))
        }
        assertTrue(thrown.isEmpty())
    }

    private fun checkCommands(actor: ActorId, commands: JsonNode) {
        val cause = Trigger(source, actor, turn)
        val base = CombatState(listOf(actor, source).associateWith { fighter(it) })
        for (case in commands) {
            val before = if (case.required("petrified").asBoolean()) base.step(stone, cause) else base
            val strike = WeaponStrike(DamageType.POISON, null, case.required("poisonDamage").asInt())
            val after = before.step(poison, cause).step(Effect.DealDamage(strike), cause).fighters.getValue(actor)
            assertEquals(case.required("poisonedAfterAttempt").asBoolean(), Condition.POISONED in after.conditions)
            assertEquals(case.required("hpAfter").asInt(), after.actor.hp.value)
        }
    }

    @Test
    fun resistanceCoversEveryDamageTypeAndEndsWithTheLastSource() {
        val both = initial().step(stone).step(stone, self)
        val first = both.victim.instancesOf(Condition.PETRIFIED).single { it.source == source }
        val one = both.step(Effect.RemoveCondition(Condition.PETRIFIED, first))
        val clear = one.step(release)
        for (type in DamageType.entries) {
            val effect = Effect.DealDamage(WeaponStrike(type, null, 7))
            assertEquals(27, both.step(effect).victim.actor.hp.value, type.name)
            assertEquals(27, one.step(effect).victim.actor.hp.value, type.name)
            assertEquals(23, clear.step(effect).victim.actor.hp.value, type.name)
        }
        assertFalse(Condition.POISONED in one.step(poison).victim.conditions)
        assertTrue(Condition.POISONED in clear.step(poison).victim.conditions)
    }

    @Test
    fun existingResistanceDoesNotStackAndImmunityStillWins() {
        val fire = DamageType.FIRE
        val mods = listOf(Modifier.Reduction(2), Modifier.Resistance(fire), Modifier.Vulnerability(fire))
        val both = initial(fighter(target, modifiers = mods)).step(stone).step(damage(9))
        assertEquals(6, requireNotNull(both.impact).taken)
        val immune = initial(fighter(target, modifiers = mods + Modifier.Immune(fire)))
        assertEquals(30, immune.step(stone).step(damage(9)).victim.actor.hp.value)
    }

    @Test
    fun resistancePrecedesTemporaryHitPointsAndVulnerabilityFollowsRounding() {
        val unit = fighter(target, modifiers = listOf(Modifier.Vulnerability(DamageType.FIRE)))
        val state = initial(unit).step(Effect.GrantTempHp(4, true)).step(stone).step(damage(7))
        val impact = requireNotNull(state.impact)
        assertEquals(3, impact.afterResistance)
        assertEquals(6, impact.taken)
        assertEquals(4, impact.absorbed)
        assertEquals(28, state.victim.actor.hp.value)
    }

    @Test
    fun attackRollUsesTheCurrentFormsConditionImmunityWithoutCuringPoison() {
        val poisoned = initial().step(poison)
        val skeleton = poisoned.step(Effect.TransformEntity(BlueprintId("monster:skeleton")))
        val attack = Trigger(target, source, turn)
        faces.addAll(listOf(17, 15, 3))
        assertEquals(17, skeleton.step(shot, attack).test!!.natural)
        assertEquals(listOf(20), thrown)
        val restored = skeleton.step(Effect.TransformEntity(null))
        assertEquals(3, restored.step(shot, attack).test!!.natural)
        assertEquals(poisoned.victim.instancesOf(Condition.POISONED), restored.victim.instancesOf(Condition.POISONED))
    }

    @Test
    fun earlierPoisonCanExpireDuringImmunityAndANewAttemptCannotLinger() {
        val prior = initial().step(poison)
        val old = prior.victim.instancesOf(Condition.POISONED).single()
        val protected = prior.step(stone).step(poison, self)
        val check = Effect.AbilityCheck(0, DifficultyClass(10))
        faces.addAll(listOf(16, 16, 4))
        assertEquals(16, protected.step(check, self).test!!.natural)
        assertEquals(listOf(20), thrown)
        assertEquals(4, protected.step(release).step(check, self).test!!.natural)
        val ended = protected.step(Effect.RemoveCondition(Condition.POISONED, old)).step(release)
        assertFalse(Condition.POISONED in ended.victim.conditions)
    }
}
