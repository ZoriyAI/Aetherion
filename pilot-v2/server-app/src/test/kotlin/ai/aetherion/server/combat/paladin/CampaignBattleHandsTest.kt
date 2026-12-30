package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.Attitude
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Reception
import ai.aetherion.rules.Skill
import ai.aetherion.rules.SneakAttack
import ai.aetherion.rules.Trigger
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignBattleHandsTest : CampaignCureFixture() {
    private fun paladin() = cureSheet(ClassBasis.PALADIN, prepared = false)
    private val choice = HandsChoice("p1", 3, false)

    @Test
    fun explicitChoicePaysOnlyBonusAndStockReportsActualHealingAndReplaysWithoutDice() {
        val sheet = paladin()
        val actor = ActorRuntimeState.fresh(sheet).copy(currentHp = sheet.maximumHp.value - 1, concentration = "spell:bless")
        val start = begin(sheet, actor)
        assertFalse("LAY_ON_HANDS" in (start.view["legal"] as List<*>))
        val after = battle.act(sheet, start.journal, BattleOrder.LAY_ON_HANDS, hands = choice)
        assertEquals(sheet.maximumHp.value, after.actor.currentHp)
        assertEquals(1, after.frame.healed)
        assertEquals("spell:bless", after.actor.concentration)
        assertEquals(actor.slots, after.actor.slots)
        assertEquals(0, after.actor.resources.single { it.pool == Pool.BONUS_ACTION }.left)
        assertEquals(1, after.actor.resources.single { it.pool == Pool.ACTION }.left)
        assertEquals(2, after.actor.resources.single { it.pool == Pool.LAY_ON_HANDS }.left)
        assertEquals(choice, after.journal.decisions.single().hands)
        assertTrue(after.journal.decisions.single().rolls.isEmpty())
        val saved = trialJson.readValue(trialJson.writeValueAsBytes(after.journal), BattleJournal::class.java)
        assertEquals(after, battle.resume(sheet, saved))
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, saved, BattleOrder.LAY_ON_HANDS, hands = choice) }
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun duelMapsOnlyItsExactResidentIdentityAndMayHealHostileTarget() {
        val sheet = paladin()
        faces.addAll(listOf(20, 1))
        val resident = CampaignResident(ResidentKey.SECOND.instance, 1, battle.residentMaximum)
        val start = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30, resident, ResidentKey.SECOND)
        for (id in listOf("npc", ResidentKey.OPENING.instance, "p2")) {
            assertThrows(IllegalArgumentException::class.java) {
                battle.act(sheet, start.journal, BattleOrder.LAY_ON_HANDS, hands = choice.copy(target = id))
            }
        }
        val after = battle.act(sheet, start.journal, BattleOrder.LAY_ON_HANDS, hands = choice.copy(target = ResidentKey.SECOND.instance))
        assertEquals(4, after.resident.hp)
        assertEquals(3, after.frame.healed)
        assertEquals(after, battle.resume(sheet, after.journal))
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun danglingMissingMixedMarkersUnexpectedDiceAndInvalidCostsRejectDuringReplay() {
        val sheet = paladin()
        val start = begin(sheet)
        val good = BattleDecision(BattleOrder.LAY_ON_HANDS, emptyList(), hands = choice)
        val terms = InfluenceTerms(ResidentKey.OPENING, false, Reception.WILLING, Attitude.FRIENDLY, Skill.PERSUASION)
        assertThrows(IllegalArgumentException::class.java) { choice.copy(points = 0) }
        val bad = listOf(
            good.copy(hands = null),
            good.copy(order = BattleOrder.END_TURN),
            good.copy(influence = terms),
            good.copy(sneakOffer = true),
            good.copy(rolls = listOf(ThrownFace(20, 1))),
            good.copy(hands = choice.copy(points = 6)),
            good.copy(hands = choice.copy(cleanse = true)),
        )
        bad.forEach { decision ->
            assertThrows(IllegalArgumentException::class.java) { battle.resume(sheet, start.journal.copy(decisions = listOf(decision))) }
        }
        val npc = battle.act(sheet, start.journal, BattleOrder.END_TURN)
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, npc.journal, BattleOrder.LAY_ON_HANDS, hands = choice) }
        val ended = battle.act(sheet, npc.journal, BattleOrder.TRUCE)
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, ended.journal, BattleOrder.LAY_ON_HANDS, hands = choice) }
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun pendingPhasesBlockBeforePaymentWhileHealingPreservesPeace() {
        val sheet = paladin()
        val start = begin(sheet).frame
        val trigger = Trigger(ActorId("npc"), sheet.hero, TurnId("pending"))
        val reaction = engine.apply(start.state, trigger, Effect.OpenReactionWindow(Effect.Heal(1)))
        val unable = start.state.fighters.getValue(sheet.hero).tweaked(conditions = setOf(Condition.INCAPACITATED))
        val invalid = listOf(
            start.copy(state = reaction),
            start.copy(state = start.state.copy(awaitingConcentration = trigger)),
            start.copy(pendingSneak = PendingSneak(trigger, SneakAttack(1, emptySet()), opportunity = true)),
            start.copy(deathSaveDue = true),
            start.copy(truce = true),
            start.copy(order = start.order.advance()),
            start.copy(state = start.state.copy(fighters = start.state.fighters + (sheet.hero to unable))),
        )
        invalid.forEach { frame ->
            assertFalse(frame.canUseHands(sheet, sheet.hero))
            assertThrows(IllegalArgumentException::class.java) { frame.layOnHands(sheet, engine, sheet.hero, choice) }
        }
        val peace = start.copy(willing = setOf(ActorId("npc")))
        assertEquals(peace.willing, peace.layOnHands(sheet, engine, sheet.hero, choice).willing)
        assertEquals(peace, peace.afterOrder("LAY_ON_HANDS"))
        assertEquals(listOf(20, 20), thrown)
    }
}
