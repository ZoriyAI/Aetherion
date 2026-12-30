package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Proves explicit controller routing and the existing party journal with an earned level-five Bard. */
internal class PartyFontReplayTest : CampaignRageFixtureTest() {
    @Test
    fun explicitBattleOrderNeedsNoModelAndPartyJournalPreservesTheSelectedCircleAcrossReload() {
        val game = advanced()
        val initial = beginRageParty(game)
        val key = "FONT_OF_INSPIRATION:3"
        assertTrue(key in initial.legal)
        val orders = PartyOrders(battle, StoryPort { _, _ -> error("An explicit Font choice never calls the model") })
        val cmd =
            CampaignCommand("a".repeat(32), game.base.revision, "p1", CampaignVerb.BATTLE, trialJson.valueToTree(mapOf("order" to key)))
        val next = orders.prepare(game, initial, cmd).invoke()
        val after = requireNotNull(next.groupEncounter(battle))
        assertEquals(game.minute, next.minute)
        assertEquals(initial.actors.getValue("p2"), after.actors.getValue("p2"))
        assertEquals(1, after.actors.getValue("p1").slots.single { it.circle == 3 }.used)
        assertEquals(1, after.actors.getValue("p1").left(Pool.BARDIC_INSPIRATION))
        assertEquals(key, after.journal.decisions.last().key)
        assertEquals(emptyList<ThrownFace>(), after.journal.decisions.last().rolls)
        assertEquals(initial.frame.order, after.frame.order)
        assertRageReplay(game, after)
    }

    @Test
    fun duelControllerAcceptsTheSamePublicCircleKeyWithoutConsultingTheModel() {
        val game = advanced()
        val sheet = game.sheet(battle.armorTable)
        val initial = beginRageBattle(sheet, game.actor())
        val orders = CampaignOrders(battle, StoryPort { _, _ -> error("An explicit Font choice never calls the model") })
        val command = CampaignCommand(
            "b".repeat(32),
            game.base.revision,
            "p1",
            CampaignVerb.BATTLE,
            trialJson.valueToTree(mapOf("order" to "FONT_OF_INSPIRATION:2")),
        )
        val after = orders.prepare(game, initial, command).invoke()
        assertEquals(game.minute, after.minute)
        assertEquals(1, after.actor().slots.single { it.circle == 2 }.used)
        assertEquals(1, after.actor().left(Pool.BARDIC_INSPIRATION))
        assertEquals(BattleOrder.FONT_SECOND, requireNotNull(after.battle).decisions.last().order)
        assertEquals(emptyList<ThrownFace>(), requireNotNull(after.battle).decisions.last().rolls)
    }

    @Test
    fun unsolicitedTacticCannotOfferOrSpendFontInEitherController() {
        val game = advanced()
        val party = beginRageParty(game)
        val sheet = game.sheet(battle.armorTable)
        val duel = beginRageBattle(sheet, game.actor())
        var calls = 0
        val model = StoryPort { role, context ->
            assertEquals(StoryRole.TACTIC, role)
            val legal = trialJson.readTree(context).path("battle").path("legal")
            assertFalse(legal.any { it.asText().isFontOrder() })
            calls += 1
            "{\"order\":\"FONT_OF_INSPIRATION:1\"}"
        }
        val command = CampaignCommand(
            "c".repeat(32),
            game.base.revision,
            "p1",
            CampaignVerb.SPEAK,
            trialJson.valueToTree(mapOf("line" to HeroLine("p1", MoveKind.FREE, null, "Осматриваю происходящее"), "confirmed" to true)),
        )
        val afterParty = PartyOrders(battle, model).prepare(game, party, command).invoke()
        val afterDuel = CampaignOrders(battle, model).prepare(game, duel, command).invoke()
        assertEquals(game.actors, afterParty.actors)
        assertEquals(game.actors, afterDuel.actors)
        assertEquals(2, calls)
        assertEquals(0, game.actor().slots.single { it.circle == 1 }.used)
    }

    private fun advanced(): CampaignSessionV2 {
        var game = rageParty(basis = ClassBasis.BARD)
        val noDice = DicePort { error("Fixed advancement never rolls") }
        fun grant(gain: LevelGain) {
            game = game.copy(growth = CampaignGrowth(gains = mapOf("p1" to gain)))
        }
        val second = LevelGain.award(game.sheet(battle.armorTable), false, noDice)
        grant(second)
        val third = second.copy(
            third = ThirdLevelGain.award(game.sheet(battle.armorTable), HeroSubclass.forClass(ClassBasis.BARD), false, noDice),
        )
        grant(third)
        val fourth = third.copy(
            fourth = FourthLevelGain.award(game.sheet(battle.armorTable), listOf(CheckAbility.STR, CheckAbility.STR), false, noDice),
        )
        grant(fourth)
        grant(fourth.copy(fifth = FifthLevelGain.award(game.sheet(battle.armorTable), false, noDice)))
        val sheet = game.sheet(battle.armorTable)
        val actor = ActorRuntimeState.fresh(sheet).withClassCounters(sheet).let { current ->
            current.copy(resources = current.resources.map { if (it.pool == Pool.BARDIC_INSPIRATION) it.copy(left = 0) else it })
        }
        return game.copy(actors = game.actors + ("p1" to actor))
    }
}
