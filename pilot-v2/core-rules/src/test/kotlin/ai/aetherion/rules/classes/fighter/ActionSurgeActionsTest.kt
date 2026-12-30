package ai.aetherion.rules

import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellSlots
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ActionSurgeActionsTest {
    private val f = DefensiveActionFixture
    private val feature = ActionSurge(CharacterLevel(2))
    private val action = Resource(Pool.ACTION)

    @Test
    fun dashThenDodgeUseExtraFirstThenOrdinaryAndDoNotPermitAThirdAction() {
        val initial = feature.use(f.state(), f.hero)
        val dashed = f.engine().dash(initial, f.self, 30.0)
        assertEquals(60.0, dashed.fighters.getValue(f.hero).movementLeft)
        assertEquals(1, dashed.fighters.getValue(f.hero).resources.getValue(action).left)
        assertFalse(dashed.hasSurgeAction(f.hero))
        val dodged = f.engine().dodge(dashed, f.self, 30.0)
        assertTrue(dodged.isDodging(f.hero))
        assertEquals(0, dodged.fighters.getValue(f.hero).resources.getValue(action).left)
        assertFalse(dodged.canTakeNonMagicAction(f.hero))
        assertThrows(IllegalArgumentException::class.java) { f.engine().dash(dodged, f.self, 30.0) }
        assertEquals(initial.version + 2, dodged.version)
    }

    @Test
    fun ordinaryActionMayBeSpentBeforeActivationAndTheExtraAllowsExactlyOneMoreDash() {
        val first = f.engine().dash(f.state(), f.self, 30.0)
        val surged = feature.use(first, f.hero)
        assertEquals(0, surged.fighters.getValue(f.hero).resources.getValue(action).left)
        val twice = f.engine().dash(surged, f.self, 30.0)
        assertEquals(90.0, twice.fighters.getValue(f.hero).movementLeft)
        assertFalse(twice.canTakeNonMagicAction(f.hero))
    }

    @Test
    fun influenceConsumesTheExtraWithoutSpendingTheOrdinaryActionOrRollingForWillingTargets() {
        val social = InfluenceFixture
        val initial = feature.use(social.state(), social.hero)
        val willing = Influence(Reception.WILLING, Attitude.INDIFFERENT, Skill.PERSUASION, 10)
        assertTrue(canInfluence(initial, social.hero, social.npc))
        val result = social.resolve(initial, willing)
        assertEquals(1, social.action(result))
        assertFalse(result.hasSurgeAction(social.hero))
        assertEquals(initial.version + 1, result.version)
        val ordinary = social.resolve(result, willing)
        assertEquals(0, social.action(ordinary))
        assertFalse(canInfluence(ordinary, social.hero, social.npc))
    }

    @Test
    fun restrictedActionDoesNotPayForMagicAndOrdinaryMagicLeavesItAvailable() {
        val state = f.state()
        val unit = state.fighters.getValue(f.hero)
        val actor = unit.actor
        val caster = ActorStateCodec.restore(
            actor.id,
            actor.hp,
            actor.maxHp,
            actor.tempHp,
            actor.activeConcentrations,
            listOf(SpellSlots(SpellCircle(1), SlotCount(0), SlotCount(2))),
        )
        val surged = feature.use(state.replace(unit.copy(actor = caster)), f.hero)
        val extraSpent = f.engine().spendNonMagicAction(surged, f.self)
        val magicPaid = f.engine().apply(extraSpent, f.self, Effect.SpendResource(action))
        val cast = f.engine().apply(magicPaid, f.self, Effect.CastWithSlot(SpellCircle(1)))
        assertEquals(1, cast.fighters.getValue(f.hero).actor.slots.single().used.value)
        assertFalse(cast.canTakeNonMagicAction(f.hero))
        val magicFirst = f.engine().apply(surged, f.self, Effect.SpendResource(action))
        assertTrue(magicFirst.hasSurgeAction(f.hero))
        assertThrows(IllegalArgumentException::class.java) { f.engine().apply(magicFirst, f.self, Effect.SpendResource(action)) }
        assertEquals(1, surged.fighters.getValue(f.hero).resources.getValue(action).maximum)
        assertTrue(magicFirst.canTakeNonMagicAction(f.hero))
    }
}
