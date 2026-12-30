package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.DailyResistance
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Feet
import ai.aetherion.domain.FireCone
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.MonsterTraits
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

internal class LongRestResourcesTest : LongRestFixture() {
    @Test
    fun `short rest grants exact special resource recovery once without ordinary spell slot refresh`() {
        val rest = start().light(60).interrupt(owner, LongRestInterruption.INITIATIVE)
        val pools = rest.combatant.resources
        assertEquals(1, pools.getValue(Resource(Pool.RAGE)).left)
        assertEquals(1, pools.getValue(Resource(Pool.CHANNEL_DIVINITY)).left)
        assertEquals(4, pools.getValue(Resource(Pool.FOCUS)).left)
        assertEquals(2, rest.combatant.actor.slots.single().used.value)
        val spent = rest.spend(owner, d8, DicePort { 1 }).rest
        assertEquals(pools, spent.combatant.resources)
        val resumed = spent.resume(owner, spent.progress.now).light(1).interrupt(owner, LongRestInterruption.DAMAGE)
        assertEquals(pools, resumed.combatant.resources)
    }

    @Test
    fun `pact slot recovery is an explicit sheet count and never guessed from spell circle`() {
        val pact = LongRestProfile(
            AbilityScore(14),
            HitPoints(20),
            listOf(d8),
            emptyList(),
            mapOf(SpellCircle(1) to SlotCount(1)),
        )
        val rest = LongRest.start(unit(), pact, RestMinute(0)).light(60).interrupt(owner, LongRestInterruption.DAMAGE)
        assertEquals(1, rest.combatant.actor.slots.single().used.value)
    }

    @Test
    fun `an increased maximum is not reduced by ordinary rest recovery`() {
        val increased = unit().let { it.changeHealth(HealthChange.Maximum(24 - it.actor.maxHp.value)) }
        val result = start(increased).sleep(480).done()
        assertEquals(24, result.combatant.actor.maxHp.value)
        assertEquals(24, result.combatant.actor.hp.value)
    }

    @Test
    fun `long rest recharges per day resistance while short rest only recharges breath`() {
        val facts = MonsterFacts(
            10.0,
            ArmorClass(12),
            HitPoints(20),
            Feet(30),
            null,
            null,
            traits = MonsterTraits(
                fireCone = FireCone(Feet(30), DifficultyClass(15), DiceCount(8), 5),
                legendary = DailyResistance(3, 4),
            ),
        )
        val monster = unit().copy(creature = CreatureState(facts, resistanceSpent = 3, breathSpent = true))
        val interrupted = start(monster).sleep(60).interrupt(owner, LongRestInterruption.INITIATIVE)
        assertFalse(interrupted.combatant.creature!!.breathSpent)
        assertEquals(3, interrupted.combatant.creature!!.resistanceSpent)
        val completed = interrupted.resume(owner, interrupted.progress.now).sleep(480).done()
        assertEquals(0, completed.combatant.creature!!.resistanceSpent)
        assertEquals(3, completed.combatant.creature!!.resistanceLeft)
    }
}
