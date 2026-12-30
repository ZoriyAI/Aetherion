package ai.aetherion.server

import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Exercises both battle adapters against the shared Font rule, including interruption and journal boundaries. */
internal class CampaignBattleFontTest : CampaignBattleFontFixture() {
    @Test
    fun partyChoosesTheExactCircleWithEveryActionSpentAndPreservesTheEntireOtherFrame() {
        val sheet = fifth(ClassBasis.BARD)
        val stock = requireNotNull(sheet.bardic).maximum
        val initial = spent(frame(sheet), sheet, stock - 1).withUnit(sheet.hero) { unit ->
            unit.tweaked(
                resources = unit.resources.mapValues { (resource, count) ->
                    if (resource.pool in setOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION)) count.copy(left = 0) else count
                },
            )
        }.copy(willing = setOf(firstResident), hit = false, damage = 0, flurryOwner = sheet.hero)
        val withCasting = initial.copy(state = initial.state.copy(slotCasters = setOf(sheet.hero)))
        val field = field(sheet, withCasting)
        assertEquals(listOf(1, 2, 3).map { "FONT_OF_INSPIRATION:$it" }, field.legal(initial).filter { it.isFontOrder() })
        val after = field.play(withCasting, "FONT_OF_INSPIRATION:3", DicePort { error("Font must not roll") }, null, null)
        val beforeUnit = initial.state.fighters.getValue(sheet.hero)
        val afterUnit = after.state.fighters.getValue(sheet.hero)
        assertEquals(stock, afterUnit.resources.getValue(Resource(Pool.BARDIC_INSPIRATION)).left)
        assertEquals(1, afterUnit.actor.slots.single { it.circle.value == 3 }.used.value)
        assertEquals(
            beforeUnit.resources.filterKeys { it.pool != Pool.BARDIC_INSPIRATION },
            afterUnit.resources.filterKeys {
                it.pool != Pool.BARDIC_INSPIRATION
            },
        )
        assertEquals(withCasting, after.copy(state = withCasting.state))
        assertEquals(withCasting.state.slotCasters, after.state.slotCasters)
        assertEquals(initial.state.fighters - sheet.hero, after.state.fighters - sheet.hero)
        assertFalse(field.legal(after).any { it.isFontOrder() })
        assertThrows(IllegalArgumentException::class.java) {
            field.play(after, "FONT_OF_INSPIRATION:1", DicePort { error("No roll") }, null, null)
        }
        assertEquals(emptyList<Int>(), thrown)
    }

    @Test
    fun wrongCircleMalformedKeyWrongActorLowerLevelAndDisabilityRejectBeforeSpending() {
        val sheet = fifth(ClassBasis.BARD)
        val initial = spent(frame(sheet), sheet, 0)
        val actions = actions(sheet)
        for (key in listOf("FONT_OF_INSPIRATION:0", "FONT_OF_INSPIRATION:4", "FONT_OF_INSPIRATION:1:p2", "FONT_FIRST")) {
            assertThrows(IllegalArgumentException::class.java) { actions.apply(initial, key) }
        }
        val noSlots = initial.withUnit(sheet.hero) { unit ->
            unit.tweaked(
                actor = ActorStateCodec.restore(
                    unit.actor.id,
                    unit.actor.hp,
                    unit.actor.maxHp,
                    unit.actor.tempHp,
                    unit.actor.activeConcentrations,
                    unit.actor.slots.map { it.copy(used = it.max) },
                ),
            )
        }
        val disabled = initial.withUnit(sheet.hero) { it.tweaked(conditions = setOf(Condition.INCAPACITATED)) }
        val othersTurn = initial.beginTurn(1)
        for (blocked in listOf(noSlots, disabled, othersTurn, initial.copy(deathSaveDue = true))) {
            assertFalse(actions.legal(blocked).any { it.isFontOrder() })
            assertThrows(IllegalArgumentException::class.java) { actions.apply(blocked, "FONT_OF_INSPIRATION:1") }
        }
        val low = this.sheet("p1", ClassBasis.BARD)
        assertFalse(actions(low).legal(spent(frame(low), low, 0)).any { it.isFontOrder() })
        assertFalse(actions(ally).legal(frame(ally)).any { it.isFontOrder() })
        assertEquals(emptyList<Int>(), thrown)
    }

    @Test
    fun duelUsesTheSameCanonicalKeyAndRestoresWithoutLiveDiceFromTheExistingEnumJournal() {
        val sheet = fifth(ClassBasis.BARD)
        val actor = ActorRuntimeState.fresh(sheet).withClassCounters(sheet).let { unit ->
            unit.copy(resources = unit.resources.map { if (it.pool == Pool.BARDIC_INSPIRATION) it.copy(left = 0) else it })
        }
        val battle = CampaignBattle(catalog, DicePort { faces.removeFirst() })
        faces.addAll(listOf(20, 1))
        val initial = battle.start(sheet, actor, 30)
        assertTrue("FONT_OF_INSPIRATION:2" in legal(initial))
        val after = battle.act(sheet, initial.journal, BattleOrder.fromKey("FONT_OF_INSPIRATION:2"))
        assertEquals(1, after.actor.resources.single { it.pool == Pool.BARDIC_INSPIRATION }.left)
        assertEquals(1, after.actor.slots.single { it.circle == 2 }.used)
        assertEquals(
            initial.actor.resources.filter { it.pool != Pool.BARDIC_INSPIRATION },
            after.actor.resources.filter {
                it.pool != Pool.BARDIC_INSPIRATION
            },
        )
        assertEquals(initial.frame.order, after.frame.order)
        assertEquals(initial.frame.state.slotCasters, after.frame.state.slotCasters)
        assertEquals(initial.actor.movementLeft, after.actor.movementLeft)
        assertEquals(emptyList<ThrownFace>(), after.journal.decisions.last().rolls)
        val journal = trialJson.readValue(trialJson.writeValueAsBytes(after.journal), BattleJournal::class.java)
        assertEquals(after, CampaignBattle(catalog, DicePort { error("Replay uses only recorded faces") }).resume(sheet, journal))
        assertThrows(IllegalArgumentException::class.java) { BattleOrder.fromKey("FONT_SECOND") }
        assertTrue(faces.isEmpty())
    }
}
