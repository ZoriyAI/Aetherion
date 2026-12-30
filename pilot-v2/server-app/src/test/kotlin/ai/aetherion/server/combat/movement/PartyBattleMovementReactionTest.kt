package ai.aetherion.server

import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.HeroArmorTable
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyBattleMovementReactionTest : PartyBattleMovementFixture() {
    @Test
    fun concentrationPausesBeforeCrossingAndDoesNotRepeatTheAttack() {
        val initial = frame()
        val unit = initial.state.fighters.getValue(npc)
        val concentrating = unit.tweaked(
            actor = ActorStateCodec.restore(
                unit.actor.id,
                unit.actor.hp,
                unit.actor.maxHp,
                unit.actor.tempHp,
                listOf(SpellId("spell:bless")),
                unit.actor.slots,
            ),
        )
        val start = initial.copy(state = initial.state.copy(fighters = initial.state.fighters + (npc to concentrating)))
        val firstWindow = motion.move(start, BattleOrder.RETREAT, first.hero)
        faces.addAll(listOf(15, 1))
        val hurt = motion.answer(firstWindow, BattleOrder.ACCEPT)
        assertEquals(npc, hurt.state.awaitingConcentration?.target)
        assertEquals(Point3(5.0, 0.0, 0.0), hurt.state.fighters.getValue(npc).point)
        assertEquals(listOf(20), thrown)
        val saved = motion.concentration(hurt)
        assertEquals(second.hero, saved.next)
        assertTrue(saved.state.fighters.getValue(npc).actor.activeConcentrations.isEmpty())
        assertEquals(listOf(20, 20), thrown)
        val moved = motion.answer(saved, BattleOrder.DECLINE)
        assertNull(moved.passage)
        assertEquals(Point3(10.0, 0.0, 0.0), moved.state.fighters.getValue(npc).point)
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun weaponAndUntrainedArmorBelongToTheHeroWhoActuallyAnswers() {
        val club = HeldWeapon("p2", "item:" + "d".repeat(32), "weapon:club", "STR")
        val wizard = characterInput(ClassBasis.WIZARD).copy(strength = 10, armor = HeroArmor.CHAIN_MAIL, shield = false)
            .build(TrialHero("p2", "Armored wizard", ClassBasis.WIZARD, "Open ground"), HeroArmorTable.load(catalog), club)
        val local = PartyBattleMovement(linkedMapOf(first.hero to first, wizard.hero to wizard), profile, engine)
        val waiting = local.move(frame(), BattleOrder.RETREAT, first.hero)
        val next = local.answer(waiting, BattleOrder.DECLINE)
        faces.addAll(listOf(18, 2))
        val moved = local.answer(next, BattleOrder.ACCEPT_WEAPON)
        assertEquals(listOf(20, 20), thrown)
        assertEquals(false, moved.hit)
        assertEquals(0, moved.damage)
        assertEquals(30, moved.state.fighters.getValue(npc).actor.hp.value)
        assertTrue(moved.state.fighters.getValue(wizard.hero).modifiers.isEmpty())
        assertTrue(moved.state.fighters.getValue(first.hero).modifiers.isEmpty())
    }
}
